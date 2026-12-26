// Cloudflare Worker: /api/lead goes to the form handler, /api/admin/* to the admin page's server, everything else is the static site.
import { onRequestPost } from './server/lead.js';
import { onAdmin } from './server/admin.js';

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/api/admin/')) return onAdmin({ request, env });
    if (pathname === '/api/lead') {
      if (request.method === 'POST') return onRequestPost({ request, env });
      return new Response('Method Not Allowed', { status: 405, headers: { allow: 'POST' } });
    }
    return env.ASSETS.fetch(request);
  },
};
