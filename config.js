/**
 * Fallback config for plain static hosting (e.g. `python -m http.server`).
 *
 * On Cloudflare Workers, worker.js serves /config.js dynamically from the
 * Worker's environment, so this placeholder is overridden there. For local
 * static hosting, fill in the two values below yourself.
 */
window.SUPABASE_CONFIG = {
  url: '',
  anonKey: '',
};
