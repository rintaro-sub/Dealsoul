import { useEffect, useRef, useState } from 'react';
import type { Game, Target } from '../useGame';
import { latestChoices, presentNpcIds, vocabularyWords, type Choice } from '../model';
import type { Message, Row } from '../types';
import { art, sceneFor } from '../art';
import { Portrait, SLOT_NAMES, Coins } from '../ui';
import { nearBottom } from '../composer';

const TIPS = [
  'NPCは熱意やお世辞では動かない。数字・実物・試用・具体的な譲歩で態度が変わる。',
  '「Deal」は文中で言っても成立しない。条項を確認して誓印を押したときだけ成立する。',
  '書かれていない義務は生じない。納期・違約・責任の上限は自分で書き込もう。',
  'アルビオン人は英語しか話さない。英語の単語はタップすると単語帳に保存できる。',
  '雑談は同じ相手と6往復までは時間を使わない。情報集めは気軽に。',
  '魔石の値段は全ての原価に響く。相場の動きを見ておこう。',
  '曖昧な条項は起草した側に不利になる。自分で起草するときは特に注意。',
  '赤目のジグは無審査で貸してくれる。……条文をよく読むこと。',
];

export const QUICK: { id: string; icon: string; label: string; input?: string; target?: Target }[] = [
  { id: 'look', icon: '👀', label: '見回す', input: '周りをよく見渡して、誰がいて何があるか確かめる' },
  { id: 'move', icon: '🧭', label: '移動' },
  { id: 'market', icon: '⚖️', label: '相場を聞く', input: 'このあたりで売られている品の値段と、よく売れている物を聞いて回る' },
  { id: 'time', icon: '⏳', label: '時間' },
  { id: 'hint', icon: '✧', label: 'ミナに相談', input: 'ミナ、今の状況で次に何をすればいいか、具体的な行動を1つだけ教えて。', target: 'mina' },
];

export default function Story({ game, place, onPerson, onWord, onQuick, onGoals }: {
  game: Game; place?: Row; onPerson: (id: string) => void; onWord: (w: Row) => void; onQuick: (id: string) => void; onGoals: () => void;
}) {
  const { snapshot, messages, pendingTurn, busy, canSend } = game;
  const state = snapshot.state, entities = snapshot.entities || [], turns = snapshot.turns || [];
  const choices = latestChoices(turns);
  const here = presentNpcIds(turns).map(id => entities.find(e => e.id === id)).filter(Boolean) as Row[];
  const objective = state.objectives?.current;
  const log = useRef<HTMLDivElement>(null), follow = useRef(true);
  const [unread, setUnread] = useState(false);
  const fresh = !messages.length && !pendingTurn;

  useEffect(() => { const el = log.current; if (!el) return; if (follow.current) el.scrollTop = el.scrollHeight; else setUnread(true); }, [messages, pendingTurn?.stage]);
  useEffect(() => { follow.current = true; const el = log.current; if (el) el.scrollTop = el.scrollHeight; }, []);

  const act = (input: string, target: Target = 'gm') => { follow.current = true; void game.send(input, target); };

  return <div className="story">
    <SceneBanner place={place} state={state} here={here} onPerson={onPerson} />
    {objective && !fresh && <button className="objective-strip" onClick={onGoals} aria-label={`いまの目標：${objective.label}。道しるべを開く`}>
      <span className="obj-icon" aria-hidden="true">🎯</span>
      <span className="obj-text"><small>{objective.chapter_title}</small><strong>{objective.label}</strong></span>
      <span className="obj-more" aria-hidden="true">›</span>
    </button>}
    <div className="log" ref={log} role="log" aria-live="polite" onScroll={e => { follow.current = nearBottom(e.currentTarget); if (follow.current) setUnread(false); }}>
      {fresh ? <StartPanel game={game} act={act} /> : <>
        {messages.map(m => <Bubble key={m.id} m={m} game={game} entities={entities} onPerson={onPerson} onWord={onWord} />)}
        {pendingTurn && <Thinking stage={pendingTurn.stage} started={pendingTurn.stageStarted} route={pendingTurn.route} />}
      </>}
    </div>
    {unread && <button className="jump" onClick={() => { follow.current = true; setUnread(false); if (log.current) log.current.scrollTop = log.current.scrollHeight; }}>↓ 新しい展開</button>}
    {!fresh && <ActionDock game={game} choices={choices} objective={objective} act={act} onQuick={onQuick} disabled={!canSend} busy={busy} />}
  </div>;
}

function SceneBanner({ place, state, here, onPerson }: { place?: Row; state: Row; here: Row[]; onPerson: (id: string) => void }) {
  const slot = Number(state.slot ?? 0);
  return <header className={`scene slot-${slot}`} style={{ '--scene': `url(${sceneFor(place)})` } as React.CSSProperties}>
    <div className="scene-shade" />
    <div className="scene-info">
      <p className="scene-time">{state.day != null ? `${state.day}日目` : ''} · {SLOT_NAMES[slot]}</p>
      <h1>{place?.name || state.location || '—'}</h1>
      {place?.description && <p className="scene-desc">{place.description}</p>}
    </div>
    {here.length > 0 && <div className="scene-cast" aria-label="この場にいる人">
      {here.map(p => <button key={p.id} onClick={() => onPerson(p.id)} aria-label={`${p.name}の人物カード`}>
        <Portrait id={p.id} name={p.name} size={52} /><span>{p.name}</span>
      </button>)}
    </div>}
  </header>;
}

function StartPanel({ game, act }: { game: Game; act: (s: string, t?: Target) => void }) {
  const { canSend, snapshot } = game;
  const starts = [
    { img: 'scene_port', title: '港を見て回る', sub: '市場、倉庫、外国船。まずは街を知る', input: '屋根裏から出て、朝の港を歩いて市場や店の様子を見て回る' },
    { img: 'scene_harbor_lamp', title: '波止場の灯へ', sub: '情報通の看板娘ティナに会う', input: '港区の宿「波止場の灯」へ行って、看板娘のティナに港の噂を聞く' },
    { img: 'scene_old_town', title: 'ヴォルクを訪ねる', sub: '借金の相手。条件を確かめる', input: '旧市街へ行って、金貸しのヴォルクに返済の条件を確かめる' },
    { img: 'npc_mina', title: 'ミナと作戦会議', sub: '肩の上の精霊に状況を聞く', input: 'ミナ、今の僕の状況を整理して。何から始めるのがいいと思う？', target: 'mina' as Target },
  ];
  return <div className="start">
    <div className="start-hero" style={{ backgroundImage: `url(${art('story_p3')})` }}>
      <div>
        <p className="eyebrow">DAY 1 · 朝</p>
        <h2>{snapshot.state.player_name && snapshot.state.player_name !== '名無し' ? `${snapshot.state.player_name}、` : ''}目を覚ました。</h2>
        <p>手元には銅340枚と古い荷車。90日後、ヴォルクに<b>銅11,500</b>を返さなければならない。</p>
      </div>
    </div>
    <p className="start-lead">最初の一歩を選ぼう。<span>（下の入力欄に自由に書いてもOK）</span></p>
    <div className="start-grid">
      {starts.map(s => <button key={s.title} className="start-card" disabled={!canSend} onClick={() => act(s.input, s.target)}>
        <img src={art(s.img)} alt="" loading="lazy" /><span><strong>{s.title}</strong><small>{s.sub}</small></span>
      </button>)}
    </div>
    <Composer game={game} />
  </div>;
}

function Thinking({ stage, started, route }: { stage: string; started: number; route: string }) {
  const [now, setNow] = useState(Date.now()), [tip] = useState(() => Math.floor(Math.random() * TIPS.length));
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const sec = Math.max(0, Math.floor((now - started) / 1000));
  return <div className="thinking" role="status">
    <div className="quill" aria-hidden="true"><i /><i /><i /></div>
    <div><strong>{route === 'mina' ? 'ミナが考えています' : '物語が動いています'}<span className="stage"> · {stage} {sec}秒</span></strong>
      <p className="tip">💡 {TIPS[(tip + Math.floor(sec / 9)) % TIPS.length]}</p></div>
  </div>;
}

function Bubble({ m, game, entities, onPerson, onWord }: { m: Message; game: Game; entities: Row[]; onPerson: (id: string) => void; onWord: (w: Row) => void }) {
  const { editing, setEditing, busy, uncertain, connected, snapshot } = game;
  const person = entities.find(e => e.id === m.speaker);
  const bold = (t: string) => t.split(/\*\*(.+?)\*\*/g).map((x, i) => i % 2 ? <strong key={i}>{x}</strong> : x);
  const text = m.lang === 'en'
    ? vocabularyWords(m.text).map((s, i) => /^[A-Za-z]/.test(s) ? <button className="word" key={i} onClick={() => onWord({ term: s, context: m.text })}>{s}</button> : s)
    : bold(m.text);
  if (m.kind === 'narration') return <article className={`msg narration ${m.provisional ? 'provisional' : ''} ${m.failed ? 'failed' : ''}`}>
    <p>{text}</p>
    {m.failed && <div className="fail-tools">{m.canRollback
      ? <button className="btn small" disabled={busy || uncertain || !connected} onClick={() => game.replay(m.turnId!)}>↻ もう一度試す</button>
      : <small>古い記録のため再試行できません。</small>}</div>}
  </article>;
  if (m.kind === 'player') return <article className="msg player">
    <div className="bubble">{m.text}</div>
    {m.turnId != null && m.canRollback && !editing && <button className="edit-link" disabled={busy || uncertain || !connected} onClick={() => setEditing({ turnId: m.turnId!, text: m.text, revision: snapshot.state.revision })}>✎ 言い直す</button>}
    {editing && editing.turnId === m.turnId && <div className="editor">
      <textarea aria-label="発言を編集" maxLength={4000} value={editing.text} onChange={e => setEditing({ ...editing, text: e.target.value })} />
      <p>この発言の直前まで巻き戻して、書き直した内容でやり直します。</p>
      <div className="row"><button className="btn ghost small" onClick={() => setEditing(null)}>やめる</button>
        <button className="btn primary small" disabled={busy || !editing.text.trim() || editing.revision !== snapshot.state.revision} onClick={() => game.replay(m.turnId!, editing.text)}>巻き戻してやり直す</button></div>
    </div>}
  </article>;
  const mina = m.kind === 'mina';
  const id = mina ? 'mina' : m.speaker;
  const name = mina ? 'ミナ' : person?.name || m.speaker;
  return <article className={`msg npc ${mina ? 'mina' : ''} ${m.provisional ? 'provisional' : ''}`}>
    <button className="who" onClick={() => person || mina ? onPerson(id) : undefined} aria-label={`${name}の人物カード`}><Portrait id={id} name={name} size={44} /></button>
    <div className="bubble">
      <header><strong>{name}</strong>{m.lang === 'en' && <span className="en-tag" title="英語の単語をタップすると単語帳に保存できます">EN · タップで保存</span>}</header>
      <p>{text}</p>
    </div>
  </article>;
}

function ActionDock({ game, choices, objective, act, onQuick, disabled, busy }: { game: Game; choices: Choice[]; objective?: Row; act: (s: string, t?: Target) => void; onQuick: (id: string) => void; disabled: boolean; busy: boolean }) {
  const list: (Choice & { goal?: boolean })[] = choices.length ? choices : [
    ...(objective ? [{ label: objective.label, input: objective.hint, goal: true }] : []),
    { label: '周りの人に話しかける', input: '近くにいる人に声をかけて、話を聞いてみる' },
  ];
  return <div className="dock">
    <div className="choices" role="group" aria-label="次の行動の候補">
      {list.map((c, i) => <div className="choice-wrap" key={c.input}>
        <button className={`choice c${i % 4} ${c.goal ? 'goal' : ''}`} disabled={disabled} onClick={() => act(c.input)} title={c.input}>
          <span className="choice-key" aria-hidden="true">{i + 1}</span><span className="choice-label">{c.label}</span>
        </button>
        <button className="choice-edit" disabled={busy} aria-label={`「${c.label}」を入力欄に入れて書き換える`} onClick={() => game.fillDraft(c.input, 'gm')}>✎</button>
      </div>)}
    </div>
    <div className="quick" role="group" aria-label="いつでもできる行動">
      {QUICK.map(q => <button key={q.id} className={`quick-btn q-${q.id}`} disabled={disabled} onClick={() => q.input ? act(q.input, q.target) : onQuick(q.id)}>
        <span aria-hidden="true">{q.icon}</span>{q.label}</button>)}
    </div>
    <Composer game={game} />
  </div>;
}

function Composer({ game }: { game: Game }) {
  const { input, editInput, recipient, chooseRecipient, canSend, pendingTurn, uncertain, check, snapshot } = game;
  const ref = useRef<HTMLTextAreaElement>(null), composing = useRef(false);
  const desktop = typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches;
  useEffect(() => { const t = ref.current; if (t) { t.style.height = 'auto'; t.style.height = `${Math.min(160, t.scrollHeight)}px`; } }, [input]);
  const submit = () => { if (input.trim()) void game.send(); };
  const pitch = (snapshot.pitch_sessions || []).length > 0;
  return <form className={`composer to-${recipient}`} onSubmit={e => { e.preventDefault(); submit(); }}>
    <div className="to" role="radiogroup" aria-label="話しかける相手">
      <button type="button" role="radio" aria-checked={recipient === 'gm'} className={recipient === 'gm' ? 'on' : ''} onClick={() => chooseRecipient('gm')}>🌍 世界へ</button>
      <button type="button" role="radio" aria-checked={recipient === 'mina'} className={recipient === 'mina' ? 'on' : ''} onClick={() => chooseRecipient('mina')}>✧ ミナへ</button>
      {pitch && <small className="pitch-flag">金虎会の面談中</small>}
    </div>
    <div className="input-row">
      <textarea ref={ref} rows={1} maxLength={4000} value={input} aria-label="行動や発言を自由に入力"
        placeholder={recipient === 'mina' ? 'ミナに相談する（例：この値段は妥当？）' : '自由に行動・発言する（例：ティナに魚の仕入れ値を聞く）'}
        onChange={e => editInput(e.target.value)}
        onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }}
        onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && !composing.current && e.keyCode !== 229 && ((desktop && !e.shiftKey) || e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } }} />
      {pendingTurn
        ? <button type="button" className="send stop" onClick={game.stop} aria-label="表示を停止">■</button>
        : uncertain
          ? <button type="button" className="send check" onClick={() => void check()}>状態を確認</button>
          : <button className="send" disabled={!canSend || !input.trim()} aria-label="送信">➤</button>}
    </div>
    {desktop && <small className="hint-keys">Enter で送信 · Shift+Enter で改行</small>}
  </form>;
}

export function CashDelta({ before, after }: { before: number; after: number }) {
  const d = after - before; if (!d) return null;
  return <span className={d > 0 ? 'up' : 'down'}>{d > 0 ? '+' : ''}<Coins value={d} /></span>;
}
