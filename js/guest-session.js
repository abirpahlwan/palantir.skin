/**
 * Guest session + daily usage, backed by Supabase.
 *
 * Identity: a device UUID is stored in localStorage. Supabase anonymous auth
 * gives that device a real auth user, and all usage rows are keyed by auth.uid()
 * with Row Level Security enabled (see supabase/schema.sql).
 *
 * Network is required: if Supabase cannot be reached, the scan is refused
 * rather than silently granting a free one.
 */

const DEVICE_KEY = 'skin-tone-reader.device-id';
export const FREE_SCANS_PER_DAY = 3;

const config = window.SUPABASE_CONFIG || {};

export function isConfigured() {
  return Boolean(config.url && config.anonKey);
}

function localDateKey() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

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

let client = null;
let createClient = null;
let userId = null;
let sessionPromise = null;

async function ensureSession() {
  if (!isConfigured()) throw new Error('Supabase is not configured.');

  if (!client) {
    if (!createClient) {
      const module = await import('https://esm.sh/@supabase/supabase-js@2');
      createClient = module.createClient;
    }
    client = createClient(config.url, config.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });
  }

  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError) throw sessionError;

  if (!sessionData.session) {
    const { error: signInError } = await client.auth.signInAnonymously();
    if (signInError) throw signInError;
  }

  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError) throw userError;
  userId = userData.user.id;

  return userId;
}

function session() {
  if (!sessionPromise) {
    sessionPromise = ensureSession().catch((error) => {
      sessionPromise = null;
      throw error;
    });
  }
  return sessionPromise;
}

function normalize(row) {
  if (!row || row.usage_date !== localDateKey()) {
    return {
      usage_date: localDateKey(),
      scans: 0,
      ad_unlocks: 0,
    };
  }
  return row;
}

async function fetchRow() {
  await session();
  const { data, error } = await client
    .from('guest_sessions')
    .select('usage_date, scans, ad_unlocks')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return normalize(data);
}

async function persist(row) {
  await session();
  const { error } = await client
    .from('guest_sessions')
    .upsert({
      user_id: userId,
      device_id: getDeviceId(),
      usage_date: row.usage_date,
      scans: row.scans,
      ad_unlocks: row.ad_unlocks,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
  if (error) throw error;
}

export async function getUsage() {
  const row = await fetchRow();
  return {
    scans: row.scans,
    adUnlocks: row.ad_unlocks,
    remaining: Math.max(0, FREE_SCANS_PER_DAY - row.scans + row.ad_unlocks),
  };
}

export async function recordScan() {
  const row = await fetchRow();
  await persist({ ...row, scans: row.scans + 1 });
  return getUsage();
}

export async function grantAdScan() {
  const row = await fetchRow();
  await persist({ ...row, ad_unlocks: row.ad_unlocks + 1 });
  return getUsage();
}
