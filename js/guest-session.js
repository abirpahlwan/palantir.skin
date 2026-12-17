/**
 * Guest session + daily usage, backed by the Worker's D1 database.
 *
 * Identity: a device UUID in localStorage, sent to the Worker as X-Device-Id.
 * The Worker owns all counters, so the client cannot grant itself free scans.
 * Network is required: any failure to reach the API is surfaced to the caller.
 */

const DEVICE_KEY = 'skin-tone-reader.device-id';
export const FREE_SCANS_PER_DAY = 3;

function getDeviceId() {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch (_) {
    return '00000000-0000-0000-0000-000000000000';
  }
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-Device-Id': getDeviceId(),
      ...(options.headers || {}),
    },
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const body = await response.json();
      message = body.error || message;
    } catch (_) {
      // Keep the status-based message.
    }
    throw new Error(message);
  }

  return response.json();
}

export function getUsage() {
  return api('/api/session');
}

export function recordScan() {
  return api('/api/scan', { method: 'POST' });
}

export function grantAdScan() {
  return api('/api/ad-unlock', { method: 'POST' });
}
