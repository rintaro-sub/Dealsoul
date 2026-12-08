import type { Game } from '../useGame';
import type { Row } from '../types';
import { Coins, Section } from '../ui';
import { milestones } from '../model';

export function DebtCard({ state, compact }: { state: Row; compact?: boolean }) {
  const g = state.objectives?.goal;
  if (!g) return null;
  const pct = Math.round(g.progress * 100), urgent = g.days_left <= 14 && g.status === 'active';
  return <section className={`debt ${compact ? 'compact' : ''} ${urgent ? 'urgent' : ''} ${g.status}`} aria-label="返済の目標">
    <div className="debt-days"><strong>{g.status === 'repaid' ? '完済' : g.days_left}</strong><small>{g.status === 'repaid' ? '🎉' : '日'}</small></div>
    <div className="debt-main">
      <p className="debt-title">{g.status === 'repaid' ? 'ヴォルクへの借金を完済した！' : g.status === 'breached' ? '返済できず、差し押さえを受けた' : `${g.due_day}日目までにヴォルクへ返済`}</p>
      <div className="debt-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="返済額に対する所持金"><i style={{ width: `${pct}%` }} /></div>
      <p className="debt-nums"><Coins value={g.cash} /> <span>/</span> <Coins value={g.amount} /> <em>{pct}%</em></p>
    </div>
  </section>;
}

export default function Goals({ game, onTry }: { game: Game; onTry: (input: string) => void }) {
  const state = game.snapshot.state, o = state.objectives;
  if (!o) return <Section title="道しるべ"><p className="muted">サーバーが目標情報に対応していません。</p></Section>;
  const ms = milestones(game.snapshot);
  return <div className="goals">
    <DebtCard state={state} />
    {o.current && <section className="now-card">
      <p className="eyebrow">いまの目標 · {o.current.chapter_title}</p>
      <h2>{o.current.label}</h2>
      <p className="now-hint">たとえば：「{o.current.hint}」</p>
      <button className="btn primary big" disabled={!game.canSend} onClick={() => onTry(o.current.hint)}>この行動をしてみる →</button>
    </section>}
    <div className="progress-line"><span>道のり</span><div className="bar"><i style={{ width: `${Math.round(o.cleared / o.total * 100)}%` }} /></div><b>{o.cleared}/{o.total}</b></div>
    <ol className="path">
      {o.chapters.map((c: Row, ci: number) => {
        const active = o.current?.chapter_id === c.id;
        return <li key={c.id} className={`chapter ${c.done ? 'done' : ''} ${active ? 'active' : ''}`}>
          <div className="chapter-node" aria-hidden="true">{c.done ? '★' : ci + 1}</div>
          <div className="chapter-body">
            <h3>{c.title}</h3><p>{c.summary}</p>
            <ul>{c.steps.map((s: Row) => <li key={s.id} className={s.done ? 'ok' : ''}>
              <span className="tick" aria-hidden="true">{s.done ? '✓' : '○'}</span>
              <span>{s.label}</span>
              {!s.done && <button className="btn ghost small" disabled={!game.canSend} onClick={() => onTry(s.hint)}>試す</button>}
            </li>)}</ul>
          </div>
        </li>;
      })}
    </ol>
    <Section title="実績">
      <div className="badges">{ms.map(m => <div key={m.id} className={`badge-item ${m.unlocked ? 'on' : ''}`}><span aria-hidden="true">{m.unlocked ? '🏅' : '🔒'}</span><small>{m.title}</small></div>)}</div>
    </Section>
  </div>;
}
