# Dealsoul server

Node 24 + built-in SQLite; no npm dependencies. All changes in this integration live in `server/`. The client and canon are read without modification. No permanent server, publication, credentials file access, or scheduling changes are part of this work.

## Run

```sh
node --version                  # Node 24
DEALSOUL_DISABLE_LLM=1 npm start # offline: safe GM/Mina unavailable responses
npm start                       # configured providers, optional local .env
```

Defaults: `127.0.0.1:3000`; SQLite `data/dealsoul.sqlite`. Configuration: `DEALSOUL_HOST`, `DEALSOUL_PORT`, `DEALSOUL_DB`, `DEALSOUL_CLIENT_DIST`, `GM_BASE_URL`, `GM_API_KEY`, `GM_MODEL`, `MINA_BASE_URL`, `MINA_API_KEY`, `MINA_MODEL`. GM defaults to Qwen (`qwen3.8-27b`); Mina defaults to `https://api.kimi.ai/coding/v1`, `kimi-for-coding`. Provider calls time out after 120 seconds. Provider secrets and error response bodies are not returned to the client. Existing `client/dist`, if present, is served by this server.

## Integrated behavior

### Optional access control and hosting

Set `DEALSOUL_ACCESS_TOKEN` through the deployment environment to protect every
`/api` route (including health, save/load, reset, unknown routes and SSE) and the
static UI bootstrap. No token is embedded in HTML, bundles, response bodies or
server logs. Do not put it in URLs, frontend build variables, or proxy access
logs. The application never logs request headers or login bodies; configure the
HTTPS proxy to do the same. This is a single-owner shared game, with no separate
accounts or permissions.

Without a token, loopback development remains public. Startup rejects any other
bind address unless a token is configured or `DEALSOUL_UNSAFE_NO_AUTH=1` explicitly
opts into public unauthenticated access. This applies in every environment, not
just `NODE_ENV=production`. Use numeric loopback addresses (`127.0.0.1`, `::1`);
hostnames are conservatively treated as non-loopback. The unsafe flag does not
disable authentication when a token is configured.

For Pi hosting, keep Node bound to loopback and place an HTTPS reverse proxy in
front of it. Set `DEALSOUL_TRUST_PROXY=1` only with that trusted proxy on the same
machine. Forward the original `Host`, overwrite `X-Forwarded-Proto` with `https`
only on the HTTPS listener, and block direct access to the Node port. Forwarded
protocol headers are accepted only from a loopback peer with this explicit flag;
remote peers cannot declare themselves secure. Plain HTTP is rejected when auth
is enabled. For local HTTP development only, explicitly set
`DEALSOUL_ALLOW_HTTP_LOCAL=1`; the connection must be loopback and have no forwarded
protocol header. Root production cookies use `__Host-dealsoul-session`, `Secure`,
`HttpOnly`, `SameSite=Strict`, `Path=/`, with no Domain. Subpath hosting uses
`__Secure-dealsoul-session` with the configured mount as its cookie Path. The local HTTP exception
uses a separate `dealsoul-local-session` cookie without Secure. Do not enable the
HTTP exception for hosting.

Unauthenticated browser navigation receives a server-owned login form. It sends
the user-supplied token directly in a small JSON POST, clears the password input,
and navigates to the configured public app base after success. It never stores the access token in browser
storage. Random opaque session cookies last 30 days from login, rotate on login,
and are revoked on logout. Keyed digests of session identifiers and expiry times
are persisted in `<DEALSOUL_DB>.sessions.sqlite` (owner-only permissions), separate
from game saves and imports. Sessions survive server restarts and new games;
changing the environment token invalidates existing sessions after restart. There
is a limit of 1024 live sessions. Login bodies are limited to 8 KiB, tokens to
4096 characters; comparisons use constant-time comparison of fixed-size SHA-256
digests. The access token and raw session identifiers are never stored in the session database.

For a stripping proxy, set `DEALSOUL_BASE_PATH=/dealsoul` (either trailing slash
is accepted); leave it empty for root development. This is the external mount,
not an upstream routing prefix: Node still receives `/api/...`, `/login.js`,
`/assets/...`, and SPA routes. Forwarding prefix/host/original-URI headers do not
select the public base or CSRF authority. The proxy must preserve `Host`.
Server HTML includes an explicit base so nested SPA routes resolve relative
assets and login requests at the mount. A client bundle's compiled absolute
URLs must also match the deployment mount; server HTML cannot change those.
See [the production link audit](LINK_AUDIT.md) for proxy requirements and checks.

### Required client session API (client unchanged)

The existing client has **not** been modified. With authentication enabled its
state-changing fetches must add `X-Dealsoul-CSRF: 1` before it can play, reset,
load or change settings. The server login page already sends this header.

| Request | Behavior |
| --- | --- |
| `POST /api/session` | `Content-Type: application/json`, `X-Dealsoul-CSRF: 1`, JSON `{ "token": userSuppliedToken }`; success sets HttpOnly cookie and returns `{ "authenticated": true }` |
| `GET /api/session` | Cookie or Bearer required; returns `{ "authenticated": true }` |
| `DELETE /api/session` | Cookie or Bearer plus CSRF header required; revokes the presented cookie session, expires cookie, returns `{ "authenticated": false }` |

Same-origin fetch sends cookies by default; explicitly using
`credentials: 'same-origin'` makes the intent clear. JavaScript does not read the
HttpOnly cookie or attach the access token to normal calls. All non-safe API
methods (anything except GET/HEAD/OPTIONS, including login/logout and Bearer
calls) require `X-Dealsoul-CSRF: 1`. When present, Origin must exactly match the
external scheme and Host; cross-site Fetch Metadata is rejected. The server
does not grant CORS access. Host the UI and API at the same origin.

```js
// After the server-owned login form establishes the cookie:
const appBase = new URL('.', document.baseURI);
await fetch(new URL('api/new-game', appBase), {
  method: 'POST', credentials: 'same-origin',
  headers: { 'Content-Type': 'application/json', 'X-Dealsoul-CSRF': '1' },
  body: JSON.stringify({ player_name: 'Player' })
});
// Stream the existing POST SSE response with fetch and response.body:
await fetch(new URL('api/turns?stream=1', appBase), {
  method: 'POST', credentials: 'same-origin',
  headers: { 'Content-Type': 'application/json', 'X-Dealsoul-CSRF': '1' },
  body: JSON.stringify({ input: 'Look around' })
});
await fetch(new URL('api/session', appBase), {
  method: 'DELETE', credentials: 'same-origin',
  headers: { 'X-Dealsoul-CSRF': '1' }
});
```

Handle `401` by navigating to the configured app base to log in again. `403` indicates a transport or
CSRF failure. Read-only downloads such as `/api/save` work with same-origin
cookies. Native EventSource cannot make the existing POST turn request or attach
its custom header; use fetch streaming for turns. API tools may alternatively
send `Authorization: Bearer <user-supplied-token>` over HTTPS (and the CSRF header
for mutations); token query parameters are never accepted. An invalid explicit
Authorization header fails even if a valid cookie is present. In no-token mode
the session endpoints are inactive and existing public API behavior is retained.

Authentication does not make arbitrary SQLite uploads trustworthy: an
authenticated owner can still replace the shared game. Protect the Pi's HDD
backups and avoid importing untrusted databases. Apply proxy request/login rate
limits and body/time limits appropriate to the Pi before public hosting; there
is no built-in brute-force rate limiter.

- Free text enters `/api/turns`. Every specified action is dispatched through `actions.js` into the expanded domain modules. Validation rehearses actions against SQLite savepoints, including aggregate cash/inventory constraints; invalid output gets one regeneration. The final actions, facts, memories, checks, clock and day closes commit in one transaction. HTTP mutations are serialized across awaited provider calls. Code resolves seeded probability checks and redraws the state from SQLite.
- Supported actions: `buy`, `sell`, `pay`, `receive`, `borrow`, `repay`, `hire`, `fire`, `rent`, `move`, `inventory_adjust`, `craft`, `gift`, `promise`, `relation_delta`, `reveal_need`, `create_venture`, `update_venture`, `propose_deal`, `seal_deal`, `start_pitch`, `end_scene`. GM-proposed `seal_deal` is rejected: only the explicit confirmation endpoint may seal. Borrowing/rent produce drafts, and borrowing advances cash only after sealing. Venture updates support `design`, `attach_need`, `fit`, `prototype`, `launch`, `advertise`. Prototype actions consume development days. Travel may specify `travel_days` and `travel_cost`.
- A GM `world_request: {district_id,shop_type,keyword}` first searches persisted places and checks district/type caps. A missing location gets a separate low-temperature GM generation call; complete owner, prices, hours, customers, one or two preexisting pains and at least one existing NPC relationship are validated and saved before normal narration resumes. Immutable entities cannot be rewritten. Generated known market prices must stay within 0.5–2 times the market. Normal GM `new_entities` remains empty: creation is restricted to the generation path. This also applies to named places/NPCs in narration, dialogue, facts and memories. Conservative text checks reject recognizable unpersisted names without maintaining a list of invented businesses; these checks are heuristic, not complete named-entity recognition. Unknown `move` destinations request `world_request` on the GM correction attempt. Generated place IDs and names are included in the next GM prompt. World JSON uses English keys and ID/enums with Japanese descriptive values allowed; schema failures get one generator retry with field-specific errors. A turn can request world generation once (at most two generator calls). Diagnostic warnings contain only fixed stage, attempt and error codes, with no input, model output, prompt or credentials.
- Scene endings, Deal proposals/sealing, interview endings and English scenes trigger automatic Mina grading. Skills, thinking holes, reflections, correction items and review prompts persist; three demonstrated successful practices close a hole. Seventh mornings request and store a Mina growth report. Due review questions are optional. Undiscovered needs and unobserved city facts are excluded from Mina context. Mina failures preserve committed gameplay. Settings control reflection/correction prompts, while grading still runs.
- Tiger calls use the GM provider, separately per selected Tiger. Opening question + up to three player answers; two Mina timeouts; ordinary Mina consultation is deferred during interviews. Each of the five unique scores needs a literal quotation from the server's stored player transcript. Client-supplied quotation lists cannot establish evidence; score submission from clients is disabled. Explicit contradictory cash claims force `numeric_basis=0`. Code decides invest/conditional/decline. Offers must respect the Tiger's investment cap and include ownership/terms. Funding creates an English/Japanese investment Deal draft and enters the ledger only when sealed. Same-plan retries require 30 days. Failed final scoring can be retried by repeating the last answer without consuming another exchange.
- Sealed Deals and obligation terms are immutable. Scheduled payments, deliveries, recurring intervals/end dates, numeric penalties/liability caps, arrears, collateral seizure, breach marks and clearance are code managed. No deadline means no deadline breach. Amendments require a new Deal with recorded agreement of the same parties. Service/forbearance obligations may have database conditions (`venture_operating`, `inventory_at_least`, `no_sales`); unmeasurable clauses remain `unresolved`, with an event record. They are not silently declared performed. `execution_status` distinguishes structured and unstructured contracts.
- Daily close handles contract/loan deadlines, wages/rent and arrears, perishable metadata, venture sales, monthly subscription acquisition/renewal billing, churn, magic-stone expense, support demand, specification-hole incidents, staff morale/resignation/misconduct, market updates and cash-shortage events. Repeated closure of the same day is idempotent. Closing summaries include cash and financials. Initial default seizes the cart/residence and records the remaining labor debt without ending the game.
- Profitable ventures attract competitors after five days. Competitors split the same demand and use the same price/capacity/magic-cost arithmetic, track their own cash/revenue/expense, and shrink unmet needs. Insolvent competitors stop selling. This is a simplified competition model.
- Each day has deterministic background events/opportunities plus a separate optional GM city call supporting facts, needs, market supply/demand and NPC relations. Provider failure leaves deterministic progression intact. Rumors traverse one existing graph edge per day. City events/opportunities stay hidden until investigated; `/api/needs?gm=1` no longer reveals hidden needs.
- Small talk cannot carry business/money actions. The first six exchanges with the same speaker are free; later exchanges cost a slot. Proposals need an objection literally present in stakeholder dialogue, and concessions need a concrete quoted player statement. Explicit NPC claim references are checked against known relationships/memories. GM Mina dialogue and Japanese from English-only speakers are rejected.

## API

JSON failures return `{error,code}` with an HTTP error status. All existing client core endpoints remain available.

| Endpoint | Purpose |
|---|---|
| `GET /api/health`, `/state`, `/dashboard` | Status and dashboard data; no undiscovered needs |
| `POST /api/new-game` `{player_name}` | Back up the old database and reset |
| `POST /api/turns` `{input,target?,settings?}` | Free text; `target:"mina"`, prefix `ミナ`, or `タイム` routes to Mina |
| `POST /api/turns?stream=1` | SSE: `turn`, `narration`, `dialogue`, `automatic`, `state` |
| `GET /api/conversations` | Last 40 stored turns with parsed responses |
| `POST /api/advance` `{time_cost:0..4}` | Advance slots and run crossed closes/city generation |
| `POST /api/daily-close` | Explicit next-day close and city generation |
| `GET /api/ledger`, `/market` | Double entries, three financial statements, market |
| `POST /api/market/trade` | Structured trade using domain validation |
| `GET /api/deals` | All Deals and drafts |
| `POST /api/deals/propose` | `{counterparty_id,drafter_id?,language?,terms,amends_deal_id?}` |
| `POST /api/deals/:draft_id/seal` | `{confirmation:"Deal",amends_deal_id?}`; explicit sealing |
| `POST /api/seal` | Alias with `draft_id` in the body |
| `POST /api/deals/clear-breach` | Settle recorded debts and optional `atonement` |
| `GET /api/people`, `/people/:id` | Persona, player relation, memories and graph |
| `POST /api/people/relation`, `/people/link` | Structured relationships |
| `GET /api/staff`; `POST /api/staff/hire`, `/staff/:id/fire` | Employment |
| `GET /api/map` | Persisted places |
| `POST /api/world/generate` | Search/generate from `{district_id,shop_type,keyword?}` |
| `GET /api/world/events` | Discovered events and rumors heard by player |
| `GET /api/discoveries` | Discovered needs/facts/events |
| `POST /api/discoveries` `{npc_id,evidence}` | Investigate local rumors from an NPC |
| `GET /api/needs`; `POST /api/needs`, `/needs/:id/discover` | Need creation/investigation; discovery requires being at its location |
| `GET/POST /api/ventures`; `GET /api/ventures/:id` | Venture designs and operations |
| `POST /api/ventures/:id/prototype`, `/launch`, `/advertise`, `/fit`, `/needs` | Structured venture operations |
| `GET /api/ventures/:id/metrics` | MRR, churn, CAC, LTV, revenue, costs, support |
| `GET /api/learning`, `/learning/report` | Learning records and weekly aggregation |
| `POST /api/learning/practice`, `/hole`, `/hole-practice`, `/review` | Structured learning updates |
| `POST /api/learning/review/:id/answer` | Optional review |
| `GET/POST /api/vocabulary` | SQLite-backed `{term,context?,note?}` notes |
| `DELETE /api/vocabulary/:id` | Remove a note |
| `POST /api/pitches` `{tiger_id,plan}` | Open a Tiger session and request its opening question |
| `GET /api/pitches/:id`; `POST /api/pitches/:id/exchange` `{input}` | Interview state/answer; `/api/turns` also continues an open interview |
| `POST /api/pitches/:id/timeout` | Mina timeout; at most two |
| `GET/PUT /api/settings` | `action_suggestions`, `auto_review`, `reflection_enabled`, `english_correction`, `english_difficulty` |
| `GET /api/save`; `POST /api/load` | SQLite bytes, 32 MiB limit, validation/backup/rebinding of modules |

GM action argument contracts are in `src/actions.js`; Deal schedule schema is in `src/contracts.js`. For example:

```json
{"title":"Board delivery","obligations":{"player":"Deliver one board","tina":"Receive it"},"obligation_schedule":[{"kind":"deliver","obligor_id":"player","obligee_id":"tina","item_id":"magic_board","quantity":1,"due_day":5,"description":"Deliver one board by day five"}],"default":{"penalty_amount":50},"liability_cap":100}
```

SSE is emitted **after validation and commit**, not token streaming from the provider. `automatic` carries Mina reflection/correction or a Tiger opening response. State includes the current client's `ventures`, `ledger`, `memories`, `relations`, `needs`, `learning_log`, `turns`, `pitch_sessions`, `timeouts_used`, vocabulary and financial aliases (`income_statement`, `balance_sheet`, `cash_flow`, `next_due`). Settings attached by the current client are translated: `suggestions`, `auto_reflection`, `auto_correction`, `english_level` (A1/A2→beginner, B1/B2→intermediate, C1/C2→advanced).

## Verification and acceptance coverage

```sh
PATH=/home/kimi/.local/node/bin:$PATH DEALSOUL_DISABLE_LLM=1 npm test
PATH=/home/kimi/.local/node/bin:$PATH npm run smoke:http
```

Latest verification: **47 tests passed, 0 failed, 0 skipped** (4.54 seconds). The selected runtime is Node **v24.22.1**. Tests use temporary databases, deterministic fake providers and real Node `IncomingMessage`/`ServerResponse` HTTP serialization dispatched in process. They do not contact live providers. Provider-adapter tests substitute `fetch` and check model assignment, canon loading, JSON payloads and abort timeouts. `--test-isolation=none` makes the individual tests visible in this sandbox.

`test/integration.test.js` covers all **16** acceptance criteria through free-text `/api/turns` and the HTTP handler:

| AC | Scenario |
|---|---|
| 1 | Persistent persona, promise and memory after three days |
| 2 | Overspending and a partly valid action batch roll back; ledger cash agrees |
| 3 | Albion Japanese rejection and valid English response |
| 4 | Free-text design/prototype/opening, paid work and debt repayment without Tigers |
| 5 | Thirty small-talk turns, six free exchanges and business-action rejection |
| 6 | Two speaker-biased generated eateries, persistent owners/prices and reuse |
| 7 | Monthly software proposal requires a voiced stakeholder objection |
| 8 | Enthusiasm alone cannot justify concession; cited trial data can |
| 9 | Unmatched product sells zero with an explicit demand reason |
| 10 | No-deadline sealed delivery remains open without breach |
| 11 | Sealing confirmation, immutable terms, automatic penalty/breach |
| 12 | Unspecified exception/permissions/failure handling produces an incident |
| 13 | Public insult persists into later pricing and NPC dialogue context |
| 14 | Automatic Mina grading records repeated weakness and report/context |
| 15 | Three idle days create events; graph rumors advance and discovery reveals them |
| 16 | Unknown-person Mina response, hidden-state isolation and independent GM progress |

Additional tests cover Tiger orchestration/citations/caps/cash contradictions/retry/timeout/investment sealing; basic action dispatch; correction/review/hole/vocabulary persistence; wages/spoilage/magic shortages; knowledge scopes; settings/dashboard/reset; competitor economics; recurring deadlines/penalty arrears; checks; populated SQLite HTTP save/load; SSE; initial collateral default; measurable versus unresolved service clauses; seventh-day reporting; provider routing/timeouts. Original `core.test.js` and `full.test.js` remain, with their temporary databases moved to `/tmp`.

**Network smoke result:** attempted both loopback TCP and Unix listeners; this managed sandbox denies both with `listen EPERM`. `scripts/http-smoke.js` was executed and fails at that listener restriction, so a successful actual socket HTTP smoke is **not claimed**. It is ready to verify health, state, offline GM/Mina, vocabulary, SQLite save/load and dashboard, closes the server in `finally`, and never reads `.env`. In-process HTTP serialization/dispatch tests pass independently of listener access.

## Remaining limits and client follow-up

- Deterministic fakes prove routing, validation, persistence and failure isolation, not live Qwen/Kimi behavior. No live provider acceptance run was made. NPC objection quality, topic classification, whether a quotation genuinely supports a concession, knowledge beyond explicit references, Mina's contextual numerical truth and natural-language contradictions are semantic limits. Prompts and structured reference checks reduce these failures but cannot guarantee their absence.
- Arbitrary prose is not an executable legal language. Payment/delivery schedules, numeric penalties/caps, recorded amendments and the supported database performance conditions execute. Unstructured obligations and unsupported quality/SLA, exclusivity, ambiguity, governance, profit-sharing and liability prose are displayed/preserved; they are not universally interpreted or guaranteed enforced. Unmeasurable service clauses explicitly remain unresolved. Recorded consent cannot establish a human-like NPC's actual understanding of every clause.
- The economy has simplified subscription cohorts/renewal/churn, support, competitor costs and liquidation; wages/rent arrears are recorded but not a full collections simulator. Labor debt is recorded and can be repaid from work receipts; there is no separate mandatory labor scheduler. Long-term macro balance, every advanced milestone, detailed out-of-city generation and advanced organization/competition behavior are not fully modeled or playtested.
- Context handling trims oversized recent history and rejects calls above a conservative 180,000 UTF-8 byte bound; it is not a full tokenizer-based, priority-perfect 180k-token context manager. Large-save/long-session soak testing remains outstanding.
- The current client must consume the SSE `automatic` event to display immediate Mina reviews/Tiger openings, and use `POST/GET /api/vocabulary` instead of browser-only word storage. Update stale “API unavailable/settings unsupported” labels. The server now returns the dashboard/history/learning data and accepts the client's settings aliases without a client source change. Exact CEFR levels currently map to three server difficulty bands.
- Structured administration APIs remain local, unauthenticated tooling; they can create needs or alter relationships directly. Browser gameplay should use free-text turns and explicit Deal confirmation. Authentication/public hosting is outside this integration.
