/**
 * skin-model.js
 *
 * A tiny, dependency-free skin detector + skin tone estimator.
 * Runs entirely in the browser, with no weights to download and no network calls.
 *
 * The "model" is a compact probabilistic model of skin colour: a 2-D Gaussian
 * over the Cb/Cr chrominance channels of YCbCr. It is a few bytes of parameters
 * instead of megabytes of neural-network weights, which keeps the PWA instant
 * to load and fully offline-capable.
 *
 * Tone is measured with the Individual Typology Angle (ITA) in CIELAB space —
 * a standard measure in cosmetic / dermatological research — and mapped to a
 * fine-grained 0–100 index.
 */

export const SKIN_MODEL = Object.freeze({
  muCb: 106,
  muCr: 145,
  sigmaCb: 16,
  sigmaCr: 15,
  minProbability: 0.18,
  minCrMinusCb: 10,
  maxCrMinusCb: 100,
  minLuma: 35,
  maxLuma: 248,
  minSkinFraction: 0.12,
  sampleStep: 2,
  maxSamples: 24000,
});

// ITA (degrees) -> tone index. Sorted by ascending ITA, descending score.
const TONE_ANCHORS = [
  [-30, 100],
  [ -5,  82],
  [ 10,  68],
  [ 20,  52],
  [ 28,  39],
  [ 41,  21],
  [ 55,   7],
  [ 70,   0],
];

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));

function rgbToYCbCr(r, g, b) {
  return [
    0.299 * r + 0.587 * g + 0.114 * b,
    -0.168736 * r - 0.331264 * g + 0.5 * b + 128,
    0.5 * r - 0.418688 * g - 0.081312 * b + 128,
  ];
}

function skinProbability(cb, cr) {
  const dCb = (cb - SKIN_MODEL.muCb) / SKIN_MODEL.sigmaCb;
  const dCr = (cr - SKIN_MODEL.muCr) / SKIN_MODEL.sigmaCr;
  return Math.exp(-0.5 * (dCb * dCb + dCr * dCr));
}

function srgbToLinear(value) {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearToSrgb(value) {
  const c = value <= 0.0031308
    ? value * 12.92
    : 1.055 * Math.pow(value, 1 / 2.4) - 0.055;
  return clamp(Math.round(c * 255), 0, 255);
}

function rgbToLab(r, g, b) {
  const rl = srgbToLinear(r);
  const gl = srgbToLinear(g);
  const bl = srgbToLinear(b);

  const x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047;
  const y = (rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750);
  const z = (rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041) / 1.08883;

  const f = (t) => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);

  return {
    L: 116 * fy - 16,
    a: 500 * (fx - fy),
    b: 200 * (fy - fz),
  };
}

function labToRgb(L, a, b) {
  const fy = (L + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const inv = (t) => {
    const t3 = t * t * t;
    return t3 > 0.008856 ? t3 : (t - 16 / 116) / 7.787;
  };

  const x = inv(fx) * 0.95047;
  const y = inv(fy);
  const z = inv(fz) * 1.08883;

  const rl = x * 3.2404542 + y * -1.5371385 + z * -0.4985314;
  const gl = x * -0.9692660 + y * 1.8760108 + z * 0.0415560;
  const bl = x * 0.0556434 + y * -0.2040259 + z * 1.0572252;

  return `rgb(${linearToSrgb(rl)}, ${linearToSrgb(gl)}, ${linearToSrgb(bl)})`;
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const index = clamp(Math.round((sorted.length - 1) * p), 0, sorted.length - 1);
  return sorted[index];
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function interpolateScore(ita) {
  if (ita <= TONE_ANCHORS[0][0]) return TONE_ANCHORS[0][1];
  const last = TONE_ANCHORS[TONE_ANCHORS.length - 1];
  if (ita >= last[0]) return last[1];

  for (let i = 1; i < TONE_ANCHORS.length; i += 1) {
    const [x1, y1] = TONE_ANCHORS[i];
    if (ita <= x1) {
      const [x0, y0] = TONE_ANCHORS[i - 1];
      const t = (ita - x0) / (x1 - x0);
      return y0 + t * (y1 - y0);
    }
  }
  return last[1];
}

function toneCategory(ita) {
  if (ita > 55) return 'Very light';
  if (ita >= 41) return 'Light';
  if (ita >= 28) return 'Intermediate';
  if (ita >= 20) return 'Tan';
  if (ita >= 0) return 'Brown';
  return 'Dark';
}

function monkScale(score) {
  return clamp(Math.round(score / 10), 1, 10);
}

const invalid = (reason) => ({
  isSkin: false,
  confidence: 0,
  skinFraction: 0,
  reason,
  tone: null,
});

/**
 * Analyse one RGBA frame.
 * @param {ImageData} imageData
 * @returns {{isSkin: boolean, confidence: number, skinFraction: number, reason: string|null,
 *            tone: {score:number, monk:number, ita:number, category:string,
 *                   lab:{L:number,a:number,b:number}, swatch:string}|null}}
 */
export function analyzeFrame(imageData) {
  const { data, width, height } = imageData;
  const step = SKIN_MODEL.sampleStep;

  let total = 0;
  let skinCount = 0;
  let probabilitySum = 0;
  const samples = [];

  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4;
      if (data[i + 3] < 128) continue;

      total += 1;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const [luma, cb, cr] = rgbToYCbCr(r, g, b);

      if (luma < SKIN_MODEL.minLuma || luma > SKIN_MODEL.maxLuma) continue;

      const chromaDiff = cr - cb;
      if (chromaDiff < SKIN_MODEL.minCrMinusCb || chromaDiff > SKIN_MODEL.maxCrMinusCb) continue;

      const probability = skinProbability(cb, cr);
      if (probability < SKIN_MODEL.minProbability) continue;

      skinCount += 1;
      probabilitySum += probability;
      if (samples.length < SKIN_MODEL.maxSamples) samples.push(rgbToLab(r, g, b));
    }
  }

  if (total < 1000) return invalid('There is not enough image here to analyse.');

  const skinFraction = skinCount / total;
  if (skinFraction < SKIN_MODEL.minSkinFraction) {
    return invalid('We could not find a skin-coloured region in this photo.');
  }

  const meanProbability = probabilitySum / skinCount;
  const confidence = clamp(
    (skinFraction / 0.4) * 55 + meanProbability * 45,
    0,
    100,
  );

  if (samples.length < 50) return invalid('There are not enough skin pixels to measure a tone.');

  // Trim shadows and highlights so the result reflects the mid-tone skin area.
  const lightnessValues = samples.map((s) => s.L).sort((a, b) => a - b);
  const low = percentile(lightnessValues, 0.1);
  const high = percentile(lightnessValues, 0.9);
  const core = samples.filter((s) => s.L >= low && s.L <= high);
  const pool = core.length >= 50 ? core : samples;

  const L = median(pool.map((s) => s.L));
  const a = median(pool.map((s) => s.a));
  const b = Math.max(3, median(pool.map((s) => s.b)));

  const ita = Math.atan2(L - 50, b) * 180 / Math.PI;
  const score = interpolateScore(ita);

  return {
    isSkin: true,
    confidence,
    skinFraction,
    reason: null,
    tone: {
      score,
      monk: monkScale(score),
      ita,
      category: toneCategory(ita),
      lab: { L, a, b },
      swatch: labToRgb(L, a, b),
    },
  };
}
