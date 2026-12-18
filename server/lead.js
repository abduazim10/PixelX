// POST /api/lead (called from worker.js on Cloudflare Workers): checks a request from the site's form and sends it to Telegram.
// The bot token and chat id live in Cloudflare's secret settings (TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID), never in the page.
const SERVICES = ['Color Grading', 'Монтаж', 'Color Grading + монтаж'];

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });

const clean = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get('origin');
  if (origin && new URL(origin).host !== new URL(request.url).host) return json({ ok: false, error: 'origin' }, 403);
  if (Number(request.headers.get('content-length') || 0) > 2000) return json({ ok: false, error: 'too_large' }, 413);

  let data;
  try { data = await request.json(); } catch { return json({ ok: false, error: 'bad_json' }, 400); }
  if (!data || typeof data !== 'object') return json({ ok: false, error: 'bad_json' }, 400);

  if (clean(data.website, 200)) return json({ ok: true }); // hidden trap field: only bots fill it, so pretend it worked

  const service = clean(data.service, 200);
  const name = clean(data.name, 200);
  const phone = clean(data.phone, 200);
  const digits = phone.replace(/\D/g, '').length;
  if (!SERVICES.includes(service) || name.length < 2 || name.length > 60 || phone.length > 20 ||
      !/^[+\d\s()-]+$/.test(phone) || digits < 9 || digits > 15) { // too long is refused, not cut: a cut value could still pass
    return json({ ok: false, error: 'invalid' }, 400);
  }

  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return json({ ok: false, error: 'not_configured' }, 500);

  const text = `Новая заявка с сайта Pixel X\n\nУслуга: ${service}\nИмя: ${name}\nТелефон: ${phone}`; // plain text: nothing the visitor types can turn into markup
  let res;
  try {
    res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text }),
    });
  } catch {
    return json({ ok: false, error: 'telegram' }, 502);
  }
  if (!res.ok) return json({ ok: false, error: 'telegram' }, 502); // the visitor sees an error and keeps their answers
  return json({ ok: true });
}
