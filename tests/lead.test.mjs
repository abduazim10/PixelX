// Run: node --test tests/   (Telegram is replaced by a stub, nothing is sent)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onRequestPost } from '../server/lead.js';
import worker from '../worker.js';

const env = { TELEGRAM_BOT_TOKEN: 'test-token', TELEGRAM_CHAT_ID: '123' };
const good = { service: 'Монтаж', name: 'Тест', phone: '+998 90 000 00 00', website: '' };
const call = (body, { origin = 'https://pixelx.pages.dev', e = env } = {}) =>
  onRequestPost({
    env: e,
    request: new Request('https://pixelx.pages.dev/api/lead', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  });

let sent;
globalThis.fetch = async (url, init) => { sent = { url, body: JSON.parse(init.body) }; return new Response('{"ok":true}'); };

test('a good request reaches Telegram as plain text', async () => {
  sent = null;
  const res = await call(good);
  assert.equal(res.status, 200);
  assert.equal(sent.url, 'https://api.telegram.org/bottest-token/sendMessage');
  assert.equal(sent.body.chat_id, '123');
  assert.match(sent.body.text, /Услуга: Монтаж\nИмя: Тест\nТелефон: \+998 90 000 00 00/);
  assert.equal(sent.body.parse_mode, undefined);
});

test('bad input is refused and nothing is sent', async () => {
  for (const bad of [
    { ...good, service: 'Другое' },
    { ...good, name: 'A' },
    { ...good, phone: '12345' },
    { ...good, phone: '+998 90 000 00 00 00 00 0' },
    { ...good, phone: '<b>99890000000</b>' },
    'not json',
  ]) {
    sent = null;
    const res = await call(bad);
    assert.equal(res.status, 400, JSON.stringify(bad));
    assert.equal(sent, null);
  }
});

test('the trap field fakes success and sends nothing', async () => {
  sent = null;
  const res = await call({ ...good, website: 'spam.example' });
  assert.equal(res.status, 200);
  assert.equal(sent, null);
});

test('another site cannot post to it', async () => {
  sent = null;
  assert.equal((await call(good, { origin: 'https://evil.example' })).status, 403);
  assert.equal(sent, null);
});

test('missing secrets and a Telegram failure report an error', async () => {
  assert.equal((await call(good, { e: {} })).status, 500);
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response('{"ok":false}', { status: 401 });
  assert.equal((await call(good)).status, 502);
  globalThis.fetch = real;
});

test('the worker sends /api/lead to the handler and the rest to the site files', async () => {
  const ASSETS = { fetch: async () => new Response('site') };
  const w = (path, init) => worker.fetch(new Request('https://pixelx.example' + path, init), { ...env, ASSETS });
  assert.equal(await (await w('/')).text(), 'site');
  assert.equal(await (await w('/video/bilol/1.mp4')).text(), 'site');
  assert.equal((await w('/api/lead')).status, 405);
  sent = null;
  const res = await w('/api/lead', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(good) });
  assert.equal(res.status, 200);
  assert.ok(sent);
});
