// Cloudflare Worker: /api/lead goes to the form handler, everything else is the static site.
import { onRequestPost } from './server/lead.js';

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname === '/api/lead') {
      if (request.method === 'POST') return onRequestPost({ request, env });
      return new Response('Method Not Allowed', { status: 405, headers: { allow: 'POST' } });
    }
    return env.ASSETS.fetch(request);
  },
};
