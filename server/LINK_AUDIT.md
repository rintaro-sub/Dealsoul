# Dealsoul server link audit — 2026-11-21

Server changes are complete and locally verified. Production deployment and real
browser login are **not verified**. No client files or external proxy files were
changed; no password change or persistent process was introduced.

## Findings and repairs

- The previous template literal emitted `replace(//+$/, '')`, making the whole
  login script fail to parse. Removed regex/string trimming entirely. The exact
  served script now uses `new URL('.', document.baseURI)`,
  `new URL('api/session', base)`, and `location.replace(base.href)`.
- A stripped upstream request cannot reveal the external mount. Added validated
  `DEALSOUL_BASE_PATH`: empty means `/`; `/dealsoul` and `/dealsoul/` both mean
  `/dealsoul/`. The local server `.env` now specifies `/dealsoul`; the existing
  owner credential and other settings were preserved.
- Server login HTML and served static/SPA HTML receive a first `<base>` element.
  Script URLs and relative assets therefore resolve consistently from the mount
  root, including nested routes and their trailing-slash variants. The login
  CSP permits the same-origin base and its fixed inline styling.
- Both `/login.js` and legacy `/auth/login.js` return the identical script before
  and after authentication. Previously authenticated requests fell through to
  static lookup and could return 404. Protected application assets remain 401
  without credentials; missing authenticated assets remain 404, not SPA HTML.
- Subpath sessions use `__Secure-dealsoul-session; Path=/dealsoul/; Secure;
  HttpOnly; SameSite=Strict`, with no Domain. Root HTTPS retains the required
  `__Host-` cookie and `Path=/`; HTTP-local development uses its separate cookie.
  Logout expires the same cookie path. Existing sessions require login again
  when the server restarts; no persistent session database exists.
- CSRF authority comes from normalized HTTPS/HTTP + preserved Host, including
  IPv6 and default ports. Invalid Host authorities fail closed. Forwarded host,
  prefix and original-URI headers cannot select destinations or CSRF authority.
  Forwarded HTTPS is trusted only from loopback with explicit trust enabled.
- Static serving now captures the distribution path per server instance, so
  routing tests use isolated fixtures without mutating global client settings.

## URL/routing contract

| Surface | Root development | Public production | Upstream after Caddy strip |
| --- | --- | --- | --- |
| Login / app home | `/` | `/dealsoul/` | `/` |
| Login script | `/login.js` | `/dealsoul/login.js` | `/login.js` |
| Legacy login script | `/auth/login.js` | `/dealsoul/auth/login.js` | `/auth/login.js` |
| Session POST/GET/DELETE | `/api/session` | `/dealsoul/api/session` | `/api/session` |
| All API/save/load routes | `/api/...` | `/dealsoul/api/...` | `/api/...` |
| Turn SSE POST | `/api/turns?stream=1` | `/dealsoul/api/turns?stream=1` | `/api/turns?stream=1` |
| Bundle / stylesheet | `/assets/...` | `/dealsoul/assets/...` | `/assets/...` |
| Nested SPA route | `/rooms/market[/]` | `/dealsoul/rooms/market[/]` | `/rooms/market[/]` |

API routes keep their explicit method/path contract; unknown API paths return
JSON errors and never fall through to SPA HTML. HEAD has no response body.
Malformed percent encoding and decoded traversal are rejected by static serving.
The SSE route uses the same authentication/CSRF/queue as normal API mutations,
returns event-stream content and `X-Accel-Buffering: no`, and emits no separate
request URLs. Save's attachment filename is relative metadata, not navigation.
No server redirect leaves the configured mount. Provider URLs in `llm.js` are
outbound configured API endpoints, unrelated to the public mount.

The existing production build was inspected read-only: its HTML asset URLs use
`/dealsoul/assets/...`; the client API helper uses Vite's public base and sends
same-origin credentials plus the mutation CSRF header. No client changes were
made. Compiled absolute frontend URLs must match the deployment mount; adding a
base element cannot rewrite URLs embedded inside a compiled bundle. Root
frontend development uses Vite's root base and `/api` development proxy.

## Proxy gap and deployment requirements

Read-only inspection of `/etc/caddy/mirai.d/dealsoul.caddy` confirmed that Caddy
strips `/dealsoul` and preserves Host while setting forwarded HTTPS. However,
its `handle /dealsoul/*` does **not** match bare `/dealsoul`; the virtual host's
fallback sends that URL to a different service. Node cannot repair a request
it never receives. The ready replacement [deploy/dealsoul.caddy](deploy/dealsoul.caddy)
adds `redir /dealsoul /dealsoul/ 308` before the existing handler. Applying it
requires work outside this server-only scope and was not performed.

Restart the existing Node service with the updated server source and `.env`;
do not start a second instance. Then apply/validate/reload the proxy snippet in
the hosting environment. Preserve original Host, strip the mount exactly once,
keep upstream loopback-only, and do not add credential-bearing request logs.
The server intentionally does not guess a prefix from arbitrary headers.

## Verification

- Node **v24.22.1**, full `npm test`: **69 tests passed, 0 failed**.
- Regression tests retrieve actual HTTP login responses, extract/resolve their
  emitted base and script URL, then run Node24 `--check` on the exact script body
  and execute that same body with `vm.Script`. They submit through a Caddy-style
  stripping adapter and assert exact session POST destination, CSRF/credentials,
  cookie path, cleared password, mount-root redirect, and failure behavior.
- Matrix: root, `/dealsoul`, `/dealsoul/`; home, nested SPA paths with/without
  slash; both login-script aliases; authenticated/public development and
  unauthenticated assets; relative and mount-absolute HTML URLs; save/load and
  SSE; logout; malformed/static traversal; spoofed forwarding and Host/Origin.
  Existing full-suite auth, game, persistence and provider tests also pass.
- A live GET to `https://mirai.xn--nbks.com/dealsoul/login.js` was attempted with
  the existing owner token read privately into the Authorization header. It
  failed with `URLError` in this restricted network environment; no credential
  or response body was printed. No live session/game mutation was attempted.
- Real browser login, live script bytes after deployment, Caddy canonicalization
  and actual browser cookie acceptance remain unverified.
