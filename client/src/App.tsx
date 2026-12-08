import { useEffect, useRef, useState, type FormEvent } from 'react';
import * as api from './api';
import { useGame, type Target } from './useGame';
import { latestChoices, hasBreach, termsOf, messagesFrom, nextDeadline } from './model';
import { textOf, type Row } from './types';
import { art, DISTRICTS } from './art';
import { Modal, Coins, Portrait, SLOT_NAMES, Empty, npcName } from './ui';
import PersonCard from './PersonCard';
import Prologue from './Prologue';
import Story from './screens/Story';
import Goals, { DebtCard } from './screens/Goals';
import Business, { CLAUSES, clauseText } from './screens/Business';
import People, { knownPeople, RELATIONS } from './screens/People';
import Notes from './screens/Notes';
import Settings from './screens/Settings';

const TABS = [
  { id: 'story', label: '物語', icon: '📖' },
  { id: 'goals', label: '目標', icon: '🎯' },
  { id: 'business', label: '商い', icon: '💰' },
  { id: 'people', label: '人物', icon: '👥' },
  { id: 'notes', label: 'ノート', icon: '📝' },
] as const;
type Tab = typeof TABS[number]['id'] | 'settings';
type ModalState = { kind: 'person'; id: string } | { kind: 'word'; data: Row } | { kind: 'seal'; data: Row } | { kind: 'new' } | { kind: 'import'; file: File } | { kind: 'pitch'; data: Row } | { kind: 'move' } | { kind: 'time' } | null;

export default function App() {
  const game = useGame();
  const { snapshot, busy, connected, canSend } = game;
  const state = snapshot.state, entities = snapshot.entities || [];
  const [tab, setTab] = useState<Tab>('story');
  const [modal, setModal] = useState<ModalState>(null);
  const [prologue, setPrologue] = useState(false);
  const [dayCard, setDayCard] = useState<{ day: number; slot: number; cashBefore: number; cashAfter: number } | null>(null);
  const [toast, setToast] = useState<{ id: number; node: React.ReactNode } | null>(null);
  const [stamp, setStamp] = useState(false);
  const prev = useRef<Row | null>(null);
  const place = entities.find(e => e.id === state.location_id);
  const fresh = !(snapshot.turns || []).length;

  // Prologue once per game, shown automatically on a fresh save.
  const scopeKey = `dealsoul-prologue:${state.id ?? ''}:${state.created_at ?? ''}`;
  useEffect(() => { if (state.created_at && fresh && state.player_name !== '名無し') { try { if (!localStorage.getItem(scopeKey)) setPrologue(true); } catch { /* ignore */ } } }, [state.created_at]);
  const endPrologue = () => { setPrologue(false); try { localStorage.setItem(scopeKey, '1'); } catch { /* ignore */ } };

  // Feedback on state changes: day transition card and money toast.
  useEffect(() => {
    const p = prev.current; prev.current = state;
    if (!p || p.created_at !== state.created_at || state.day == null) return;
    const done = (o: Row) => new Set((o?.chapters || []).flatMap((c: Row) => c.steps.filter((x: Row) => x.done).map((x: Row) => x.label)));
    const was = done(p.objectives), now = [...done(state.objectives)].filter(l => !was.has(l));
    if (now.length) setToast({ id: Date.now(), node: <span className="goal-toast">🎯 目標達成！ {now.join('・')}</span> });
    if (state.day > p.day) setDayCard({ day: state.day, slot: state.slot, cashBefore: p.cash, cashAfter: state.cash });
    else if (state.cash !== p.cash && !now.length) { const d = state.cash - p.cash; setToast({ id: Date.now(), node: <span className={d > 0 ? 'up' : 'down'}>{d > 0 ? '＋' : '－'}<Coins value={Math.abs(d)} /></span> }); }
  }, [state.revision, state.day, state.cash]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 2600); return () => clearTimeout(t); }, [toast?.id]);

  // Desktop shortcuts: 1-4 pick a suggested action when not typing.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (tab !== 'story' || modal || prologue || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement; if (/INPUT|TEXTAREA|SELECT/.test(t.tagName)) return;
      const n = Number(e.key); const c = latestChoices(snapshot.turns)[n - 1];
      if (c && canSend) { e.preventDefault(); void game.send(c.input, 'gm'); }
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [tab, modal, prologue, snapshot.turns, canSend]);

  const act = (input: string, target: Target = 'gm') => { setTab('story'); setModal(null); void game.send(input, target); };
  const go = (name: string) => act(`${name}へ移動する`);
  const openPerson = (id: string) => setModal({ kind: 'person', id });

  if (game.needsLogin) return <Login game={game} />;
  if (game.loading || (!connected && state.day == null && !game.error)) return <div className="title-screen splash" style={{ backgroundImage: `url(${art('story_title')})` }}><div className="title-card"><h1 className="logo">DEALSOUL<small>転生商人録</small></h1><p className="tagline"><span className="quill inline" aria-hidden="true"><i /><i /><i /></span> 記録を読み込んでいます…</p></div></div>;
  if (!connected && state.day == null) return <div className="title-screen" style={{ backgroundImage: `url(${art('story_title')})` }}><div className="title-card"><h1 className="logo">DEALSOUL<small>転生商人録</small></h1><p className="banner error">{game.error || 'サーバーに接続できません。'}</p><button className="btn primary big" onClick={() => location.reload()}>再読み込み</button></div></div>;
  if (!game.loading && connected && fresh && state.player_name === '名無し') return <Title game={game} onStarted={() => { setTab('story'); setPrologue(true); }} />;

  const nextDue = nextDeadline(snapshot);
  const proposed = (snapshot.deals || []).filter(d => d.status === 'proposed').length;
  const breach = hasBreach(state);

  return <div className={`app tab-${tab} ${game.preferences.reduced ? 'reduced' : ''}`}>
    <nav className="rail" aria-label="メインメニュー">
      <div className="brand"><img src={art('npc_mina')} alt="" /><span>DEALSOUL<small>転生商人録</small></span></div>
      {TABS.map(t => <button key={t.id} className={tab === t.id ? 'on' : ''} aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>
        <span className="ico" aria-hidden="true">{t.icon}</span><span className="lbl">{t.label}</span>{t.id === 'business' && proposed > 0 && <i className="dot" />}
      </button>)}
      <button className={`settings-btn ${tab === 'settings' ? 'on' : ''}`} onClick={() => setTab('settings')}><span className="ico" aria-hidden="true">⚙️</span><span className="lbl">設定</span></button>
    </nav>

    <div className="main">
      <header className="hud" aria-label="現在の状況">
        <div className="hud-time"><span className="slot-ico" aria-hidden="true">{['🌅', '☀️', '🌇', '🌙'][state.slot ?? 0]}</span><b>{state.day ?? '—'}日目</b><span>{SLOT_NAMES[state.slot ?? 0]}</span>
          <span className="pips" aria-label={`今日の時間帯 ${(state.slot ?? 0) + 1}/4`}>{[0, 1, 2, 3].map(i => <i key={i} className={i < (state.slot ?? 0) ? 'used' : i === state.slot ? 'now' : ''} />)}</span></div>
        <div className="hud-cash"><Coins value={state.cash} /></div>
        {state.objectives?.goal && <button className={`hud-debt ${state.objectives.goal.days_left <= 14 ? 'urgent' : ''}`} onClick={() => setTab('goals')} aria-label={`返済まであと${state.objectives.goal.days_left}日`}>⏳ 返済まで<b>{state.objectives.goal.days_left}</b>日</button>}
        <button className="hud-gear" aria-label="設定" onClick={() => setTab('settings')}>⚙️</button>
      </header>

      {(game.error || game.notice || breach || !connected && !game.loading) && <div className="banners">
        {!connected && !game.loading && <div className="banner error">サーバーに接続できません。<button className="btn small" onClick={() => void game.check()}>再接続</button></div>}
        {game.error && <div className="banner error" role="alert"><span>{game.error}</span><button className="btn small" disabled={busy} onClick={() => void game.check()}>状態を確認</button><button className="x" aria-label="閉じる" onClick={() => game.setError('')}>×</button></div>}
        {game.notice && <div className="banner" role="status"><span>{game.notice}</span><button className="x" aria-label="閉じる" onClick={() => game.setNotice('')}>×</button></div>}
        {breach && <div className="banner error">⚠ 破約印：{state.breach_until}日目まで、誰もDealを結んでくれません。</div>}
      </div>}

      <main className="content">
        {tab === 'story' && <div className="story-layout">
          <Story game={game} place={place} onPerson={openPerson} onWord={w => setModal({ kind: 'word', data: w })} onGoals={() => setTab('goals')}
            onQuick={id => setModal(id === 'move' ? { kind: 'move' } : { kind: 'time' })} />
          <aside className="side">
            <DebtCard state={state} />
            {state.objectives?.current && <section className="card now-mini">
              <p className="eyebrow">🎯 いまの目標</p><h3>{state.objectives.current.label}</h3><p className="muted">「{state.objectives.current.hint}」</p>
              <div className="row"><button className="btn primary small" disabled={!canSend} onClick={() => act(state.objectives.current.hint)}>やってみる</button><button className="btn ghost small" onClick={() => setTab('goals')}>道しるべ</button></div>
            </section>}
            {nextDue && <section className="card"><p className="eyebrow">📅 次の期日</p><h3>{nextDue.due}日目</h3><p className="muted">{nextDue.title}</p></section>}
            <section className="card"><p className="eyebrow">👥 知り合い</p>
              <div className="face-row">{knownPeople(game).map(p => <button key={p.id} onClick={() => openPerson(p.id)} title={p.name}><Portrait id={p.id} name={p.name} size={40} /></button>)}</div></section>
          </aside>
        </div>}
        {tab === 'goals' && <Page title="道しるべ" sub="借金返済までの道のり"><Goals game={game} onTry={i => act(i)} /></Page>}
        {tab === 'business' && <Page title="商い" sub="お金・Deal・帳簿・事業"><Business game={game} onSeal={d => setModal({ kind: 'seal', data: d })} /></Page>}
        {tab === 'people' && <Page title="人物と地図" sub="出会った人、知っている場所"><People game={game} onPerson={openPerson} onGo={go} /></Page>}
        {tab === 'notes' && <Page title="学習ノート" sub="商いの中で身についたこと"><Notes game={game} onAsk={i => act(i, 'mina')} /></Page>}
        {tab === 'settings' && <Page title="設定"><Settings game={game} onNew={() => setModal({ kind: 'new' })} onImport={f => setModal({ kind: 'import', file: f })} onPrologue={() => setPrologue(true)} /></Page>}
      </main>
    </div>

    <nav className="tabbar" aria-label="メインメニュー">
      {TABS.map(t => <button key={t.id} className={tab === t.id ? 'on' : ''} aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>
        <span className="ico" aria-hidden="true">{t.icon}</span><span>{t.label}</span>{t.id === 'business' && proposed > 0 && <i className="dot" />}
      </button>)}
    </nav>

    <Modal open={!!modal} onClose={() => setModal(null)} label="ダイアログ" locked={busy && modal?.kind !== 'person'} wide={modal?.kind === 'seal' || modal?.kind === 'person'}>
      {modal?.kind === 'person' && <PersonModal game={game} id={modal.id} onPitch={p => setModal({ kind: 'pitch', data: p })} />}
      {modal?.kind === 'word' && <WordModal game={game} word={modal.data} close={() => setModal(null)} />}
      {modal?.kind === 'seal' && <SealModal game={game} deal={modal.data} close={() => setModal(null)} onSealed={() => { setStamp(true); setTimeout(() => setStamp(false), 2200); }} />}
      {modal?.kind === 'new' && <NewGame game={game} close={() => { setModal(null); setTab('story'); setPrologue(true); }} />}
      {modal?.kind === 'import' && <ImportModal game={game} file={modal.file} close={() => { setModal(null); setTab('story'); }} />}
      {modal?.kind === 'pitch' && <PitchModal game={game} tiger={modal.data} close={() => { setModal(null); setTab('story'); }} />}
      {modal?.kind === 'move' && <MoveSheet game={game} go={go} />}
      {modal?.kind === 'time' && <TimeSheet game={game} close={() => setModal(null)} />}
    </Modal>

    {prologue && <Prologue onDone={endPrologue} />}
    {dayCard && <div className="daycard" role="dialog" aria-label="新しい日" onClick={() => setDayCard(null)}>
      <div className="daycard-inner">
        <p className="eyebrow">A NEW DAY</p><h2>{dayCard.day}日目</h2><p className="daycard-slot">{SLOT_NAMES[dayCard.slot]}になった</p>
        <dl><div><dt>所持金</dt><dd><Coins value={dayCard.cashAfter} />{dayCard.cashAfter !== dayCard.cashBefore && <small className={dayCard.cashAfter > dayCard.cashBefore ? 'up' : 'down'}>（{dayCard.cashAfter > dayCard.cashBefore ? '+' : '−'}{Math.abs(dayCard.cashAfter - dayCard.cashBefore)}銅）</small>}</dd></div>
          {state.objectives?.goal && <div><dt>返済まで</dt><dd><b>{state.objectives.goal.days_left}</b>日 · 必要 <Coins value={state.objectives.goal.amount} /></dd></div>}</dl>
        <button className="btn primary">続ける</button>
      </div>
    </div>}
    {toast && <div className="money-toast" key={toast.id} role="status">{toast.node}</div>}
    {stamp && <div className="stamp-overlay" role="status"><div className="stamp">DEAL<small>盟約成立</small></div></div>}
  </div>;
}

function Page({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return <div className="page"><header className="page-head"><h1>{title}</h1>{sub && <p>{sub}</p>}</header>{children}</div>;
}

function Login({ game }: { game: ReturnType<typeof useGame> }) {
  const submit = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = e.currentTarget.elements.namedItem('token') as HTMLInputElement; const t = f.value; f.value = ''; void game.signIn(t); };
  return <div className="title-screen" style={{ backgroundImage: `url(${art('story_title')})` }}><form className="title-card" onSubmit={submit}>
    <h1 className="logo">DEALSOUL<small>転生商人録</small></h1>
    <label className="field">アクセストークン<input name="token" type="password" autoComplete="off" autoCapitalize="none" spellCheck={false} required disabled={game.busy} autoFocus /></label>
    {game.loginError && <p className="banner error" role="alert">{game.loginError}</p>}
    <button className="btn primary big" disabled={game.busy}>{game.busy ? '確認中…' : 'ログイン'}</button>
  </form></div>;
}

function Title({ game, onStarted }: { game: ReturnType<typeof useGame>; onStarted: () => void }) {
  const [name, setName] = useState('');
  return <div className="title-screen" style={{ backgroundImage: `url(${art('story_title')})` }}>
    <form className="title-card" onSubmit={e => { e.preventDefault(); if (!name.trim()) return; void game.action(async () => { const r = await api.post('/new-game', { player_name: name.trim() }); game.setSnapshot(api.normalize(r)); game.resetDrafts(); await game.refresh(true); onStarted(); }); }}>
      <h1 className="logo">DEALSOUL<small>転生商人録</small></h1>
      <p className="tagline">言葉ひとつで、運命が決まる街。<br />90日で借金を返せ。</p>
      <label className="field">あなたの名前<input value={name} maxLength={80} onChange={e => setName(e.target.value)} placeholder="例：レン" autoFocus /></label>
      <button className="btn primary big" disabled={game.busy || !name.trim()}>物語を始める</button>
      {game.error && <p className="banner error">{game.error}</p>}
    </form>
  </div>;
}

const noteDrafts = new Map<string, string>();
function PersonModal({ game, id, onPitch }: { game: ReturnType<typeof useGame>; id: string; onPitch: (p: Row) => void }) {
  const s = game.snapshot, person = (s.entities || []).find(e => e.id === id);
  if (!person) return <Empty title="人物が見つかりません" />;
  const r = (s.player_relations || []).find((x: Row) => x.npc_id === id) || {};
  const memories = (s.memories || []).filter((m: Row) => m.npc_id === id);
  const interview = (s.pitch_sessions || []).length > 0;
  return <PersonCard person={person} disabled={game.busy || !game.connected} draft={noteDrafts.get(id)} onDraft={n => noteDrafts.set(id, n)}
    onSaved={note => { noteDrafts.delete(id); game.setSnapshot(x => ({ ...x, entities: (x.entities || []).map(e => e.id === id ? { ...e, note } : e) })); }}>
    {id !== 'mina' && <section className="relations"><h3>あなたとの関係</h3>{RELATIONS.map(([k, l]) => { const v = Number(r[k] ?? 0); return <div key={k} className="rel"><span>{l}</span><div className="rel-bar"><i className={v < 0 ? 'neg' : ''} style={{ width: `${Math.min(100, Math.abs(v) * 5)}%` }} /></div><b>{v}</b></div>; })}</section>}
    {memories.length > 0 && <section><h3>思い出</h3><ul className="memories">{memories.map((m: Row) => <li key={m.id}><small>{m.day}日目</small>{m.text}</li>)}</ul></section>}
    {person.tiger && !interview && <section><h3>金虎会への提案</h3><p className="muted">数字を含む事業計画を持っていこう。3つの質問のあとに審査されます。</p><button className="btn primary" disabled={!game.canSend || hasBreach(s.state)} onClick={() => onPitch(person)}>面談を申し込む</button></section>}
  </PersonCard>;
}

function WordModal({ game, word, close }: { game: ReturnType<typeof useGame>; word: Row; close: () => void }) {
  const [note, setNote] = useState('');
  return <div className="word-modal"><p className="eyebrow">単語帳に保存</p><h2 className="big-word">{word.term}</h2><blockquote>{word.context}</blockquote>
    <label className="field">意味・メモ（任意）<input value={note} maxLength={2000} onChange={e => setNote(e.target.value)} placeholder="例：積み荷" /></label>
    <button className="btn primary big" disabled={game.busy} onClick={() => void game.action(async () => { await api.post('/vocabulary', { term: word.term, context: word.context, note }); await game.refresh(); game.setNotice(`「${word.term}」を単語帳に保存しました。`); close(); })}>保存する</button></div>;
}

function SealModal({ game, deal, close, onSealed }: { game: ReturnType<typeof useGame>; deal: Row; close: () => void; onSealed: () => void }) {
  const [ack, setAck] = useState(false), [confirm, setConfirm] = useState('');
  const c = termsOf(deal), entities = game.snapshot.entities || [], breach = hasBreach(game.snapshot.state);
  return <div className="seal-modal"><p className="eyebrow">📜 契約院 · 誓印の確認</p><h2>{deal.title || c.title || 'Deal'}</h2>
    <p className="info-note">誓印を押すと成立し、<b>文言通りに自動で執行</b>されます。変更には全員が合意する新しいDealが必要です。</p>
    <dl className="clauses">{CLAUSES.map(([k, l]) => <div key={k}><dt>{l}</dt><dd className={(c[k] ?? deal[k]) == null ? 'none' : ''}>{clauseText(k, c[k] ?? deal[k], entities)}</dd></div>)}</dl>
    <label className="check"><input type="checkbox" checked={ack} onChange={e => setAck(e.target.checked)} />全ての条項を読み、成立に同意します</label>
    <label className="field"><span>確認のため <b>Deal</b> と入力</span><input autoComplete="off" value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="Deal" /></label>
    <button className="btn seal big" disabled={game.busy || !game.connected || breach || !ack || confirm !== 'Deal'} onClick={() => void game.action(async () => {
      const r = await api.post(`/deals/${encodeURIComponent(deal.id)}/seal`, { confirmation: 'Deal' });
      if (!r.deal || r.deal.state !== 'sealed') throw new Error('成立を確認できません。状態を確認してください。');
      close(); onSealed(); await game.refresh(true);
    })}>{game.busy ? '契約院で登記中…（ミナの振り返りを待っています）' : '誓印を押す'}</button></div>;
}

function NewGame({ game, close }: { game: ReturnType<typeof useGame>; close: () => void }) {
  const [name, setName] = useState(''), [ack, setAck] = useState(false);
  return <div><p className="eyebrow">新しい物語</p><h2>あなたの名前は？</h2><p className="muted">今の記録は置き換わります。残したい場合は先に設定からセーブをダウンロードしてください。</p>
    <label className="field">主人公の名前<input maxLength={80} value={name} onChange={e => setName(e.target.value)} /></label>
    <label className="check"><input type="checkbox" checked={ack} onChange={e => setAck(e.target.checked)} />今の記録を置き換えることに同意します</label>
    <button className="btn primary big" disabled={game.busy || !name.trim() || !ack} onClick={() => void game.action(async () => { const r = await api.post('/new-game', { player_name: name.trim() }); game.setSnapshot(api.normalize(r)); game.setMessages([]); game.resetDrafts(); await game.refresh(true); close(); })}>はじめる</button></div>;
}

function ImportModal({ game, file, close }: { game: ReturnType<typeof useGame>; file: File; close: () => void }) {
  const [ack, setAck] = useState(false);
  return <div><h2>セーブを読み込む</h2><p>{file.name}（{Math.ceil(file.size / 1024)} KB）</p><p className="muted">サーバーの今の記録を、このファイルで置き換えます。</p>
    <label className="check"><input type="checkbox" checked={ack} onChange={e => setAck(e.target.checked)} />置き換えに同意します</label>
    <button className="btn primary big" disabled={game.busy || !ack} onClick={() => void game.action(async () => { const r = await api.importSave(file); game.setSnapshot(api.normalize(r)); game.resetDrafts(); await game.refresh(true); game.setNotice('セーブを読み込みました。'); close(); })}>読み込んで再開</button></div>;
}

function PitchModal({ game, tiger, close }: { game: ReturnType<typeof useGame>; tiger: Row; close: () => void }) {
  const [plan, setPlan] = useState('');
  return <div><div className="pitch-head"><Portrait id={tiger.id} name={tiger.name} size={64} /><div><p className="eyebrow">金虎会 · 面談</p><h2>{tiger.name}</h2></div></div>
    <p className="muted">希望額と事業計画を、<b>数字を入れて</b>書いてください。相手から3つの質問が来ます。面談中は「ミナ」に2回までタイムを取れます。</p>
    <label className="field">事業計画<textarea rows={6} maxLength={20000} value={plan} onChange={e => setPlan(e.target.value)} placeholder="例：港の荷役向けに在庫記録盤を月額銀3で貸す。初期費用は銀40、20件契約で…" /></label>
    <button className="btn primary big" disabled={!game.canSend || !/[0-9０-９]/.test(plan)} onClick={() => void game.action(async () => { const r = await api.post('/pitches', { tiger_id: tiger.id, plan }); if (r.opening) game.setMessages(m => [...m, ...messagesFrom([{ id: crypto.randomUUID(), input: plan, response: r.opening }])]); await game.refresh(true); close(); })}>この計画で面談に臨む</button></div>;
}

function MoveSheet({ game, go }: { game: ReturnType<typeof useGame>; go: (name: string) => void }) {
  const s = game.snapshot, entities = s.entities || [];
  const places = entities.filter(e => e.kind === 'place' && !DISTRICTS.some(d => d.id === e.id) && e.id !== s.state.location_id);
  return <div className="move-sheet"><p className="eyebrow">🧭 どこへ行く？</p>
    <div className="move-grid">{DISTRICTS.filter(d => d.id !== s.state.location_id).map(d => <button key={d.id} className="move-card" disabled={!game.canSend} onClick={() => go(d.name)} style={{ backgroundImage: `url(${art(`scene_${d.id}`)})` }}><span><b>{d.icon} {d.name}</b><small>{d.blurb}</small></span></button>)}</div>
    {places.length > 0 && <><h3>知っている場所</h3><div className="move-list">{places.map(p => <button key={p.id} className="btn" disabled={!game.canSend} onClick={() => go(p.name)}>{p.name}</button>)}</div></>}
    <p className="muted">行きたい店の種類が決まっているなら、入力欄に「港区で安い食堂を探す」のように書いてもOK。</p></div>;
}

function TimeSheet({ game, close }: { game: ReturnType<typeof useGame>; close: () => void }) {
  const slot = game.snapshot.state.slot ?? 0;
  const run = (cost: number) => { void game.advance(cost).then(close); };
  return <div><p className="eyebrow">⏳ 時間を進める</p><h2>少し休む？</h2><p className="muted">時間を進めると、相場・事業・契約の期日などが動きます。日付が変わると家賃や利息の計算も行われます。</p>
    <div className="time-options">
      <button className="btn big" disabled={!game.canSend} onClick={() => run(1)}>次の時間帯へ<small>{SLOT_NAMES[slot]} → {SLOT_NAMES[(slot + 1) % 4]}</small></button>
      <button className="btn big" disabled={!game.canSend} onClick={() => run(4 - slot)}>今日はもう寝る<small>翌朝まで進む</small></button>
    </div>{game.busy && <div className="thinking"><div className="quill" aria-hidden="true"><i /><i /><i /></div><div><strong>時間が流れています…</strong><p className="tip">街の相場や人々の暮らしが動いています。少し待ってね。</p></div></div>}</div>;
}
