# Dealsoul merchant RPG interface

This file was absent from the supplied client workspace at the start of this change. It records the implemented design and evidence rules.

## Visual language

Ink/navy surfaces, warm parchment dialogue cards, chased brass frames, emerald player cards, oxblood Deal seals and quiet violet Mina accents. All artwork uses CSS gradients, borders and local/system typography. No external font, image or audio requests are introduced. Harbor/chart lines, a compass-like opening emblem, speaker sigils and tactile buttons give the interface a merchant-adventure identity.

The seven existing navigation destinations remain available. Desktop has a scrollable journal rail. At 760px and below, adventure records and skill ranks live in the learning tab. Chat uses the composer recipient buttons for Mina; there is no floating Mina control or records overlay on the story. The composer uses the visual viewport height, 16px text input, explicit newline keyboard hints and at least 44px interactive targets. These CSS constraints require real-browser verification; DOM tests cannot measure layout.

## State and evidence

Desktop retains server day, time-slot pips, location, cash, next deadline and the first supplied numeric skill level. Mobile uses a single 44px row for day/slot, cash, location and refresh; deadlines remain in Deals and ranks in learning. The journal lists up to three actual skill levels. No cumulative XP, invented rank titles, percentage completion, reputation, quest results or random rewards are generated. A skill bar in the learning tab requires a supplied positive `max_level`; otherwise only the supplied level is shown.

Milestones are conservative structured-state predicates in `src/model.ts`:

- First Deal: a sealed, active or completed persisted Deal.
- Repayment: a completed Deal explicitly typed `loan` or `debt`.
- First employee: a sealed/active/completed Deal explicitly typed `employment` or `employee`.
- First venture: an actual persisted venture.
- Subscription: a venture explicitly using the subscription business model.
- English Deal: a sealed/active/completed Deal with language `en`.

Unknown types and missing records stay locked. Narrative text and money balances never prove an achievement. Servers with different structured employment/repayment schemas may keep those goals locked until an explicit adapter is added.

Confirmed state changes produce a brief noninteractive update notice; newly mounted messages enter softly; the existing confirmed Deal seal has a wax treatment. OS reduced-motion and the local reduced-effects preference suppress motion. Optional haptic feedback defaults off, uses a short vibration only after interaction, and requires device support. No audio or autoplay is used.

## Composer behavior

The normal composer remains visible and editable while a turn is pending. A stable player card, stage name and stage elapsed seconds explain the wait. The submitted edit revision and exact original draft are captured; only an unchanged draft can clear after a complete valid stream and successful reconciliation GET. `送信済み` accompanies clearing. New edits, including retyping identical text, survive. Explicit Mina actions never consume a normal draft.

Drafts use sessionStorage, separately for GM/Mina and a game scope based on available game id, creation timestamp and player name. Missing identifiers use a browser-session fallback; explicit new game/import/logout clears all draft scopes. Early input before the first snapshot is staged safely. Storage failures preserve the in-memory input and show a copy-before-reload warning. Successful retained input is marked so ordinary submission cannot silently repeat it; repeating requires a dedicated action and confirmation.

A sessionStorage pending marker survives reload during a request. HTTP/network errors, malformed or missing state, stop-display and authentication expiry retain drafts and require read-only state confirmation before sending again. No mutation is automatically retried. Stop-display aborts the client request/display and explicitly states that server processing is not cancelled. Login expiry hides private game state but preserves unsent text; successful logout removes session drafts.

Scrolling follows only readers already near the bottom. Readers above it keep their position across chunks and receive a `新しい応答` button. Suggestions and opening actions fill/focus input; replacing nonempty input requires confirmation. Settings for retaining text, haptics and reduced effects use localStorage; drafts never use it.

## 公開人物カード・実ストリーム（2026-11-21）

会話のNPC名＋イニシャル/種族の紋章をbuttonにし、人物録と共通のmodal dialogを開く。語り手・プレイヤーは対象外。ミナは人物録の本人プロファイルを使う。カードの主役は公開外見・服装・外からの初印象・プレイヤー自身のメモ。「会ったときに分かる範囲」を明記し、内面設定や正確な実年齢、秘密の関係や投資条件は出さない。元のperson詳細stateは持たない。メモは2000文字、失敗時に保持、保存中の再操作・閉じる操作は抑止。Escape/背景/閉じるボタンとfocus復帰に対応。英単語buttonとは別DOM。カードは600px以下で1列。

SSEはupstreamの実deltaから安全に抽出したnarration/speechのみを逐次表示し、「未確定 · 保存前」と示す。完了後の80文字スライスは使わない。world_request再生成時はresetし、検証・commit後に確定文章、最後にstateを受け取る。queue待ちを表示し、切断・エラー時は入力下書きを残して状態確認に進める。

GM/world/dailyの文体は平明で具体的な短い描写に寄せ、会話はキャラのvoiceを保った自然な口語にする。プロンプトの改善であり、全出力の文学的語彙を完全に除去する保証ではない。永続化とAPI仕様・検証上の制限はルートの `ui-design.md` の同日追記を参照。

## 2026-11-21 implementation update

Mobile now uses a one-row 44px HUD. Deadlines are in Deals; ranks and records are in learning. The seven navigation buttons and composer keep 44px targets; the chat viewport follows visualViewport height and offset. The accumulated 760px CSS overrides were replaced by one main mobile layout and a short-height specialization. `ChatSpeaker` keeps card access and focus while integrating a small name/avatar into NPC bubbles. Desktop retains its rail, HUD and controls.

`InstallApp` provides installation instructions and a prompt captured at App level. The PWA icon is a local D symbol. Network HTML and all game/auth/save data are excluded from Cache Storage; a separate static offline page explains that the game needs a connection. The SW version is generated from build contents and scoped cache cleanup preserves other mounts. `server/src/http.js` serves manifest/SW MIME and explicit scope under the existing stripping proxy.

The initial compact dashboard includes report and all venture metrics. A complete final SSE reconcile snapshot replaces history and state without refetching dashboard. Legacy incomplete responses retain the previous refresh/draft/error path. All public filtering, drafts, reviews, milestones, save/load, auth and CSRF remain subject to the existing server rules. See root `ui-design.md` for world provider/context limits and `QA.md` for reproducible byte measurements and validation limits.
