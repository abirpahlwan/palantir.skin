/**
 * Cloudflare Worker: tiny JSON API for guest sessions plus the PWA static assets.
 * No pooler and no external auth service — D1 is bound directly to the Worker.
 */

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FREE_SCANS_PER_DAY = 3;

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function usage(row) {
  return {
    scans: row.scans,
    adUnlocks: row.ad_unlocks,
    remaining: Math.max(0, FREE_SCANS_PER_DAY - row.scans + row.ad_unlocks),
  };
}

async function getRow(env, deviceId) {
  const row = await env.DB
    .prepare('SELECT usage_date, scans, ad_unlocks FROM guest_sessions WHERE device_id = ?')
    .bind(deviceId)
    .first();

  return row && row.usage_date === todayKey()
    ? row
    : { usage_date: todayKey(), scans: 0, ad_unlocks: 0 };
}

const INCREMENT_SCAN = `
  INSERT INTO guest_sessions (device_id, usage_date, scans, ad_unlocks, updated_at)
  VALUES (?, ?, 1, 0, ?)
  ON CONFLICT(device_id) DO UPDATE SET
    usage_date = excluded.usage_date,
    scans = CASE WHEN guest_sessions.usage_date = excluded.usage_date
      THEN guest_sessions.scans + 1 ELSE 1 END,
    ad_unlocks = CASE WHEN guest_sessions.usage_date = excluded.usage_date
      THEN guest_sessions.ad_unlocks ELSE 0 END,
    updated_at = excluded.updated_at
`;

const INCREMENT_AD_UNLOCK = `
  INSERT INTO guest_sessions (device_id, usage_date, scans, ad_unlocks, updated_at)
  VALUES (?, ?, 0, 1, ?)
  ON CONFLICT(device_id) DO UPDATE SET
    usage_date = excluded.usage_date,
    scans = CASE WHEN guest_sessions.usage_date = excluded.usage_date
      THEN guest_sessions.scans ELSE 0 END,
    ad_unlocks = CASE WHEN guest_sessions.usage_date = excluded.usage_date
      THEN guest_sessions.ad_unlocks + 1 ELSE 1 END,
    updated_at = excluded.updated_at
`;

async function increment(env, deviceId, statement) {
  await env.DB.prepare(statement).bind(deviceId, todayKey(), new Date().toISOString()).run();
  return getRow(env, deviceId);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      const deviceId = request.headers.get('X-Device-Id') || '';
      if (!UUID_PATTERN.test(deviceId)) return json({ error: 'Invalid device id' }, 400);

      try {
        if (request.method === 'GET' && url.pathname === '/api/session') {
          return json(usage(await getRow(env, deviceId)));
        }
        if (request.method === 'POST' && url.pathname === '/api/scan') {
          return json(usage(await increment(env, deviceId, INCREMENT_SCAN)));
        }
        if (request.method === 'POST' && url.pathname === '/api/ad-unlock') {
          return json(usage(await increment(env, deviceId, INCREMENT_AD_UNLOCK)));
        }
        return json({ error: 'Not found' }, 404);
      } catch (error) {
        return json({ error: error.message || 'Database error' }, 500);
      }
    }

    return env.ASSETS.fetch(request);
  },
};
