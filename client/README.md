# Dealsoul client

Responsive React/TypeScript SPA. All world state and numeric balances come from the server. No production fixtures, fabricated responses, or client-side Deal execution.

## Install and run

Use Node >=22.14 for this client. The **server requires a newer runtime with `node:sqlite.backup` (Node 24 recommended)**; Node 22.14 cannot start its HTTP server or full test suite.

```sh
npm install
npm test
npm run test:contract  # reads ../server code; temporary SQLite DB under OS temp
npm run build
npm run dev
```

The development server binds to loopback and proxies `/api` to `http://127.0.0.1:3000`. Run the server separately using its documented instructions. Production builds use Vite base `/dealsoul/`, so JS and CSS load from `/dealsoul/assets/`. Every API call derives its prefix from Vite's `import.meta.env.BASE_URL`: production uses same-origin `/dealsoul/api`, while development keeps `/api`. The existing production proxy strips `/dealsoul` before forwarding. No production hostname, port or secret is embedded in the client.

`src/urls.ts` contains the independently testable base derivation, including trailing-slash normalization, nested bases and Vite relative bases. Absolute asset bases contribute only their path so API requests stay on the page's origin. Native Node tests default to root when Vite's environment is absent. Endpoint paths below describe server routes; the client adds the configured app prefix. Vite's standard `--base` override is also honored by API calls.

## Android Chrome installation

Serve the built client over HTTPS at the configured public mount (`/dealsoul/` in production). Open the app in Android Chrome, then choose **⋮ → ホーム画面に追加 → インストール**. Both the server login page and the app's Settings page offer **Dealsoul をインストール** when Chrome provides an installation prompt. Chrome decides when that prompt is available; the menu instructions remain visible when it is unavailable. Installed apps open in a standalone window. Playing still requires a network connection; offline navigation shows the existing offline notice.

The manifest uses relative `id`, `scope` and `start_url` so development and production resolve to their own mount. The production identity remains `/dealsoul/`. The login page loads public `install.js`, registers the scoped worker, and permits the manifest, icons and worker in its Content Security Policy. API data and login HTML are never cached by the worker. After updating server source, restart the server using the existing deployment procedure to apply the login page and CSP changes; sessions issued before the persistent-session update require one new login. Rebuild with `npm run build` to refresh `dist`.

## Offline dependency fallback

Registry lookup failed with `EAI_AGAIN registry.npmjs.org` during QA. The previous installation used absolute symlinks into another project and could not be reproduced independently. `package.json` and `package-lock.json` now use the checked-in `vendor/*.tgz` files for every dependency. A fresh `npm install` with an empty cache succeeds without registry packages. `npm ci` can also use this lockfile. No install-time downloads or global tools are required.

**The current offline toolchain supports Linux ARM64 with glibc only**, matching this Raspberry Pi. Other platforms need their native TypeScript, Rolldown and Lightning CSS packages before this fallback can support them. This is not a verified cross-platform dependency bundle.

The tarballs were made from the previously available package directories, with original source and license files retained. Unavailable optional platform dependencies were removed from bundled package metadata; all required dependencies are explicit local packages at the root. SHA-256 checksums are in `vendor/SHA256SUMS`. These are local fallback bundles, not claimed to be unmodified registry tarballs. When registry access is restored, the toolchain can be replaced with normal registry versions and a regenerated lockfile.

`scripts/build.mjs` invokes Vite through Node and stages the native TypeScript executable plus its standard libraries into a temporary directory. The workspace filesystem does not retain executable permissions. The temporary compiler is removed after the build. This also avoids depending on executable permission for npm `.bin` links.

## Expanded server integration

The client reads `/api/dashboard` for saved conversations, three financial statements, ledger, ventures, discovered needs, memories/relationships, learning history, vocabulary, active interviews and saved settings. Calculated MRR, churn, CAC, LTV and support hours come from `/api/ventures/:id/metrics`; the weekly aggregation comes from `/api/learning/report`. Missing metrics stay unknown, including null LTV. No economic values are calculated in the browser.

SSE `automatic` responses display Mina reviews and Tiger openings immediately. After a committed turn, the client refreshes expanded records; when new stored turns exist it reconciles the conversation with that history, including interview judgments and reviews stored outside the streamed response. Reload restores the last 40 server turns. Automatic grading prompts marked by the server are hidden as player messages.

Vocabulary uses `POST /api/vocabulary` and `DELETE /api/vocabulary/:id`; it is included in SQLite saves. Legacy browser notes remain available for explicit, per-note migration into the current game. Settings use `PUT /api/settings` and display the returned values; failed writes never claim success. Difficulty uses the actual adaptive/beginner/intermediate/advanced values. Optional review questions submit to `/api/learning/review/:id/answer` and display the server's assessment.

Known Tigers can receive an explicit numeric plan through `/api/pitches`. Conversation continues through the normal turn API. Timeout usage comes from persisted active sessions; the allowance of two is the server's current enforced rule. Deal signing retains the complete clause list, checkbox plus literal `Deal`, breach block, and stamp only after a confirmed sealed result.

A missing dashboard (404/405) falls back to `/api/state` with a visible compatibility message. Missing optional report/metrics endpoints leave those values unavailable. Other dashboard failures remain errors; failed optional requests show a notice while preserving the base snapshot. Undiscovered NPCs/places and relations to unknown NPCs stay filtered. Gameplay mutations use free text, explicit interview requests and explicit Deal confirmation; administrative relationship/need/venture mutation endpoints are not exposed as gameplay shortcuts.

See `QA.md` for current verification and precise remaining limits.

## Login and session integration

The current server's `src/auth.js` and README define cookie sessions. Login lasts 30 days from sign-in, including browser closure and server restarts. Logout or an access-token change ends that session. Authentication is persisted separately from game saves. Every API request explicitly uses `credentials: 'same-origin'` and `cache: 'no-store'`. All mutations, including POST turns with fetch/SSE, settings, vocabulary deletion, new game, SQLite upload, login and logout, send `X-Dealsoul-CSRF: 1`. The provisional `X-Dealsoul-Client` header is not the server's CSRF contract.

When any API call returns 401 (including `/api/state`, dashboard and optional enrichment), the SPA clears the displayed game/history, closes dialogs, stops active stream display and shows a responsive login form. The entered token is sent only as JSON `{token}` to `POST /api/session`; the password input is cleared immediately. The client keeps no token in React state, localStorage, sessionStorage, URLs or frontend configuration. It never reads the HttpOnly cookie or sends Authorization headers. Successful login reloads current server state and history; rejected login stays on the form. Failed gameplay mutations are never automatically replayed after login. A 403 stays an error, since it can indicate HTTPS/origin/CSRF configuration.

Settings shows **ログアウト** when `GET /api/session` confirms authentication. Logout uses `DELETE /api/session` with the CSRF header and clears the game view after success or an already-expired session. Network/server failures keep the view and report failure so the user can retry logout. With server auth disabled, session endpoints return 404 and ordinary gameplay remains available without a login/logout control. Existing localStorage is used only for explicit migration of legacy vocabulary notes.

The server may present its own login page before serving the SPA; the SPA also handles session expiry and proxied development access. Host UI and API at the same origin over HTTPS. Cookies are issued and secured by the server (`HttpOnly`, `Secure`, `SameSite=Strict` in HTTPS mode); this client does not configure server auth or proxy settings. For local HTTP development, follow the server README's explicit local-only exception. No deployment is performed here.

Auth verification uses generated, temporary test credentials and isolated temporary SQLite files. `npm run test:contract` exercises the actual current server auth middleware before route dispatch, including cookie issuance/revocation and the existing gameplay/save regressions. `npm run qa:dom` needs an independently available JSDOM module (`DEALSOUL_JSDOM_MODULE`); it checks the built SPA's login, expiry and logout behavior plus previous UI flows. These in-process tests do not replace real browser/mobile or HTTPS proxy testing.
