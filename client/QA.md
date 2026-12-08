# Supervised UX / merchant RPG polish — 2026-11-21

Scope: only `/home/kimi/hdd/work/dealsoul/client` changed. No live game endpoints, production DB, public server, credential files, schedules, deployment or screenshot publication were used. Contract tests instantiate a disposable SQLite DB under `/tmp` and dispatch routes without sockets.

Changed files:

- `src/App.tsx`: revision-aware send completion; visible pending player card/stage timer; editable pending input; explicit success receipt; failure/expiry/stop preservation; read-only recovery/copy; separate GM/Mina drafts; safe suggestion filling; retained-text repeat confirmation; IME/operation guards; scroll-follow/jump; local preferences; real-state HUD and journal.
- `src/composer.ts` (new): game-scoped session draft I/O, interrupted-request marker, storage-error handling, exact-revision completion, preference persistence and scroll proximity helper.
- `src/model.ts`: conservative milestone predicates and supplied skill/time-slot extraction. `src/api.ts` and `src/types.ts` were read and remain unchanged; cookie/CSRF/base URL handling is preserved.
- `src/style.css`: layered merchant RPG surfaces, parchment dialogue, speaker sigils, brass HUD/time pips, emerald/oxblood/violet accents, reward notice, mobile journal/control reservation, reduced-effects rules and OS reduced-motion overrides.
- `test/client.test.mjs`: added draft revision/retention, game/recipient storage isolation and exceptions, honest milestone/rank and scroll tests.
- `test/ux-dom.cjs` (new), included in `qa:dom`: real production-bundle DOM checks for pending text/card stability; new edits and identical retyping; confirmed success; recipient changes during pending; explicit Mina/double-submit/IME guards; tab continuity; reload restore, including interrupted turns and startup staging; optional retention/repeat confirmation and preference reload; read-only recovery/copy; HTTP/network/malformed/missing-state/state-then-malformed/abort/reconciliation-network/401 preservation; failed/successful new-game/import and logout draft boundaries; scroll/jump; suggestion confirmation; storage quota failures; locked absent goals/ranks and reduced-effects CSS.
- `test/server-contract.mjs`: test transport now supplies `Host: localhost` and `Origin: https://localhost`, matching its synthetic secure request. No auth implementation was weakened.
- `ui-design.md` (new): the requested file was absent; added the implemented design, evidence rules and UX behavior.
- `package.json`: `qa:dom` runs both existing gameplay/auth DOM checks and the new UX suite. Build regenerates `dist` and TypeScript build metadata.

Validation uses Node 24.22.1 at `/home/kimi/.local/node/bin`. The initially discovered Node 22.14 runtime lacks the SQLite `backup` export required by the existing contract harness; Node 24 resolves that runtime issue. JSDOM is supplied by the existing `/tmp/interview-browser/node_modules/jsdom` install; no dependencies were downloaded.

Commands/results:

- `PATH=/home/kimi/.local/node/bin:$PATH npm run build`: TypeScript and production Vite build pass; HTML/assets use `/dealsoul/`.
- `PATH=/home/kimi/.local/node/bin:$PATH npm test`: 20/20 pass.
- `PATH=/home/kimi/.local/node/bin:$PATH npm run test:contract`: 8/8 pass, temporary DB only.
- `PATH=/home/kimi/.local/node/bin:$PATH DEALSOUL_JSDOM_MODULE=/tmp/interview-browser/node_modules/jsdom npm run qa:dom`: both gameplay/auth and UX suites pass against the built production bundle. API requests are intercepted, including mutations.

Remaining unverified: real 360px layout/overflow, touch targets in rendered layout, iOS/Android software keyboard and visualViewport behavior, real Japanese IME event ordering, focus and screen-reader announcements, device vibration, and perceived animation/contrast. DOM checks verify behavior and CSS presence, not device rendering or accessibility acceptance. No real-device or live-provider verification is claimed. Employment/repayment goals intentionally remain locked when the server lacks an explicit matching structured record; no outcome is inferred from prose.

---

# Frontend expanded API QA — 2026-11-21 JST

## Supervised subpath deployment fix — 2026-11-21 JST

Changes are confined to the client. Vite production builds use `/dealsoul/`; development serves at `/` with the existing `/api` proxy. All API requests derive their same-origin prefix from `import.meta.env.BASE_URL` through the tested `apiBase` helper. This covers login/session/logout, JSON reads and mutations, fetch/SSE turns, SQLite download and binary import. No production hostname or secret was added. Server and publishing configuration were not changed, and nothing was deployed.

- `npm test`: **16 passed**, including base normalization, nested/relative/absolute asset bases, production/development Vite configuration and existing API/auth/SSE regressions.
- `npm run test:contract`: **8 passed**, using the existing in-process route/auth adapter and temporary SQLite files.
- `npm run build`: **passed**, including TypeScript checking. Built HTML references existing `/dealsoul/assets/` JS and CSS files.
- `DEALSOUL_JSDOM_MODULE=/tmp/interview-browser/node_modules/jsdom npm run qa:dom`: **passed** against the production bundle. Every intercepted API request must start with `/dealsoul/api/` before the adapter emulates proxy prefix stripping. Includes successful/rejected login, logout, expiry, streamed turns, save download and confirmed binary import, plus all existing gameplay checks. Cookie/CSRF/no-store assertions remain active.
- A separate Vite `--base /` build in a temporary directory passed the same DOM suite with `/api/` assertions and root `/assets/` references. The temporary build was removed; `dist` retains the `/dealsoul/` production build. The suite supports `DEALSOUL_TEST_BASE` and `DEALSOUL_TEST_DIST` for this check.

These checks use the built application with mocked browser transport and the existing in-process server contract tests. Real HTTPS proxy/browser behavior was not exercised.

Scope: client only. Read the complete Dealsoul.md specification and expanded server README, routes, services and relevant domain code. Preserved the existing streaming/error handling, mobile layout, import validation, tab continuity, hidden-person filtering and safe Deal confirmation. No server files, secrets, schedules, publishing or permanent listeners changed. Tests use isolated SQLite files under `/tmp`; production game data was not touched.

## Verification

Runtime: `/home/kimi/.local/node/bin/node` (Node 24.22.1). Commands use `PATH=/home/kimi/.local/node/bin:$PATH`.

- `npm test`: **11 passed**. Includes existing money/Deal/breach/deadline/SSE/import regressions plus expanded dashboard normalization, automatic history, correction aliases, vocabulary deduplication, server-derived metrics, null LTV, endpoint absence and dashboard failure behavior.
- `npm run test:contract`: **6 passed**. Calls the actual expanded server `routeApi`, `Game`, `Services` and SQLite through an in-process fetch adapter. Verifies persisted turns, financial statements/ledger, met flags/memories, vocabulary save/delete, settings, review wrong/correct answers, correction log, calculated SaaS metrics, explicit Deal consent/immutability/breach, Tiger opening/two-timeout enforcement and SQLite export/import of vocabulary/settings/history/timeouts. Provider output is a deterministic test fake. No socket listener or live provider is used.
- `npm run build`: **passed**, native TypeScript checking and Vite production bundle.
- `DEALSOUL_JSDOM_MODULE=/tmp/interview-browser/node_modules/jsdom npm run qa:dom`: **passed**, using the actual built bundle. Covers restored conversations, hidden automatic prompts, SSE Mina routing/automatic reviews, English-only word taps, failed/successful vocabulary saves, legacy migration/delete, statements/SaaS/ledger display, discovered people/map/needs, memories, corrections/reports, wrong/correct review answers, failed/successful settings writes and difficulty changes, complete Deal confirmation/stamp/acknowledgement reset, numeric pitch plan/opening/two timeouts, tab history continuity.
- Real browser/mobile rendering remains **unverified**. No Chromium/Firefox executable is installed in the available browser locations. JSDOM does not validate layout, touch, software keyboards or screen readers. Existing mobile CSS constraints and 44px targets are retained; review inputs and record wrapping are constrained for narrow screens.

## Integration details

- Dashboard data now replaces the stale unavailable notices. Calculated SaaS metrics use the dedicated server endpoint; three statements and double entries use returned data, with no browser recomputation. Null/absent metrics stay unknown.
- Stored turns restore on startup and refresh. Automatic responses appear during SSE; post-turn reconciliation also picks up persisted grading and interview judgment records that the server does not include in its SSE envelope. Grading prompts explicitly marked `automatic` are not rendered as player messages.
- Vocabulary is stored in SQLite through its real API. Browser notes are retained and offered for explicit per-note migration, without silently assigning them to a different game. New game/import refresh the server vocabulary/settings/history and discard stale client review answers.
- Server settings are read from the dashboard and written through PUT; the client does not resend stale browser settings with every turn. Reflection, correction and English difficulty use the actual server keys and bands. Unavailable settings remain disabled.
- Needs come only from the discovered collection. People/places require known/discovered flags, observed dialogue, current location or Deal-party evidence. The relation graph filters unknown endpoints. NPC goals/personality objects are not dumped as generic profile fields.
- Known Tiger profiles offer explicit numeric pitch submission. Ordinary conversation continues the interview. Persisted timeout usage controls the two-timeout button; the server enforces the cap. No browser scoring or investment creation occurs.
- Deal confirmation still shows every term, including extra keys; absent contract terms remain `定めなし`. The checkbox and literal `Deal` are required and reset between dialogs. Confirmed signing shows the stamp and Mina reflection; dashboard Deal execution status/obligation records are displayed.
- Older servers without the dashboard fall back to state with a compatibility notice. Optional report/metrics absence leaves data unavailable. A failed dashboard does not silently fall back to stale information. Mutation failures are never automatically retried.

## Precise remaining gaps

1. **History/pagination:** current server collections are bounded: 40 turns, 500 ledger entries and 100 underlying learning-log entries. There is no older-history pagination or full closed-interview listing API. Recent judgments remain available through stored conversation turns; this client does not claim to restore all historical conversations/interviews.
2. **Action suggestions:** `action_suggestions` is persisted, and the client displays suggestions only when the server returns an array. The current GM schema/state does not produce such an array. Enabling the setting therefore cannot manufacture action candidates. `auto_review` is also stored by the server but has no current execution reader; it is not exposed as a working automatic-review switch. Optional persisted review questions can be answered manually.
3. **Discovery fidelity:** the dashboard marks places discovered when current or non-fixed and marks NPCs met based on memories. These are coarse server signals, not a complete discovery chronology. The client additionally uses observed dialogue/Deal parties and filters unknown relations; it cannot reconstruct earlier encounters outside the returned history. No coordinates, adjacency, travel price/time or daily market comparison series are supplied, so the map remains a schematic and travel is asked about in conversation.
4. **Interview limit/configuration:** the enforced cap is two in the current server source; no configurable allowance field is returned. Closed interview list/pagination is absent. No invented score or remaining allowance is shown when usage is missing.
5. **LLM behavior:** live Qwen/Kimi behavior was not tested. Disabling reflection/correction controls server prompts while grading still runs; this is not a promise that no Mina text or skill update will occur. The client uses only returned correction/report records; natural-language correctness and actual provider adherence remain server/provider concerns. Failed automatic Mina calls are not consistently marked automatic in persisted fallback records, so those server records cannot always be distinguished from ordinary consultation inputs.
6. **Contract semantics/economy:** structured obligation execution statuses are displayed. Arbitrary prose/SLA/quality/exclusivity clauses may remain unresolved or unstructured as documented by the server. Long-term economic balance and full chapter-18 live-provider acceptance remain unverified.
7. **Verification limits:** actual socket HTTP, real browser/mobile rendering and live-provider runs were not performed. The route contract and DOM tests above do not claim those forms of verification. The existing offline dependency bundle remains Linux ARM64/glibc only.


## Supervised launch auth integration — 2026-11-21 JST

Read the current server `src/auth.js` and hosting/session README before implementation and again during final verification. Changes are confined to client source, client tests, client documentation and rebuilt `dist`. No actual access token, live provider, server change, publication or production game data was used.

- `npm test`: **14 passed**, including same-origin/no-store on every request family, actual CSRF header for all mutations (JSON, SSE, DELETE and binary load), save download, login exchange, 401 on fallback state and optional enrichment, 403 error distinction and compatibility with no-auth servers.
- `npm run test:contract`: **8 passed**. The in-process adapter now invokes actual server `createAuth` before actual expanded routes. Generated test credentials establish an HTTPS-mode HttpOnly/Secure/SameSite cookie. Existing dashboard, vocabulary/settings/reviews, financials/metrics, explicit Deal consent/breach, pitch and SQLite import/export regressions pass with authenticated requests. Logout revokes access; expired-session logout is safe to repeat.
- `npm run build`: **passed**, TypeScript and Vite.
- `DEALSOUL_JSDOM_MODULE=/tmp/interview-browser/node_modules/jsdom npm run qa:dom`: **passed**. Uses built bundle; verifies unauthenticated startup, rejected/successful login, immediate password clearing, absence of token storage, expiry during mutation, hiding game content/dialogs, failed logout preserving the view, successful logout, re-login and 401 during optional enrichment. All previous DOM gameplay checks also pass.

The existing mobile UI is retained. The login card fits narrow viewports and uses the existing accessible labels, status/error announcements, focus styling and 44px controls. Actual browser layout, mobile keyboards, real socket HTTP, HTTPS proxy cookie transport and live-provider play remain unverified. In-process cookie tests emulate browser cookie attachment; they do not prove a browser's cookie policy or deployment configuration. Server-owned initial login continues to work; expiry within an already-loaded SPA uses the new client form. Authentication remains single-owner access to the shared server game.

## 2026-11-21 final: world provider / PWA / mobile / bandwidth

作業先は既存の `/home/kimi/hdd/work/dealsoul`。本番SQLiteのopen/reset/new-game、実ゲーム開始、秘密情報の表示、`.env`の変更は行っていない。DB操作は各テストの破棄可能なfixtureのみ。新規依存のダウンロード・Caddy変更/reload・サービス再起動・外部ホスティングへの公開は行っていない。

### Reproducible payload fixture

`server/test/reconcile.test.js` が初期固定世界に40件の合成日英会話を保存し、従来の公開dashboard + reportと新reconcileを同じDBから計測する。実ユーザーの履歴を参照しない。UTF-8 JSON本文bytesで、HTTP/SSE framing・共通のnarration/dialogueイベント・session確認は含めない。事業なしfixtureなのでmetricsリクエストは0。事業がN件なら旧方式はさらにN回の取得があったが、新方式は各metricsを同じsnapshotに同梱する（実事業の正確性はcontractテストで確認）。

| 項目 | 変更前 | 変更後 |
| --- | ---: | ---: |
| 初回ゲームデータ取得 | dashboard + report: 2回 | compact dashboard: 1回 |
| 初回JSON本文 | 92,357 bytes | 53,366 bytes |
| 確定SSE後の追加取得 | dashboard + report: 2回 | 0回 |
| ターン後状態同期JSON本文合計 | state + dashboard + report: 171,427 bytes | reconcile state: 53,366 bytes |
| JS production bundle | 280,103 bytes | 282,215 bytes |
| CSS production bundle | 35,545 bytes | 32,793 bytes |

初回本文は約42.2%、ターン後同期本文は約68.9%減。JSは+2,112 bytes、CSSは−2,752 bytesで、両者合計は640 bytes減。Viteの最終表示はJS 282.21 kB (gzip 88.77 kB)、CSS 32.79 kB (gzip 8.81 kB)。Viteのgzip値は見積もりであり、配信でgzipが有効であるとの主張ではない。fixtureのローカル`gzipSync`によるsnapshotは最終計測5,948 bytes（UUID/時刻により変動）。Caddy gzipを設定したりreloadしたりしていない。

新しい同期は40件の保存履歴、automatic Mina、settings、draft Deal、財務、reviews、実績、事業metricsを保持する。response_jsonと解析済response等の二重表現、不要なpeople/mapのコピーを除く。SSE最終snapshotはturnと同じqueue内で作り、別turnの状態が混ざらない。完全応答に限り後続refreshを省略する。旧serverの不完全応答、401、途中切断、失敗時の下書き/再試行確認は旧UXテストでも維持する。session確認は引き続き別途1回あり、上のゲームデータ件数には含めない。

### Added coverage

- `server/test/world-provider.test.js`: 専用world endpoint/model/reasoning、WORLD環境設定とMINA key既定参照（値非表示）、実際のworld_request→callWorld、保存recap/summaries/facts/memories/current shop/owner、npc_notes/非公開immutableの除外、有限選択、180k未満、Kimi失敗時にQwen retry/fallback/代替turn保存がないこと。
- `server/test/pwa-http.test.js`: HTTPSを模したin-process proxy下でrootと`/dealsoul/`のmanifest MIME、SW JavaScript MIME、Service-Worker-Allowed、公開インストール資材、login/APIのno-storeと認証を検証する。実公開URLへのアクセスではない。
- `client/test/pwa.test.mjs`: manifestのrelative scope/start_url/standalone/theme/icon PNG寸法/maskable、SW install/activate/offline、scopeごとの旧cache削除、API GET/POST/SSE/session/save/load/login/logoutの非介入・非cache、認証/アプリHTMLを保存しないこと、static-only fallback、message handlerなし。
- `server/test/reconcile.test.js` と client unit: payload比較、履歴/財務/実績/学習の保持、初回1fetch。
- `client/test/mobile-reconcile-dom.cjs`: 360px・高さ640/420のDOM、visualViewportを280pxへ縮めoffsetTopを変更するkeyboard相当イベント、話者aria、設定を開く前のinstall prompt保持、確定SSE後0fetch、保存履歴/残高更新、offlineの送信禁止と下書き保持、学習タブの実績。
- 既存DOMのlogin/logout/CSRF/no-store、draft、IME、二重送信、全failure、人物カードfocus復帰・notes、Deal確認、pitch、save/loadのfixture検証も再実行。

先行検証で、既存coreの「LLM-disabled」テストが設定を無効化しておらず、通信を試み`fetch failed`で終わっていることを検出した。実外部LLMの成功応答はない。`server/test/offline-setup.js`を追加し、正式な`npm test`はLLMを起動時に無効化、未モックfetchを明示遮断する。provider transportテストだけは自前のmockへ置き換える。追加テストで発見したSSEヘッダーのfixture取得不足と、子プロセスstdoutへの依存も修正した。

### Verification limits

JSDOMはpixel layout、実タッチ、実ソフトキーボード、VoiceOver等を検証しない。360px/短い高さでのCSSとDOMイベントは確認したが、実機iOS/Android・Safariのホーム画面追加・公開HTTPS URLでのインストール/更新・OS safe-area・実低速回線は未検証。SWはVMでCache APIを模擬して検証しており、実ブラウザのCache Storageを直接検査した結果ではない。実LLM接続品質・Kimi認証・生成品質も未検証。ゲーム応答のキャッシュによる高速化は行っていない。

### Final executed results (Node v24.22.1)

すべて最終コードに対して実行。Nodeは`/home/kimi/.local/node/bin`をPATHの先頭に指定した。DOMは既存の`DEALSOUL_JSDOM_MODULE=/tmp/interview-browser/node_modules/jsdom`を使用し、依存を新規取得していない。

| コマンド（repo root基準） | 最終結果 |
| --- | --- |
| `npm test --prefix server` | **85 tests / 85 pass / 0 fail / 0 skipped**、86,389.571 ms。offline-setupにより外部通信遮断 |
| `npm test --prefix client` | **23 tests / 23 pass / 0 fail / 0 skipped**、2,314.374 ms |
| `npm run test:contract --prefix client` | **8 tests / 8 pass / 0 fail / 0 skipped**、354.362 ms |
| `npm run qa:dom --prefix client` | **4 suites PASS**: gameplay/auth、UX、people/focus、mobile/reconcile/offline/install |
| `npm run build --prefix client` | **PASS**: TypeScript + Vite production build + content-hash SW生成。25 modules、Vite 2.35 s |

最終server実行ではSSEのwire header `Cache-Control: no-store`も確認。最終ビルドは`/dealsoul/`向けの`client/dist`に保存した。public HTTPSでの実配信確認や本番へのreloadは実行していない。`server/deploy/dealsoul.caddy`は既存のprefix-strip/reverse-proxy設定のまま変更なし。

### Android Chrome installation follow-up (2026-11-21)

ログイン画面にもmanifest、アイコン、インストール案内とpublic install.jsを追加。CSPでmanifest-src / worker-src / img-srcを同一originに許可し、未ログインでもscoped Service Workerを登録する。manifestのid / scope / start_urlは相対化し、productionのidentityは従来の `/dealsoul/` を維持。設定画面ではstandalone起動・インストール完了・キャンセルを表示し、使用済みpromptの再利用を防ぐ。

今回の検証: client production build PASS、client unit/PWA **24 tests PASS**、既存DOM **4 suites PASS**。更新後CSPを含むserver `test/pwa-http.test.js` **PASS**（rootと `/dealsoul/` の未認証配信、MIME、manifest参照、worker許可、public install.js、API認証を検証）。login install.jsはVMでpromptのキャンセル・失敗・完了・二重呼び出し防止・worker scopeを検証。

公開URLはこの環境でDNS解決できず、稼働サーバープロセスも存在しないため、本番反映・再起動とAndroid Chrome実機検証は未実施。ビルド済み成果物は `client/dist`。サーバー変更の適用には既存の配信手順で再起動が必要。

### Remembered login follow-up (2026-11-21)

ログイン時のCookie有効期限を12時間から30日（2,592,000秒）へ延長。認証用sessionはゲームDBと別の `<DEALSOUL_DB>.sessions.sqlite` に保存し、再起動・新規ゲーム・セーブ読込後も維持する。DBにはaccess tokenや生Cookieを保存せず、access tokenとmountを鍵にしたdigestと期限を保存。ログアウトは永続的に失効し、token変更時は以前のCookieを受け付けない。従来のメモリ内sessionは移行できないため、更新後に一度ログインが必要。

検証: client server contract **8 PASS**（実認証・SQLite export/import・ログアウトを含む）、session store単独テスト **PASS**（再作成・期限境界・変更token/mount・rotation・logout・期限切れ掃除・生Cookie/token非保存）。認証HTTPテストではMax-Age=2592000、29日後の有効性、31日後の失効、server再作成・game reset後の保持とlogout後の失効を確認。本番サーバーへの反映・再起動はこの環境では未実施。
