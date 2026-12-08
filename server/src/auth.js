import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { DomainError } from './routes.js';
import { publicBase, withBase } from './paths.js';
import { createSessions } from './sessions.js';

const hash = value => createHash('sha256').update(value).digest();
const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
const sessionMs = 30 * 24 * 60 * 60 * 1000;
export function isLoopback(host) {
  return host === '::1' || (isIP(host) === 4 && host.startsWith('127.')) ||
    (host.startsWith('::ffff:') && isLoopback(host.slice(7)));
}
export function validateBind(host, auth) {
  if (!isLoopback(host) && !auth.accessToken && !auth.allowUnsafeNoAuth)
    throw new Error('Non-loopback bind requires DEALSOUL_ACCESS_TOKEN or DEALSOUL_UNSAFE_NO_AUTH=1');
}

// These assets are fixed strings: never interpolate configuration or credentials.
const loginHtml = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#101b20"><link rel="manifest" href="manifest.webmanifest"><link rel="apple-touch-icon" href="icons/icon-192.png"><meta name="mobile-web-app-capable" content="yes"><title>Dealsoul ログイン</title><style>body{font-family:system-ui;background:#101b20;color:#f3ead9;max-width:32rem;margin:12vh auto;padding:1.5rem}form{display:grid;gap:1rem}input,button{font-size:1.1rem;padding:.9rem}button{background:#c7984b;border:0;border-radius:.3rem}label{display:grid;gap:.5rem}</style></head><body><h1>Dealsoul ログイン</h1><form id="login"><label>パスワード<input id="token" type="password" inputmode="numeric" autocomplete="current-password" required maxlength="4096"></label><button>ログイン</button><p>ログインは30日間保持されます。</p></form><p id="status" role="status"></p><section aria-labelledby="install-title"><h2 id="install-title">アプリとして使う</h2><p id="install-help">Android の Chrome は右上の ⋮ →「ホーム画面に追加」→「インストール」から追加できます。</p><button id="install-app" type="button" hidden>Dealsoul をインストール</button><p id="install-status" role="status"></p></section><script src="login.js" defer></script><script src="install.js" defer></script></body></html>`;
const loginJs = `document.getElementById('login').addEventListener('submit',async event=>{event.preventDefault();const field=document.getElementById('token');const token=field.value;try{const base=new URL('.', document.baseURI);const response=await fetch(new URL('api/session',base),{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Dealsoul-CSRF':'1'},body:JSON.stringify({token})});if(response.ok)location.replace(base.href);else document.getElementById('status').textContent='ログイン失敗 (HTTP '+response.status+')';}catch{document.getElementById('status').textContent='通信に失敗しました。';}finally{field.value='';}});`;

export function createAuth(settings, { readJson, sendJson }) {
  const base = publicBase(settings.basePath);
  const enabled = !!settings.accessToken;
  const expected = hash(settings.accessToken);
  const sessions = enabled ? createSessions(settings.sessionPath, settings.accessToken, base) : null;
  const matches = value => typeof value === 'string' && value.length <= 4096 && timingSafeEqual(expected, hash(value));
  return async function authorize(req, res, url) {
    if (!enabled) return false;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Vary', 'Cookie, Authorization');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
    const local = isLoopback(req.socket.remoteAddress || '');
    const secure = !!req.socket.encrypted || (settings.trustProxy && local && req.headers['x-forwarded-proto'] === 'https');
    if (!secure && !(settings.allowHttpLocal && local && !req.headers['x-forwarded-proto']))
      throw new DomainError('HTTPS required', 'https_required', 403);
    // Host is preserved by Caddy. Never use X-Forwarded-Host for CSRF authority.
    let externalOrigin;
    try {
      const authority = req.headers.host;
      if (!authority || /[\s\\/@?#]/.test(authority)) throw new Error();
      externalOrigin = new URL(`${secure ? 'https' : 'http'}://${authority}`).origin;
    } catch { throw new DomainError('Invalid Host', 'invalid_host', 400); }
    const cookieName = secure ? (base === '/' ? '__Host-dealsoul-session' : '__Secure-dealsoul-session') : 'dealsoul-local-session';
    const cookie = value => `${cookieName}=${value}; Path=${base}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
    const now = Date.now();
    const cookies = (req.headers.cookie || '').split(';').map(v => v.trim()).filter(v => v.startsWith(cookieName + '='));
    const id = cookies.length === 1 ? cookies[0].slice(cookieName.length + 1) : '';
    const validSession = sessions.valid(id, now);
    const authorization = req.headers.authorization || '';
    const bearer = authorization.startsWith('Bearer ') && matches(authorization.slice(7));
    const authenticated = authorization ? bearer : validSession;
    const sessionPath = url.pathname === '/api/session';
    const api = url.pathname === '/api' || url.pathname.startsWith('/api/');
    if (api && !authenticated && !(sessionPath && req.method === 'POST')) {
      res.setHeader('WWW-Authenticate', 'Bearer');
      throw new DomainError('Unauthorized', 'unauthorized', 401);
    }
    if (api && !safeMethods.has(req.method)) {
      // A custom header forces cross-origin browser requests through preflight.
      // No CORS permission is supplied. Origin is also checked when present.
      const origin = req.headers.origin;
      if (req.headers['x-dealsoul-csrf'] !== '1' || req.headers['sec-fetch-site'] === 'cross-site' ||
          (origin && origin !== externalOrigin))
        throw new DomainError('CSRF check failed', 'csrf_failed', 403);
    }
    if (sessionPath && req.method === 'POST') {
      if ((req.headers['content-type'] || '').split(';')[0].trim().toLowerCase() !== 'application/json')
        throw new DomainError('JSON required', 'invalid_session', 415);
      const body = await readJson(req, 8192);
      if (!matches(body.token)) throw new DomainError('Unauthorized', 'unauthorized', 401);
      const next = randomBytes(32).toString('base64url');
      if (!sessions.issue(id, next, now + sessionMs, now)) throw new DomainError('Session limit reached', 'session_limit', 503);
      res.setHeader('Set-Cookie', cookie(next) + '; Max-Age=' + sessionMs / 1000);
      sendJson(res, 200, { authenticated: true });
      return true;
    }
    if (['GET', 'HEAD'].includes(req.method) && ['/login.js', '/auth/login.js'].includes(url.pathname)) {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Content-Length': Buffer.byteLength(loginJs) });
      res.end(req.method === 'HEAD' ? undefined : loginJs);
      return true;
    }
    // These files contain no game or session data and support installation before login.
    if (['GET','HEAD'].includes(req.method) && (
      ['/sw.js','/offline.html','/manifest.webmanifest','/install.js'].includes(url.pathname) ||
      /^\/icons\/(?:icon-(?:192|512)|maskable-512)\.png$/.test(url.pathname) ||
      /^\/assets\/[\w-]+\.(?:js|css|woff2)$/.test(url.pathname)
    ))return false;
    if (authenticated) {
      if (sessionPath && req.method === 'DELETE') {
        sessions.revoke(id);
        res.setHeader('Set-Cookie', cookie('') + '; Max-Age=0');
        sendJson(res, 200, { authenticated: false });
        return true;
      }
      if (sessionPath && req.method === 'GET') {
        sendJson(res, 200, { authenticated: true });
        return true;
      }
      return false;
    }
    if (!api && ['GET', 'HEAD'].includes(req.method)) {
      let body, type;
      if (url.pathname === '/' || !url.pathname.split('/').at(-1).includes('.')) { body = withBase(loginHtml, base); type = 'text/html'; }
      if (body) {
        res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; img-src 'self'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'");
        res.writeHead(200, { 'Content-Type': type + '; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
        res.end(req.method === 'HEAD' ? undefined : body);
        return true;
      }
    }
    res.setHeader('WWW-Authenticate', 'Bearer');
    throw new DomainError('Unauthorized', 'unauthorized', 401);
  };
}
