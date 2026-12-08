import { useState } from 'react';
import * as api from '../api';
import type { Game } from '../useGame';
import type { Row } from '../types';
import { textOf } from '../types';
import { learningRows } from '../model';
import { Empty, Section } from '../ui';

const HOLES: Row = { no_numbers: '数字を出さずに主張する', ignores_competition: '競合を見ていない', no_decision_maker: '決める人を確かめない', skips_terms: '条項を詰めない' };

export default function Notes({ game, onAsk }: { game: Game; onAsk: (input: string) => void }) {
  const [tab, setTab] = useState('skills');
  const s = game.snapshot;
  const rows = learningRows(s.learning_log || [], []);
  const corrections = rows.filter(r => r.kind === 'correction');
  const reviews = s.reviews || [];
  return <div className="notes">
    <div className="segments" role="tablist">
      {[['skills', 'スキル'], ['words', `単語帳 ${(s.vocabulary || []).length || ''}`], ['english', '英語添削'], ['review', `復習${reviews.length ? ` (${reviews.length})` : ''}`]].map(([id, l]) =>
        <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{l}</button>)}
    </div>
    {tab === 'skills' && <>
      <div className="skill-grid">{(s.skill_map || []).map((k: Row) => <div key={k.domain} className="skill">
        <div className="skill-top"><strong>{k.domain}</strong><span>Lv.{k.level}</span></div>
        <div className="pips" aria-label={`レベル${k.level} / 5`}>{[1, 2, 3, 4, 5].map(i => <i key={i} className={k.level >= i ? 'on' : ''} />)}</div>
        <small>{k.evidence ? textOf(k.evidence) : 'まだ記録なし'}</small>
      </div>)}</div>
      <Section title="思考の癖" extra={<button className="btn ghost small" disabled={!game.canSend} onClick={() => onAsk('ミナ、成長レポートを見せて。')}>✧ ミナと振り返る</button>}>
        {(s.thinking_holes || []).length ? <ul className="holes">{(s.thinking_holes || []).map((h: Row) => <li key={h.key}><strong>{HOLES[h.key] || h.key}</strong><span>×{h.count ?? h.occurrences ?? 1}</span><small>{textOf(h.evidence)}</small></li>)}</ul>
          : <Empty title="まだ見つかっていません">商談や交渉をすると、ミナがあなたの考え方の癖を記録します。</Empty>}
      </Section>
      {(s.needs || []).length > 0 && <Section title="発見した街の困りごと"><ul className="holes">{(s.needs || []).map((n: Row) => <li key={n.id}><strong>{n.title || n.description || n.summary}</strong><small>{textOf(n.evidence || n.detail)}</small></li>)}</ul></Section>}
    </>}
    {tab === 'words' && <Words game={game} />}
    {tab === 'english' && (corrections.length ? <div className="corrections">{corrections.map((c, i) => <article key={c.id || i} className="correction">
      <p className="orig"><small>あなた</small>{c.original}</p>
      <p className="fixed"><small>修正</small>{c.corrected}</p>
      {c.reason && <p className="why">💡 {c.reason}</p>}
      {c.natural && <p className="nat"><small>より自然に</small>{c.natural}</p>}
    </article>)}</div> : <Empty icon="🇬🇧" title="添削はまだありません">アルビオン人（Captain Mary Stone など）と英語で話すと、ミナが自動で添削します。</Empty>)}
    {tab === 'review' && <Reviews game={game} />}
  </div>;
}

function Words({ game }: { game: Game }) {
  const words = game.snapshot.vocabulary || [];
  const [flip, setFlip] = useState<string | null>(null);
  if (!words.length) return <Empty icon="📖" title="単語帳は空です">英語の会話に出てきた単語をタップすると、ここに保存されます。</Empty>;
  return <div className="word-grid">{words.map((w: Row) => <article key={w.id} className={`word-card ${flip === w.id ? 'flipped' : ''}`} onClick={() => setFlip(flip === w.id ? null : w.id)}>
    <strong>{w.term}</strong>
    {flip === w.id ? <><p>{w.note || '（意味のメモなし）'}</p><blockquote>{w.context}</blockquote>
      <button className="btn ghost small danger" disabled={game.busy} onClick={e => { e.stopPropagation(); void game.action(async () => { await api.deleteWord(w.id); await game.refresh(); }); }}>削除</button></>
      : <small>タップで意味と例文</small>}
  </article>)}</div>;
}

function Reviews({ game }: { game: Game }) {
  const reviews = game.snapshot.reviews || [], day = game.snapshot.state.day;
  const [answers, setAnswers] = useState<Row>({}), [results, setResults] = useState<Row>({});
  if (!reviews.length) return <Empty icon="🗂️" title="復習待ちの問題はありません">商談のあとにミナが復習問題を作ってくれます。</Empty>;
  return <div className="reviews">{reviews.map((r: Row) => <form key={r.id} className="card review" onSubmit={e => { e.preventDefault(); void game.action(async () => { const res = await api.post(`/learning/review/${encodeURIComponent(r.id)}/answer`, { answer: answers[r.id] }); setResults(x => ({ ...x, [r.id]: res.explanation ?? res })); await game.refresh(); }); }}>
    <p className="eyebrow">{r.domain} · {r.due_day}日目{r.due_day > day ? '（予習）' : ''}</p>
    <h3>{r.prompt}</h3>
    <div className="input-row"><input aria-label="回答" maxLength={2000} value={answers[r.id] || ''} onChange={e => setAnswers(x => ({ ...x, [r.id]: e.target.value }))} placeholder="あなたの答え" />
      <button className="btn primary small" disabled={game.busy || !answers[r.id]?.trim()}>答える</button></div>
    {results[r.id] && <p className="result" role="status">{textOf(results[r.id])}</p>}
  </form>)}</div>;
}
