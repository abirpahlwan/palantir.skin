/**
 * Cloudflare Worker: inject Supabase config at runtime, then serve the PWA
 * assets. Keeping the anon key out of the repository is the point of this file.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/config.js') {
      const config = {
        url: env.SUPABASE_URL || '',
        anonKey: env.SUPABASE_ANON_KEY || '',
      };
      return new Response(
        `window.SUPABASE_CONFIG = ${JSON.stringify(config)};`,
        {
          headers: {
            'Content-Type': 'application/javascript; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        },
      );
    }

    return env.ASSETS.fetch(request);
  },
};
