// /api/admin/* (called from worker.js): the server side of admin.html. It saves videos into media/ of the GitHub repository;
// the push makes Cloudflare rebuild the site. Secrets, set in Cloudflare only: ADMIN_PASSWORD, GITHUB_TOKEN.
const REPO = 'https://api.github.com/repos/abduazim10/PixelX';
const LIST = 'media/works.js';
const MEMBERS = ['bilol', 'shaxzod'];
const MAX_FILE = 25 * 1024 * 1024; // Cloudflare refuses to deploy a bigger file, and that would block every later update of the site
const MAX_BODY = Math.ceil(MAX_FILE / 3) * 4 + 100; // the same file as base64 inside the JSON GitHub expects

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const fail = (status, error) => Object.assign(new Error(error), { status });

const digest = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
async function samePassword(given, real) { // compares hashes to the end, so timing tells nothing about the password
  const [a, b] = await Promise.all([digest(given), digest(real)]);
  return a.reduce((diff, x, i) => diff | (x ^ b[i]), 0) === 0;
}

async function github(env, path, method = 'GET', body) {
  const stream = body instanceof ReadableStream;
  const res = await fetch(REPO + path, {
    method,
    headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'pixelx-admin' },
    body: stream ? body : body && JSON.stringify(body),
    ...(stream && { duplex: 'half' }), // Node asks for this in tests, Workers ignore it
  });
  if (!res.ok) {
    console.error('github', method, path, res.status, await res.text());
    throw fail(502, [401, 403, 404].includes(res.status) ? 'github_access' : 'github');
  }
  return res.json();
}

async function readList(env, ref) {
  const file = await github(env, `/contents/${LIST}?ref=${ref}`);
  const text = new TextDecoder().decode(Uint8Array.from(atob(file.content.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
  return { works: JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)), version: file.sha };
}

// The page sends the whole list: known videos by src, new ones by the blob ids that /file returned.
function buildList(sent, old) {
  const known = new Map(Object.values(old).flat().map((w) => [w.src, w]));
  const files = new Map(); // path -> blob sha to add
  const works = {};
  for (const who of MEMBERS) {
    const list = sent?.[who];
    if (!Array.isArray(list) || list.length > 100) throw fail(400, 'invalid');
    works[who] = list.map((w) => {
      const title = typeof w?.title === 'string' ? w.title.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() : '';
      if (!title || title.length > 60) throw fail(400, 'invalid');
      if (known.has(w.src)) return { ...known.get(w.src), title };
      if (![w.video, w.poster].every((sha) => /^[0-9a-f]{40}$/.test(sha))) throw fail(400, 'invalid');
      const base = `media/${who}/${w.video.slice(0, 12)}`; // named by content, so a new video never hides behind a cached old one
      files.set(base + '.mp4', w.video).set(base + '.jpg', w.poster);
      return { title, src: base + '.mp4', poster: base + '.jpg' };
    });
  }
  const used = new Set(Object.values(works).flat().flatMap((w) => [w.src, w.poster]));
  const gone = [...new Set([...known.values()].flatMap((w) => [w.src, w.poster]))].filter((p) => !used.has(p));
  return { works, files, gone };
}

async function save(env, { works: sent, version }) {
  const head = (await github(env, '/git/ref/heads/main')).object.sha;
  const [commit, old] = await Promise.all([github(env, `/git/commits/${head}`), readList(env, head)]);
  if (old.version !== version) throw fail(409, 'changed'); // someone else saved after this page was opened
  const { works, files, gone } = buildList(sent, old.works);

  const text = `const WORKS = ${JSON.stringify(works, null, 2)};\n`;
  const list = await github(env, '/git/blobs', 'POST', { encoding: 'utf-8', content: text });
  if (list.sha === version) return { works, version };
  const entry = (path, sha) => ({ path, mode: '100644', type: 'blob', sha }); // sha null deletes the file
  const tree = await github(env, '/git/trees', 'POST', {
    base_tree: commit.tree.sha,
    tree: [entry(LIST, list.sha), ...[...files].map(([p, sha]) => entry(p, sha)), ...gone.map((p) => entry(p, null))],
  });
  const next = await github(env, '/git/commits', 'POST', { message: 'Admin: update the works', tree: tree.sha, parents: [head] });
  await github(env, '/git/refs/heads/main', 'PATCH', { sha: next.sha, force: false }); // one commit, so one build and never a half-saved list
  return { works, version: list.sha };
}

export async function onAdmin({ request, env }) {
  const route = `${request.method} ${new URL(request.url).pathname.slice('/api/admin/'.length)}`;
  try {
    if (!env.GITHUB_TOKEN || !(env.ADMIN_PASSWORD?.length >= 12)) throw fail(500, 'not_configured'); // a short password could be guessed
    if (env.ADMIN_LIMIT && !(await env.ADMIN_LIMIT.limit({ key: request.headers.get('cf-connecting-ip') || '' })).success) throw fail(429, 'slow_down');
    let given = '';
    try { given = decodeURIComponent(request.headers.get('x-admin-password') || ''); } catch { /* stays empty: refused below */ }
    if (!(await samePassword(given, env.ADMIN_PASSWORD))) throw fail(401, 'password');

    if (route === 'GET works') return json(await readList(env, 'main'));
    if (route === 'POST file') { // the browser already made GitHub's JSON, so 25 MB only pass through and cost no CPU time
      const size = Number(request.headers.get('content-length'));
      if (!size || size > MAX_BODY) throw fail(413, 'too_large');
      return json({ sha: (await github(env, '/git/blobs', 'POST', request.body)).sha });
    }
    if (route === 'PUT works') {
      const body = await request.json().catch(() => { throw fail(400, 'invalid'); });
      return json(await save(env, body || {}));
    }
    throw fail(404, 'not_found');
  } catch (e) {
    if (!e.status) console.error(e);
    return json({ error: e.status ? e.message : 'server' }, e.status || 500);
  }
}
