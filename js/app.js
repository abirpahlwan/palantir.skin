import { analyzeFrame } from './skin-model.js';
import {
  getUsage,
  recordScan,
  grantAdScan,
  isConfigured,
  FREE_SCANS_PER_DAY,
} from './guest-session.js';

const $ = (id) => document.getElementById(id);

const screens = {
  intro: $('screen-intro'),
  camera: $('screen-camera'),
  result: $('screen-result'),
};

const video = $('video');
let stream = null;
let busy = false;
let usage = { scans: 0, adUnlocks: 0, remaining: FREE_SCANS_PER_DAY };

function show(name) {
  Object.entries(screens).forEach(([key, element]) => {
    element.classList.toggle('is-active', key === name);
  });
  window.scrollTo(0, 0);
}

function showError(message) {
  const toast = $('app-toast');
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(showError.timer);
  showError.timer = setTimeout(() => { toast.hidden = true; }, 6000);
}

function updateUsageNote() {
  const left = usage.remaining;
  $('usage-note').textContent = left > 0
    ? `${left} of ${FREE_SCANS_PER_DAY} free scans left today`
    : 'No free scans left today — watch an ad to continue';
}

async function checkUsage() {
  usage = await getUsage();
  updateUsageNote();
  return usage;
}

function cameraErrorMessage(error) {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Camera access was blocked. Allow camera use in your browser settings, then try again.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No camera was found on this device.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'The camera is already in use by another app. Close it and try again.';
    default:
      return 'Could not start the camera. Check browser permissions and try again.';
  }
}

function stopCamera() {
  if (stream) {
    stream.getTracks().forEach((track) => track.stop());
    stream = null;
  }
  video.srcObject = null;
}

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    $('secure-note').hidden = false;
    $('secure-note').textContent = 'Camera access needs a secure context. Open this app over HTTPS or on localhost.';
    return;
  }

  show('camera');
  $('secure-note').hidden = true;

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: 'user' },
        width: { ideal: 1280 },
        height: { ideal: 960 },
      },
    });
    video.srcObject = stream;
    await video.play();
  } catch (error) {
    stopCamera();
    show('intro');
    $('secure-note').hidden = false;
    $('secure-note').textContent = cameraErrorMessage(error);
  }
}

function renderResult(result) {
  const valid = $('result-valid');
  const invalid = $('result-invalid');

  valid.hidden = !result.isSkin;
  invalid.hidden = result.isSkin;

  if (!result.isSkin) {
    $('invalid-reason').textContent = result.reason;
    return;
  }

  const { tone } = result;
  $('score-value').textContent = tone.score.toFixed(1);
  $('swatch').style.backgroundColor = tone.swatch;
  $('category').textContent = tone.category;
  $('scale-marker').style.left = `${clamp(tone.score, 0, 100)}%`;
  $('monk').textContent = `${tone.monk} / 10`;
  $('ita').textContent = `${tone.ita.toFixed(1)}°`;
  $('confidence').textContent = `${Math.round(result.confidence)}%`;
}

function clamp(value, lo, hi) {
  return Math.min(hi, Math.max(lo, value));
}

async function capture() {
  if (busy || !video.videoWidth) return;
  busy = true;

  const maxDimension = 900;
  const ratio = Math.min(1, maxDimension / Math.max(video.videoWidth, video.videoHeight));
  const width = Math.round(video.videoWidth * ratio);
  const height = Math.round(video.videoHeight * ratio);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext('2d', { willReadFrequently: true });
  // Mirror the capture so it matches the on-screen preview.
  context.translate(width, 0);
  context.scale(-1, 1);
  context.drawImage(video, 0, 0, width, height);

  const frame = context.getImageData(0, 0, width, height);
  const result = analyzeFrame(frame);

  // A scan that cannot be persisted is not granted.
  if (result.isSkin) {
    try {
      usage = await recordScan();
    } catch (error) {
      showError(`Could not save your scan: ${error.message}. Check your connection and try again.`);
      busy = false;
      return;
    }
    updateUsageNote();
  }

  $('photo').src = canvas.toDataURL('image/jpeg', 0.82);
  renderResult(result);
  stopCamera();
  show('result');

  busy = false;
}

const modal = $('usage-modal');
const limitPane = $('modal-limit');
const adPane = $('modal-ad');
let adTimer = null;

function openUsageModal(pane) {
  const showingAd = pane === 'ad';
  limitPane.hidden = showingAd;
  adPane.hidden = !showingAd;
  modal.querySelector('.modal').setAttribute(
    'aria-labelledby',
    showingAd ? 'ad-title' : 'limit-title',
  );
  modal.hidden = false;
  (showingAd ? $('ad-continue-btn') : $('watch-ad-btn')).focus();
  if (showingAd) startAdCountdown();
}

function closeUsageModal() {
  if (adTimer) {
    clearInterval(adTimer);
    adTimer = null;
  }
  $('ad-continue-btn').disabled = true;
  $('ad-hint').textContent = 'Continue in 5s';
  modal.hidden = true;
}

function startAdCountdown() {
  let seconds = 5;
  $('ad-continue-btn').disabled = true;
  $('ad-hint').textContent = `Continue in ${seconds}s`;

  adTimer = setInterval(() => {
    seconds -= 1;
    if (seconds > 0) {
      $('ad-hint').textContent = `Continue in ${seconds}s`;
      return;
    }
    clearInterval(adTimer);
    adTimer = null;
    $('ad-hint').textContent = 'Ad complete — you can continue';
    $('ad-continue-btn').disabled = false;
    $('ad-continue-btn').focus();
  }, 1000);
}

async function requestCamera() {
  if (!isConfigured()) {
    showError('Supabase is not configured. Add your credentials to continue.');
    return;
  }

  const buttons = [$('start-btn'), $('retake-btn')];
  buttons.forEach((button) => { button.disabled = true; });

  try {
    await checkUsage();
  } catch (error) {
    showError(`Could not verify your guest session: ${error.message}`);
    buttons.forEach((button) => { button.disabled = false; });
    return;
  }

  buttons.forEach((button) => { button.disabled = false; });

  if (usage.remaining <= 0) {
    openUsageModal('limit');
    return;
  }

  await startCamera();
}

$('start-btn').addEventListener('click', requestCamera);
$('capture-btn').addEventListener('click', capture);
$('close-camera-btn').addEventListener('click', () => {
  stopCamera();
  show('intro');
});
$('retake-btn').addEventListener('click', requestCamera);
$('home-btn').addEventListener('click', () => show('intro'));
$('back-btn').addEventListener('click', () => show('intro'));

$('watch-ad-btn').addEventListener('click', () => openUsageModal('ad'));
$('later-btn').addEventListener('click', closeUsageModal);
$('ad-continue-btn').addEventListener('click', async () => {
  try {
    usage = await grantAdScan();
    updateUsageNote();
  } catch (error) {
    showError(`Could not unlock the scan: ${error.message}`);
    return;
  }
  closeUsageModal();
  await startCamera();
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (!modal.hidden) {
    closeUsageModal();
    return;
  }
  if (screens.camera.classList.contains('is-active')) {
    stopCamera();
    show('intro');
  }
});

window.addEventListener('pagehide', stopCamera);

if (!window.isSecureContext) {
  $('secure-note').hidden = false;
  $('secure-note').textContent = 'Camera access needs HTTPS or localhost. Serve this folder over a local web server.';
}

if (!isConfigured()) {
  $('usage-note').textContent = 'Supabase not configured';
} else {
  checkUsage().catch((error) => {
    showError(`Could not reach Supabase: ${error.message}`);
  });
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((error) => {
      console.warn('Service worker registration failed:', error);
    });
  });
}
