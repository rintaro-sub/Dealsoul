# Dealsoul — implementation status (2026-11-21)

Location: Pi HDD `/home/kimi/hdd/work/dealsoul`. No VPS main-storage hosting.

## Live
- `https://mirai.xn--nbks.com/dealsoul/`
- Node24, `127.0.0.1:3000`, Caddy `/dealsoul/*` -> strip prefix -> Node.
- Owner-only access token auth, secure HttpOnly session cookie, CSRF, no public API.
- Token is in owner-only `/home/kimi/hdd/work/dealsoul/access-token.txt`; app `.env` is mode 600. Never publish either file.
- Server start: `cd /home/kimi/hdd/work/dealsoul/server && node --env-file=.env src/index.js`.
- Qwen live GM/English/world generation tested. Shop persistence fixed after live test.
- Mina requires `MINA_API_KEY` in `.env`; until then her isolated unavailable response leaves GM playable. Do not invent a key or extract credentials.

## Verified
- Backend 65 tests passed, deterministic and fake-provider coverage including all 16 acceptance scenarios, auth/CSRF.
- Client 16 unit + 8 actual server contract tests, DOM bundle tests and production build pass.
- Real HTTPS login, API health, static JS/CSS paths tested.
- Live Qwen Japanese conversation, English-only Edward, generated restaurant and owner persisted in SQLite.

## Honest limits
- No real mobile browser layout run; responsive CSS/DOM only.
- Arbitrary natural-language legal clauses are not universally executable; structured obligations execute and unresolved ones are marked unresolved.
- Semantic NPC knowledge/objection checks are heuristic, not a proof.
- Economic balance and long-term live-LLM play remain unplaytested.
- Pi process is currently nohup; no automatic scheduler/restart was added. Restart after Pi reboot is required.
- Login cookies last 30 days; session digests persist separately in `<DEALSOUL_DB>.sessions.sqlite` and survive restart. Existing sessions from the previous in-memory implementation require one new login after applying this update.

## 2026-12-09 UI/ゲーム設計の全面改修
- クライアントを全面的に作り直し（`client/src/App.tsx`, `useGame.ts`, `screens/*`, `style.css`）。詳細は `ui-design.md` 末尾の節。
- サーバー追加：GMの行動候補 `choices`、目標判定 `src/objectives.js`（dashboard/reconcileの `state.objectives`）。
- イラスト：`client/public/art/`（ComfyUI生成、`tools/gen_art.py`）。
- 検証（x86ローカル、Node 24）：server 101/101、client unit 27/27、`qa:dom`（新 `ui-dom.cjs`）成功、`vite build` 成功。ローカルQwenで新規ゲーム→会話→移動→ミナ相談→Deal成立→翌日まで実プレイ確認。Pi（arm64）での再ビルドと実機スマホは未確認。
- `client/scripts/build.mjs` はx86でTypeScript 7の `bin/tsc` を解決できなかったため、package.jsonの場所から解決するよう修正（arm64の分岐は不変）。`vite.config.ts` の開発プロキシ先は `DEALSOUL_API_TARGET` で変更可（既定は従来通り :3000）。
