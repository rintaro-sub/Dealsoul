// DOM QA for the redesigned UI: run against the production build in JSDOM.
// Covers the onboarding path, one-tap suggested actions, the objective guide,
// the two-step Deal seal, vocabulary taps and failed-turn retry.
const { JSDOM } = require(process.env.DEALSOUL_JSDOM_MODULE || 'jsdom');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const dist = process.env.DEALSOUL_TEST_DIST || path.resolve(__dirname, '../dist');
const code = fs.readFileSync(dist + '/assets/' + fs.readdirSync(dist + '/assets').find(n => n.endsWith('.js')), 'utf8');
const tick = (ms = 30) => new Promise(r => setTimeout(r, ms));

const objectives = { goal: { title: 'ヴォルクへの返済', amount: 11500, due_day: 90, cash: 340, days_left: 88, status: 'active', progress: 0.03 },
  current: { chapter_id: 'first_coin', chapter_title: '第一章 最初の稼ぎ', id: 'trade', label: '何かを売買する', hint: '市場で値段を聞いて回る' },
  chapters: [{ id: 'arrival', title: '序章 港に立つ', summary: '', done: true, steps: [{ id: 'look', label: '港を見て回る', hint: 'h', done: true }] },
    { id: 'first_coin', title: '第一章 最初の稼ぎ', summary: '', done: false, steps: [{ id: 'trade', label: '何かを売買する', hint: '市場で値段を聞いて回る', done: false }] }], cleared: 1, total: 2 };

function baseState(over = {}) {
  return { id: 1, created_at: 't', revision: 'r1', day: 2, slot: 0, slot_name: '朝', cash: 340, location_id: 'harbor_lamp', player_name: 'QA', mode: 'free', objectives,
    entities: [{ id: 'harbor_lamp', kind: 'place', name: '波止場の灯' }, { id: 'mina', kind: 'npc', name: 'ミナ', public_profile: {} },
      { id: 'tina', kind: 'npc', name: 'ティナ', public_profile: { species: '人間' } }, { id: 'mary_stone', kind: 'npc', name: 'Captain Mary Stone', language: 'en', public_profile: {} }],
    turns: [{ id: 1, route: 'gm', input: '宿に入る', can_rollback: true, response: { narration: '宿に入った。', dialogue: [{ speaker_id: 'tina', lang: 'ja', text: 'いらっしゃい！' }, { speaker_id: 'mary_stone', lang: 'en', text: 'Cargo is late.' }],
      choices: [{ label: 'ティナに魚の値段を聞く', input: 'ティナに今朝の魚の仕入れ値を聞く' }, { label: '港へ戻る', input: '港区へ移動する' }] } }],
    deals: [{ id: 'd1', status: 'proposed', drafter_id: 'player', counterparty_id: 'tina', terms: { title: '試験販売', parties: ['player', 'tina'], obligations: { player: '魚を届ける' } } }],
    skills: [], settings: {}, ...over };
}

async function harness({ state, width = 1280 }) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'https://qa.invalid/dealsoul/', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  Object.defineProperty(w, 'innerWidth', { value: width, writable: true });
  w.matchMedia = q => ({ matches: q.includes('pointer: fine') && width > 800, addEventListener() {}, removeEventListener() {} });
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  Object.assign(w, { TextDecoder, TextEncoder, AbortController, Response, Headers, ReadableStream });
  w.confirm = () => true;
  const calls = [];
  let current = state;
  w.fetch = async (url, o = {}) => {
    assert(url.startsWith('/dealsoul/api/'), url);
    const body = o.body && typeof o.body === 'string' ? JSON.parse(o.body) : undefined;
    calls.push({ url, method: o.method || 'GET', body, csrf: new Headers(o.headers).get('X-Dealsoul-CSRF') });
    if (url.endsWith('/dashboard?compact=1')) return Response.json({ state: current, settings: {}, reconciled: true });
    if (url.endsWith('/session')) return Response.json({ authenticated: false });
    if (url.endsWith('/new-game')) { current = baseState({ player_name: body.player_name, turns: [] }); return Response.json({ state: current }); }
    if (url.includes('/turns?')) {
      const next = { ...current, revision: 'r2', turns: [...current.turns, { id: 2, route: 'gm', input: body.input, can_rollback: true, response: { narration: '値段を聞いた。', dialogue: [], choices: [{ label: '買う', input: '魚を買う' }] } }] };
      current = next;
      const enc = new TextEncoder();
      return new Response(new ReadableStream({ start(c) {
        for (const [e, d] of [['queued', {}], ['turn', { route: 'gm' }], ['narration', { delta: '値段を' }], ['committed', { narration: '値段を聞いた。', route: 'gm' }], ['dialogue', { dialogue: [] }], ['state', { state: next, reconciled: true }]])
          c.enqueue(enc.encode(`event: ${e}\ndata: ${JSON.stringify(d)}\n\n`));
        c.close();
      } }), { headers: { 'content-type': 'text/event-stream' } });
    }
    if (url.endsWith('/deals/d1/seal')) { current = { ...current, deals: [{ ...current.deals[0], status: 'sealed' }] }; return Response.json({ deal: { id: 'd1', state: 'sealed' }, state: current }); }
    return new Response('', { status: 404 });
  };
  w.eval(code); await tick(); await tick();
  const $ = s => w.document.querySelector(s), $$ = s => [...w.document.querySelectorAll(s)];
  const button = t => { const b = $$('button').find(b => b.textContent.includes(t)); assert(b, `button ${t}`); return b; };
  const type = (el, v) => { const proto = el.tagName === 'TEXTAREA' ? w.HTMLTextAreaElement : w.HTMLInputElement; Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, v); el.dispatchEvent(new w.Event('input', { bubbles: true })); };
  return { w, $, $$, button, type, calls };
}

(async () => {
  // 1. A fresh, unnamed save opens the title screen; naming the merchant starts a new game.
  {
    const h = await harness({ state: baseState({ player_name: '名無し', turns: [] }) });
    assert(h.$('.title-card'), 'title screen for an unnamed fresh save');
    h.type(h.$('.title-card input'), 'レン'); await tick();
    h.$('.title-card form, form.title-card').dispatchEvent(new h.w.Event('submit', { bubbles: true, cancelable: true })); await tick(60);
    const post = h.calls.find(c => c.url.endsWith('/new-game'));
    assert.equal(post.body.player_name, 'レン'); assert.equal(post.csrf, '1');
    assert(h.$('.prologue'), 'prologue follows a new game');
    h.button('スキップ').click(); await tick();
    assert(h.$('.start-grid'), 'fresh game shows illustrated starting actions');
    assert.equal(h.$$('.start-card').length, 4);
  }
  // 2. Story: scene, objective, suggested actions are one tap; EN words save vocabulary.
  for (const width of [1280, 390]) {
    const h = await harness({ state: baseState(), width });
    assert.equal(h.$('.scene h1').textContent, '波止場の灯');
    assert(h.$('.objective-strip').textContent.includes('何かを売買する'));
    const choices = h.$$('.choice');
    assert.equal(choices.length, 2); assert(choices[0].textContent.includes('ティナに魚の値段を聞く'));
    assert(h.$$('.scene-cast button').length === 2, 'speakers of the last turn appear in the scene');
    h.$('.word').click(); await tick();
    assert(h.$('dialog').open && h.$('dialog').textContent.includes('単語帳に保存'), 'EN word opens the vocabulary sheet');
    assert(!h.$('.person-card'));
    h.$('.modal-close').click(); await tick();
    // ✎ moves a suggestion into the composer instead of sending.
    h.$('.choice-edit').click(); await tick();
    assert.equal(h.$('.composer textarea').value, 'ティナに今朝の魚の仕入れ値を聞く');
    assert(!h.calls.some(c => c.url.includes('/turns?')));
    choices[0].click(); await tick(80);
    const turn = h.calls.find(c => c.url.includes('/turns?'));
    assert.equal(turn.body.input, 'ティナに今朝の魚の仕入れ値を聞く'); assert.equal(turn.body.target, 'gm'); assert.equal(turn.csrf, '1');
    await tick(60);
    assert(h.$$('.choice').some(c => c.textContent.includes('買う')), 'new suggestions replace the old ones');
    assert(h.$('.log').textContent.includes('値段を聞いた。'));
  }
  // 3. Deal seal needs both the agreement checkbox and the typed word "Deal".
  {
    const h = await harness({ state: baseState() });
    h.$$('.rail button').find(b => b.textContent.includes('商い')).click(); await tick();
    h.$$('.segments button').find(b => b.textContent.includes('Deal')).click(); await tick();
    h.$('.deal .btn.seal').click(); await tick();
    const seal = () => h.$('.seal-modal .btn.seal');
    assert(h.$('.seal-modal').textContent.includes('定めなし'), 'unwritten clauses read 定めなし');
    assert(h.$('.seal-modal').textContent.includes('あなた：魚を届ける'), 'parties are shown by name');
    assert(seal().disabled);
    h.$('.seal-modal .check input').click(); await tick(); assert(seal().disabled, 'checkbox alone is not enough');
    h.type(h.$('.seal-modal .field input'), 'deal'); await tick(); assert(seal().disabled, 'case-sensitive Deal');
    h.type(h.$('.seal-modal .field input'), 'Deal'); await tick(); assert(!seal().disabled);
    seal().click(); await tick(80);
    assert.equal(h.calls.find(c => c.url.endsWith('/deals/d1/seal')).body.confirmation, 'Deal');
  }
  // 4. A failed GM turn offers a retry instead of fake narration.
  {
    const h = await harness({ state: baseState({ turns: [{ id: 5, route: 'gm', input: 'x', can_rollback: true, response: { narration: '失敗', warnings: ['gm_unavailable'], dialogue: [], choices: [] } }] }) });
    assert(h.button('もう一度試す'));
    assert(h.$$('.choice').some(c => c.textContent.includes('何かを売買する')), 'objective hint is offered when there are no suggestions');
  }
  console.log('ui-dom: ok');
})().catch(e => { console.error(e); process.exit(1); });
