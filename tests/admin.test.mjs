// Run: node --test tests/   (GitHub is replaced by a small in-memory copy, nothing is pushed)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import worker from '../worker.js';

const env = { ADMIN_PASSWORD: 'тестовый-пароль', GITHUB_TOKEN: 'gh-test' };
const sha = (s) => createHash('sha1').update(s).digest('hex');
const V = 'a'.repeat(40), P = 'b'.repeat(40);
const item = (who, n) => ({ title: `Видео ${n}`, src: `media/${who}/${n}.mp4`, poster: `media/${who}/${n}.jpg` });

let list, calls, moved;
const text = () => `const WORKS = ${JSON.stringify(list, null, 2)};\n`;
beforeEach(() => {
  list = { bilol: [item('bilol', 1), item('bilol', 2)], shaxzod: [item('shaxzod', 1)] };
  calls = [];
  moved = null;
});
globalThis.fetch = async (url, { method, headers, body }) => {
  assert.equal(headers.authorization, 'Bearer gh-test');
  const path = String(url).replace('https://api.github.com/repos/abduazim10/PixelX', '');
  const data = body instanceof ReadableStream ? await new Response(body).json() : body && JSON.parse(body);
  calls.push({ path, method, data });
  const ok = (o) => new Response(JSON.stringify(o));
  if (path === '/git/ref/heads/main') return ok({ object: { sha: 'head' } });
  if (path === '/git/commits/head') return ok({ tree: { sha: 'tree0' } });
  if (path.startsWith('/contents/media/works.js')) return ok({ sha: sha(text()), content: Buffer.from(text()).toString('base64').replace(/(.{60})/g, '$1\n') });
  if (path === '/git/blobs') return ok({ sha: sha(data.content) });
  if (path === '/git/trees') return ok({ sha: 'tree1' });
  if (path === '/git/commits') return ok({ sha: 'commit1' });
  if (path === '/git/refs/heads/main') { moved = data; return ok({}); }
  return new Response('{}', { status: 404 });
};

const call = (route, { method = 'GET', body, password = env.ADMIN_PASSWORD, e = env, headers } = {}) =>
  worker.fetch(new Request(`https://pixelx.uz/api/admin/${route}`, {
    method, body: body && JSON.stringify(body), headers: { 'x-admin-password': encodeURIComponent(password), ...headers },
  }), e);
const put = (works, version = sha(text())) => call('works', { method: 'PUT', body: { works, version } });

test('without the right password nothing is read or saved', async () => {
  for (const password of ['', 'wrong', env.ADMIN_PASSWORD + 'x']) {
    assert.equal((await call('works', { password })).status, 401);
    assert.equal((await call('file', { method: 'POST', body: {}, password })).status, 401);
    assert.equal((await call('works', { method: 'PUT', body: {}, password })).status, 401);
  }
  assert.equal((await call('works', { headers: { 'x-admin-password': '%' } })).status, 401);
  assert.deepEqual(calls, []);
});

test('a missing or short password, or no token, keeps the admin closed', async () => {
  for (const e of [{}, { ...env, ADMIN_PASSWORD: '' }, { ...env, ADMIN_PASSWORD: 'short' }, { ...env, GITHUB_TOKEN: '' }]) {
    const res = await call('works', { e, password: e.ADMIN_PASSWORD || '' });
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: 'not_configured' });
  }
  const limited = { ...env, ADMIN_LIMIT: { limit: async () => ({ success: false }) } };
  assert.equal((await call('works', { e: limited })).status, 429);
  assert.deepEqual(calls, []);
});

test('the list comes back with its version', async () => {
  assert.deepEqual(await (await call('works')).json(), { works: list, version: sha(text()) });
});

test('one save adds, renames, reorders and deletes in a single commit', async () => {
  const res = await put({ bilol: [{ title: ' Новое ', video: V, poster: P }, { ...item('bilol', 2), title: 'Клип' }], shaxzod: list.shaxzod });
  assert.equal(res.status, 200);
  const { works } = await res.json();
  assert.deepEqual(works.bilol, [
    { title: 'Новое', src: `media/bilol/${V.slice(0, 12)}.mp4`, poster: `media/bilol/${V.slice(0, 12)}.jpg` },
    { ...item('bilol', 2), title: 'Клип' },
  ]);
  const { data } = calls.find((c) => c.path === '/git/trees');
  assert.equal(data.base_tree, 'tree0');
  assert.deepEqual(data.tree.slice(1).map((t) => [t.path, t.sha]), [
    [`media/bilol/${V.slice(0, 12)}.mp4`, V], [`media/bilol/${V.slice(0, 12)}.jpg`, P],
    ['media/bilol/1.mp4', null], ['media/bilol/1.jpg', null],
  ]);
  const saved = calls.find((c) => c.path === '/git/blobs').data.content;
  assert.deepEqual(new Function(saved + 'return WORKS')(), works); // the page loads this file as a script
  assert.deepEqual(moved, { sha: 'commit1', force: false });
});

test('an outdated page cannot overwrite newer changes', async () => {
  const res = await put(list, 'old-version');
  assert.equal(res.status, 409);
  assert.equal(moved, null);
});

test('saving without changes makes no commit', async () => {
  assert.equal((await put(list)).status, 200);
  assert.equal(moved, null);
});

test('bad lists are refused before anything is written', async () => {
  for (const bad of [
    undefined, { bilol: [] },
    { ...list, bilol: [{ title: '', src: 'media/bilol/1.mp4' }] },
    { ...list, bilol: [{ title: 'x'.repeat(61), src: 'media/bilol/1.mp4' }] },
    { ...list, bilol: [{ title: 'Чужой путь', src: 'index.html' }] },
    { ...list, bilol: [{ title: 'Не sha', video: '../../x', poster: P }] },
    { ...list, bilol: [null] },
  ]) {
    assert.equal((await put(bad)).status, 400, JSON.stringify(bad));
  }
  assert.ok(!calls.some((c) => c.method !== 'GET'));
});

test('a file passes through to GitHub, one over 25 MB does not', async () => {
  const body = { encoding: 'base64', content: 'AAAA' };
  const size = String(JSON.stringify(body).length);
  const res = await call('file', { method: 'POST', body, headers: { 'content-length': size } });
  assert.deepEqual(await res.json(), { sha: sha('AAAA') });
  assert.deepEqual(calls[0].data, body);
  calls = [];
  assert.equal((await call('file', { method: 'POST', body, headers: { 'content-length': '36000000' } })).status, 413);
  assert.deepEqual(calls, []);
});
