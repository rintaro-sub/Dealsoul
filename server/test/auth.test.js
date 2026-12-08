import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import { IncomingMessage, ServerResponse } from 'node:http';
import { PassThrough } from 'node:stream';
import { GameStore } from '../src/db.js';
import { createServer } from '../src/http.js';
import { config } from '../src/config.js';
import { validateBind } from '../src/auth.js';
import { Script } from 'node:vm';
import { spawnSync } from 'node:child_process';
import { publicBase } from '../src/paths.js';
import { LlmUnavailable } from '../src/llm.js';

// Public, deliberately fake fixtures; never read .env or create deployment tokens.
const token = 'test-only-access-token-not-a-secret';
const csrf = { 'X-Dealsoul-CSRF': '1' };
const bearer = { ...csrf, Authorization: `Bearer ${token}` };
async function fixture(t, auth = {}, basePath = '') {
  const dir = mkdtempSync(path.join(config.serverDir, 'data/auth-test-'));
  const dist = path.join(dir, 'dist'); mkdirSync(dist);
  writeFileSync(path.join(dist, 'index.html'), `<!doctype html><html><head><script src="app.js"></script><link rel="stylesheet" href="${publicBase(basePath)}style.css"></head><body>Game bootstrap</body></html>`);
  writeFileSync(path.join(dist, 'app.js'), 'console.log("fixture bundle");');
  writeFileSync(path.join(dist, 'style.css'), 'body{color:black}');
  const store = new GameStore(path.join(dir, 'game.sqlite'));
  let calls = 0;
  const makeServer = () => createServer(store, { basePath, clientDist: dist, auth: { accessToken: token, allowHttpLocal: true, trustProxy: false, ...auth },
    llm: { gm: async () => { calls++; throw new LlmUnavailable('test offline'); } } });
  let server = makeServer();
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const origin = 'http://127.0.0.1:3000';
  const request = async (route, options = {}) => {
    const input = new PassThrough(); input.remoteAddress = options.remoteAddress || '127.0.0.1';
    input.encrypted = !!options.encrypted;
    const req = new IncomingMessage(input); req.method = options.method || 'GET'; req.url = route;
    req.headers = { host: '127.0.0.1:3000', ...Object.fromEntries(Object.entries(options.headers || {}).map(([k,v]) => [k.toLowerCase(),v])) };
    const socket = new PassThrough(), chunks = []; socket.on('data', chunk => chunks.push(chunk));
    const res = new ServerResponse(req); res.assignSocket(socket);
    const done = once(res, 'finish'); server.emit('request', req, res);
    if (options.body !== undefined) req.push(Buffer.from(options.body)); req.push(null);
    await done;
    const bytes = Buffer.concat(chunks), body = bytes.subarray(bytes.indexOf('\r\n\r\n') + 4);
    return { status: res.statusCode, headers: new Headers(res.getHeaders()), body, text: body.toString() };
  };
  const login = (value = token, headers = {}) => request('/api/session', { method: 'POST', headers: { ...csrf, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ token: value }) });
  return { request, login, store, origin, calls: () => calls, restart: () => { server = makeServer(); } };
}

test('no-token loopback development retains public API and UI', async t => {
  const f = await fixture(t, { accessToken: '' });
  assert.equal((await f.request('/api/health')).status, 200);
  assert.match((await f.request('/')).text, /Game bootstrap/);
  assert.equal((await f.request('/api/new-game', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"player_name":"Dev"}' })).status, 200);
});

test('all APIs, save/load, LLM work and static bootstrap require authentication', async t => {
  const f = await fixture(t);
  for (const route of ['/api', '/api/health', '/api/state', '/api/save', '/api/unknown', '/app.js']) {
    assert.equal((await f.request(route)).status, 401, route);
    assert.equal((await f.request(route, { headers: { Authorization: 'Bearer wrong' } })).status, 401, route);
  }
  for (const route of ['/api/load', '/api/new-game', '/api/turns?stream=1'])
    for (const headers of [{}, csrf, { ...csrf, Authorization: 'Bearer wrong' }])
      assert.equal((await f.request(route, { method: 'POST', headers, body: 'malicious invalid payload' })).status, 401);
  assert.equal(f.calls(), 0);
  assert.equal(f.store.cash(), 340); // no game work was dispatched
  const page = await f.request('/');
  assert.match(page.text, /type="password"/);
  assert.doesNotMatch(page.text, /Game bootstrap/);
  const js = await f.request('/auth/login.js');
  for (const asset of [page, js]) {
    assert.ok(!asset.text.includes(token));
    assert.doesNotMatch(asset.text, /localStorage|sessionStorage/);
    assert.equal(asset.headers.get('cache-control'), 'no-store');
  }
  assert.equal((await f.login('wrong')).status, 401);
  assert.equal((await f.request('/api/health?token=' + token)).status, 401);
  assert.equal((await f.request('/api/health', { headers: bearer })).status, 200);
  assert.match((await f.request('/', { headers: bearer })).text, /Game bootstrap/);
  assert.ok(!(await f.request('/app.js', { headers: bearer })).text.includes(token));
});

test('session exchange, rotation, CSRF, SSE and logout', async t => {
  const f = await fixture(t);
  const login = await f.login(); assert.equal(login.status, 200);
  const setCookie = login.headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly; SameSite=Strict/);
  assert.match(setCookie, /Max-Age=2592000/);
  assert.ok(!setCookie.includes(token)); assert.ok(!login.text.includes(token));
  const Cookie = setCookie.split(';')[0];
  assert.equal((await f.request('/api/session', { headers: { Cookie } })).status, 200);
  assert.equal((await f.request('/api/health', { headers: { Cookie, Authorization: 'Bearer wrong' } })).status, 401);
  assert.equal((await f.request('/', { method: 'HEAD', headers: { Cookie } })).body.length, 0);
  for (const headers of [{ Cookie }, { Cookie, ...csrf, Origin: 'https://evil.example' }, { Cookie, ...csrf, 'Sec-Fetch-Site': 'cross-site' }]) {
    assert.equal((await f.request('/api/new-game', { method: 'POST', headers, body: '{"player_name":"Attacker"}' })).status, 403);
  }
  assert.equal((await f.login(token, { Origin: 'https://evil.example' })).status, 403);
  const headers = { Cookie, ...csrf, 'Content-Type': 'application/json', Origin: f.origin };
  assert.equal((await f.request('/api/new-game', { method: 'POST', headers, body: '{"player_name":"Owner"}' })).status, 200);
  const sse = await f.request('/api/turns?stream=1', { method: 'POST', headers, body: '{"input":"Look"}' });
  assert.equal(sse.status, 200); assert.match(sse.text, /event: committed/); assert.match(sse.text, /gm_unavailable/); assert.equal(f.calls(), 1);
  const rotated = await f.login(token, { Cookie });
  assert.equal((await f.request('/api/health', { headers: { Cookie } })).status, 401);
  const nextCookie = rotated.headers.get('set-cookie').split(';')[0];
  assert.equal((await f.request('/api/session', { method: 'DELETE', headers: { Cookie: nextCookie } })).status, 403);
  const logout = await f.request('/api/session', { method: 'DELETE', headers: { Cookie: nextCookie, ...csrf } });
  assert.equal(logout.status, 200); assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await f.request('/api/health', { headers: { Cookie: nextCookie } })).status, 401);
  assert.equal((await f.request('/api/health', { headers: { Cookie: 'dealsoul-local-session=forged' } })).status, 401);
  const expiring = await f.login();
  const clock = Date.now;
  try {
    Date.now = () => clock() + 29 * 24 * 60 * 60 * 1000;
    assert.equal((await f.request('/api/session', { headers: { Cookie: expiring.headers.get('set-cookie').split(';')[0] } })).status, 200);
    Date.now = () => clock() + 31 * 24 * 60 * 60 * 1000;
    assert.equal((await f.request('/api/session', { headers: { Cookie: expiring.headers.get('set-cookie').split(';')[0] } })).status, 401);
  } finally { Date.now = clock; }
});

test('remembered cookie survives server recreation and game reset; logout stays revoked after restart', async t => {
  const f = await fixture(t);
  const login = await f.login();
  const Cookie = login.headers.get('set-cookie').split(';')[0];
  f.restart();
  assert.equal((await f.request('/api/session', {headers:{Cookie}})).status, 200);
  f.store.reset('Restart fixture');
  f.restart();
  assert.equal((await f.request('/api/session', {headers:{Cookie}})).status, 200);
  assert.equal((await f.request('/api/session', {method:'DELETE', headers:{Cookie,...csrf}})).status, 200);
  f.restart();
  assert.equal((await f.request('/api/session', {headers:{Cookie}})).status, 401);
});

test('authorized save/load and bearer mutations; small login bodies and generic errors', async t => {
  const f = await fixture(t);
  const saved = await f.request('/api/save', { headers: bearer });
  assert.equal(saved.status, 200); assert.equal(saved.body.subarray(0, 16).toString(), 'SQLite format 3\0');
  const loaded = await f.request('/api/load', { method: 'POST', headers: bearer, body: saved.body });
  assert.equal(loaded.status, 200);
  assert.equal((await f.request('/api/load', { method: 'POST', headers: { Authorization: bearer.Authorization }, body: saved.body })).status, 403);
  const large = await f.login('x'.repeat(9000)); assert.equal(large.status, 413);
  assert.ok(!large.text.includes(token));
  assert.equal((await f.request('/api/session', { method: 'POST', headers: { ...csrf, 'Content-Type': 'application/json' }, body: '{bad' })).status, 400);
  assert.equal((await f.request('/api/session', { method: 'POST', headers: csrf, body: token })).status, 415);
});

test('HTTPS required by default; forwarding trusted only explicitly from loopback proxy', async t => {
  const f = await fixture(t, { allowHttpLocal: false });
  assert.equal((await f.login()).status, 403);
  assert.equal((await f.login(token, { 'X-Forwarded-Proto': 'https' })).status, 403);
  assert.equal((await f.request('/api/health', { encrypted: true, headers: bearer })).status, 200);
});
test('trusted HTTPS proxy uses host-only Secure session cookies and same-origin CSRF', async t => {
  const f = await fixture(t, { allowHttpLocal: false, trustProxy: true });
  const login = await f.login(token, { 'X-Forwarded-Proto': 'https' });
  assert.equal(login.status, 200);
  assert.match(login.headers.get('set-cookie'), /^__Host-dealsoul-session=.*; Secure;/);
  const Cookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await f.request('/api/health', { headers: { Cookie, 'X-Forwarded-Proto': 'https' } })).status, 200);
  assert.equal((await f.request('/api/health', { headers: { Cookie } })).status, 403);
  assert.equal((await f.request('/api/health', { remoteAddress: '192.0.2.1', headers: { ...bearer, 'X-Forwarded-Proto': 'https' } })).status, 403);
});

test('HTTP development exception never permits remote peers or forwarded HTTP', async t => {
  const f = await fixture(t);
  assert.equal((await f.request('/api/health', { remoteAddress: '192.0.2.1', headers: bearer })).status, 403);
  assert.equal((await f.request('/api/health', { headers: { ...bearer, 'X-Forwarded-Proto': 'http' } })).status, 403);
  assert.equal((await f.request('http://[', { headers: bearer })).status, 400);
});

test('non-loopback binding requires a token or explicit unsafe opt-in', () => {
  for (const host of ['0.0.0.0', '::', '192.168.1.2', 'localhost', 'example.com']) {
    assert.throws(() => validateBind(host, {}), /Non-loopback/);
    assert.doesNotThrow(() => validateBind(host, { accessToken: token }));
    assert.doesNotThrow(() => validateBind(host, { allowUnsafeNoAuth: true }));
  }
  for (const host of ['127.0.0.1', '127.2.3.4', '::1']) assert.doesNotThrow(() => validateBind(host, {}));
});

test('exact served login script parses on Node24 and executes all browser destinations through a stripping proxy', async t => {
  assert.equal(Number(process.versions.node.split('.')[0]), 24, 'Run this regression suite using Node24');
  for (const basePath of ['', '/dealsoul', '/dealsoul/']) {
    const f = await fixture(t, { trustProxy: true, allowHttpLocal: false }, basePath);
    const base = publicBase(basePath), origin = 'https://mirai.xn--nbks.com';
    const proxyHeaders = { Host: 'mirai.xn--nbks.com', 'X-Forwarded-Proto': 'https' };
    // Simulate Caddy's uri strip_prefix, preserving query strings.
    const proxy = (destination, options = {}) => {
      const url = new URL(destination, origin);
      assert.equal(url.origin, origin);
      assert.ok(url.pathname === base.slice(0, -1) || url.pathname.startsWith(base), url.href);
      const upstream = url.pathname.slice(base.length - 1) || '/';
      return f.request(upstream + url.search, { ...options, headers: { ...proxyHeaders, ...options.headers } });
    };
    for (const suffix of ['', 'rooms/market', 'rooms/market/']) {
      const href = origin + base + suffix;
      const page = await proxy(href);
      assert.equal(page.status, 200);
      assert.match(page.headers.get('content-security-policy'), /base-uri 'self'/);
      const documentBase = new URL(page.text.match(/<base href="([^"]+)"/)[1], href).href;
      assert.equal(documentBase, origin + base);
      const scriptUrl = new URL(page.text.match(/<script src="([^"]+)"/)[1], documentBase);
      assert.equal(scriptUrl.href, origin + base + 'login.js');
      const js = await proxy(scriptUrl);
      assert.equal(js.status, 200);
      const checked = spawnSync(process.execPath, ['--check', '--input-type=commonjs'], { input: js.text, encoding: 'utf8' });
      assert.equal(checked.status, 0, checked.stderr);
      let submit, cookie, redirected, fetched;
      const field = { value: token }, status = { textContent: '' };
      const script = new Script(js.text, { filename: scriptUrl.href });
      script.runInNewContext({ URL, document: { baseURI: documentBase, getElementById: id =>
        id === 'login' ? { addEventListener: (event, handler) => { assert.equal(event, 'submit'); submit = handler; } } : id === 'token' ? field : status },
        fetch: async (url, options) => {
          fetched = url.href;
          assert.equal(fetched, origin + base + 'api/session');
          assert.equal(options.credentials, 'same-origin');
          const response = await proxy(url, { ...options, headers: { ...options.headers, Origin: origin } });
          assert.equal(response.status, 200);
          cookie = response.headers.get('set-cookie');
          return { ok: true };
        }, location: { replace: url => { redirected = url; } } });
      await submit({ preventDefault() {} });
      assert.equal(status.textContent, '');
      assert.equal(field.value, '');
      assert.equal(redirected, origin + base);
      assert.ok(cookie.includes(`Path=${base};`));
      assert.match(cookie, /; Secure;/);
      const headers = { Cookie: cookie.split(';')[0] };
      for (const route of [base, base + 'rooms/market', base + 'rooms/market/']) {
        const app = await proxy(route, { headers });
        assert.equal(app.status, 200);
        assert.match(app.text, /Game bootstrap/);
        const appBase = new URL(app.text.match(/<base href="([^"]+)"/)[1], origin + route);
        for (const [, value] of app.text.matchAll(/(?:src|href)="([^"]+)"/g)) {
          const url = new URL(value, appBase);
          assert.ok(url.pathname.startsWith(base));
          assert.equal((await proxy(url, { headers })).status, 200);
        }
      }
      assert.equal((await proxy(base + 'login.js', { headers })).text, js.text);
      assert.equal((await proxy(base + 'auth/login.js', { headers })).text, js.text);
      assert.equal((await proxy(base + 'app.js')).status, 401);
      assert.equal((await proxy(base + 'app.js', { headers })).status, 200);
      assert.equal((await proxy(base + 'missing.js', { headers })).status, 404);
      assert.equal((await proxy(base + 'api/missing', { headers })).status, 404);
      const save = await proxy(base + 'api/save', { headers });
      assert.equal(save.status, 200);
      const mutations = { ...headers, ...csrf, Origin: origin, 'Content-Type': 'application/json' };
      assert.equal((await proxy(base + 'api/load', { method: 'POST', headers: mutations, body: save.body })).status, 200);
      const sse = await proxy(base + 'api/turns?stream=1', { method: 'POST', headers: mutations, body: '{"input":"Look"}' });
      assert.equal(sse.status, 200);
      assert.match(sse.headers.get('content-type'), /text\/event-stream/);
      assert.equal(sse.headers.get('x-accel-buffering'), 'no');
      assert.match(sse.text, /event: committed/);
      assert.equal((await proxy(base + 'api/session', { headers })).status, 200);
      assert.equal((await proxy(base + 'api/session', { method: 'DELETE', headers: { ...headers, ...csrf, Origin: origin } })).status, 200);
      assert.equal((await proxy(base + 'api/session', { headers })).status, 401);
    }
    // If /dealsoul reaches upstream without its slash, the explicit base still resolves correctly.
    if (base !== '/') {
      const page = await proxy(origin + base.slice(0, -1));
      assert.equal(new URL(page.text.match(/<base href="([^"]+)"/)[1], origin + base.slice(0, -1)).href, origin + base);
    }
    const spoofed = await proxy(base, { headers: { 'X-Forwarded-Prefix': '/evil', 'X-Forwarded-Host': 'evil.example', 'X-Original-URI': '/evil' } });
    assert.ok(spoofed.text.includes(`<base href="${base}">`));
    assert.equal((await f.login(token, { ...proxyHeaders, Origin: 'https://evil.example' })).status, 403);
    assert.equal((await f.login(token, { ...proxyHeaders, Host: '127.0.0.1:3000', 'X-Forwarded-Host': 'mirai.xn--nbks.com', Origin: origin })).status, 403);
    assert.equal((await f.login(token, { ...proxyHeaders, 'X-Forwarded-Proto': 'https,http' })).status, 403);
  }
});

test('public base validation and unauthenticated root development SPA/static routing', async t => {
  for (const invalid of ['https://evil.example', '//evil.example', '/a/../b', '/a/./b', '/a?b', '/a#b', '/%2f', '/a\\b', '/a"', '/a\nb'])
    assert.throws(() => publicBase(invalid));
  const f = await fixture(t, { accessToken: '' });
  for (const route of ['/', '/market', '/market/']) {
    const page = await f.request(route);
    assert.equal(page.status, 200);
    assert.ok(page.text.includes('<base href="/">'));
    assert.equal((await f.request('/app.js')).status, 200);
  }
  assert.equal((await f.request('/api/missing')).status, 404);
  assert.equal((await f.request('/missing.js')).status, 404);
  assert.equal((await f.request('/%zz')).status, 400);
  assert.equal((await f.request('/%2e%2e%2f.env')).status, 403);
});


test('proxy CSRF authority normalizes Host ports and refuses malformed or forwarded authorities', async t => {
  const f = await fixture(t, { trustProxy: true, allowHttpLocal: false });
  const headers = { 'X-Forwarded-Proto': 'https', Host: 'mirai.xn--nbks.com:443', Origin: 'https://mirai.xn--nbks.com' };
  assert.equal((await f.login(token, headers)).status, 200);
  assert.equal((await f.login(token, { ...headers, Host: 'mirai.xn--nbks.com:8443' })).status, 403);
  assert.equal((await f.login(token, { ...headers, Host: '[::1]:443', Origin: 'https://[::1]' })).status, 200);
  for (const Host of ['evil.example/path', 'user@evil.example', 'a\\b', 'a#b', 'a?b', 'a b', ''])
    assert.equal((await f.login(token, { ...headers, Host })).status, 400);
});

test('served login script clears password on server rejection and network failure without navigating', async t => {
  const f = await fixture(t);
  const js = await f.request('/login.js');
  for (const fails of [false, true]) {
    let submit;
    const field = { value: token }, status = { textContent: '' };
    new Script(js.text).runInNewContext({ URL,
      document: { baseURI: 'http://localhost/', getElementById: id => id === 'login' ?
        { addEventListener: (_, fn) => { submit = fn; } } : id === 'token' ? field : status },
      fetch: async () => { if (fails) throw new Error('offline'); return { ok: false, status: 401 }; },
      location: { replace: () => assert.fail('failed login must not redirect') } });
    await submit({ preventDefault() {} });
    assert.equal(field.value, '');
    assert.ok(status.textContent.length > 0);
    assert.ok(!status.textContent.includes(token));
  }
});
