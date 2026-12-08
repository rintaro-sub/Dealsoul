import { useState } from 'react';
import type { Game } from '../useGame';
import type { Row } from '../types';
import { textOf, object } from '../types';
import { Coins, Empty, Section, npcName } from '../ui';
import { hasBreach, termsOf } from '../model';

export const CLAUSES = [['parties', '当事者'], ['obligations', '各自の義務・品質・数量'], ['consideration', '対価・支払い方法'], ['duration', '期間'], ['due_day', '期日'], ['default', '違約条項'], ['cancellation', '解約条件'], ['exclusivity', '独占・競業'], ['liability_cap', '責任の上限'], ['disputes', '紛争時の扱い'], ['language', '言語']] as const;
const ACCOUNTS: Row = { cash: '現金', cart: '荷車', inventory: '在庫', receivables: '売掛金', fixed_assets: '固定資産', other_assets: 'その他資産', loans: '借入金', loan_payable: '借入金', interest_payable: '未払利息', payables: '買掛金', owner_capital: '元入金', accumulated_loss: '繰越損失', revenue: '売上', sales: '売上', cost_of_goods: '売上原価', other_expense: 'その他費用', interest_expense: '支払利息', marketing: '広告費', wages: '給料', rent: '家賃', net_income: '純利益', expenses: '費用' };
const label = (k: string) => ACCOUNTS[k] || k;
export function clauseText(k: string, v: any, entities: Row[]): string {
  const who = (id: string) => id === 'player' ? 'あなた' : npcName(entities, id);
  if (v == null || v === '') return '定めなし';
  if (k === 'parties' && Array.isArray(v)) return v.map(who).join(' ／ ');
  if (k === 'language') return ({ ja: '日本語（大陸共通語）', en: '英語' } as Row)[v] || String(v);
  if (k === 'due_day' && typeof v === 'number') return `${v}日目`;
  if (v && typeof v === 'object' && !Array.isArray(v)) return Object.entries(v).map(([p, t]) => `${entities.some(e => e.id === p) || p === 'player' ? who(p) : p}：${textOf(t)}`).join('\n');
  return textOf(v);
}
const STATUS: Row = { proposed: '条項案', active: '成立済', sealed: '成立済', breached: '違約', completed: '履行済' };

export default function Business({ game, onSeal }: { game: Game; onSeal: (d: Row) => void }) {
  const [tab, setTab] = useState('overview');
  const s = game.snapshot, state = s.state, deals = s.deals || [];
  const proposed = deals.filter(d => d.status === 'proposed').length;
  return <div className="business">
    <div className="segments" role="tablist">
      {[['overview', '手持ち・相場'], ['deals', `Deal${proposed ? ` (${proposed})` : ''}`], ['ledger', '帳簿'], ['ventures', '事業']].map(([id, l]) =>
        <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{l}</button>)}
    </div>
    {tab === 'overview' && <Overview s={s} state={state} />}
    {tab === 'deals' && <Deals game={game} deals={deals} onSeal={onSeal} />}
    {tab === 'ledger' && <Ledger s={s} />}
    {tab === 'ventures' && <Ventures s={s} />}
  </div>;
}

function Overview({ s, state }: { s: Row; state: Row }) {
  const fin = s.financials || {}, inc = fin.income_statement || {};
  return <>
    <div className="stats">
      <div className="stat"><small>所持金</small><Coins value={state.cash} big /></div>
      <div className="stat"><small>純利益（累計）</small><Coins value={inc.net_income ?? 0} big /></div>
      <div className="stat"><small>借入残高</small><Coins value={fin.liabilities?.loans ?? fin.total_liabilities} big /></div>
    </div>
    <Section title="持ち物">
      {(s.inventory || []).length ? <ul className="items">{(s.inventory || []).map((i: Row) => <li key={i.item_id}>
        <span className="item-icon" aria-hidden="true">{i.item_id === 'old_cart' ? '🛒' : i.item_id === 'torn_ledger' ? '📒' : '📦'}</span>
        <span><strong>{i.name}</strong><small>×{i.quantity}{i.metadata?.collateral_to ? ' · 担保に入っている' : ''}</small></span>
        <Coins value={i.unit_cost} /></li>)}</ul> : <Empty title="持ち物はありません" />}
    </Section>
    <Section title="ポルト・リーヴァの相場" extra={<small className="muted">基準価格との差</small>}>
      <ul className="market">{(s.market || []).map((m: Row) => {
        const d = m.base_price ? Math.round((m.current_price - m.base_price) / m.base_price * 100) : 0;
        return <li key={m.item_id} className={/魔石/.test(m.name) ? 'key' : ''}><span>{m.name}</span><Coins value={m.current_price} /><em className={d > 0 ? 'up' : d < 0 ? 'down' : ''}>{d > 0 ? `▲${d}%` : d < 0 ? `▼${-d}%` : '±0%'}</em></li>;
      })}</ul>
    </Section>
  </>;
}

function Deals({ game, deals, onSeal }: { game: Game; deals: Row[]; onSeal: (d: Row) => void }) {
  const entities = game.snapshot.entities || [], breach = hasBreach(game.snapshot.state);
  if (!deals.length) return <Empty icon="📜" title="Dealの記録はまだありません">交渉がまとまったら、相手に「条件をDealにしよう」と持ちかけてみよう。</Empty>;
  return <div className="deal-list">
    <p className="info-note">📜 Dealは契約院が管理する絶対の契約。成立後は誰にも変えられず、文言通りに自動で執行されます。<b>書かれていないことは「定めなし」</b>です。</p>
    {[...deals].sort((a, b) => (a.status === 'proposed' ? -1 : 0) - (b.status === 'proposed' ? -1 : 0) || (termsOf(a).due_day ?? 1e9) - (termsOf(b).due_day ?? 1e9)).map(d => {
      const c = termsOf(d), other = [d.drafter_id, d.counterparty_id].find(x => x && x !== 'player');
      return <details key={d.id} className={`deal ${d.status}`} open={d.status === 'proposed'}>
        <summary><span className={`status ${d.status}`}>{STATUS[d.status] || d.status}</span><strong>{d.title || c.title || 'Deal'}</strong><small>{other ? npcName(entities, other) : ''}{c.due_day != null ? ` · 期日 ${c.due_day}日目` : ''}</small></summary>
        <dl className="clauses">{CLAUSES.map(([k, l]) => <div key={k}><dt>{l}</dt><dd className={(c[k] ?? d[k]) == null ? 'none' : ''}>{clauseText(k, c[k] ?? d[k], entities)}</dd></div>)}</dl>
        {d.status === 'proposed' && (breach ? <p className="warn">破約印がある間は、誰もDealを結んでくれません。</p>
          : <button className="btn seal" disabled={!game.canSend} onClick={() => onSeal(d)}>条項を確認して誓印へ</button>)}
      </details>;
    })}
  </div>;
}

function Ledger({ s }: { s: Row }) {
  const fin = s.financials || {}, bs = fin.balance_sheet || {}, inc = fin.income_statement || {};
  const rows = [...(s.ledger || [])].reverse();
  const table = (o: Row) => <dl className="kv">{Object.entries(object(o)).filter(([, v]) => typeof v === 'number').map(([k, v]) => <div key={k}><dt>{label(k)}</dt><dd><Coins value={v} /></dd></div>)}</dl>;
  return <>
    <div className="grid-2">
      <Section title="損益計算書">{table(inc)}</Section>
      <Section title="貸借対照表">
        <h3 className="sub">資産</h3>{table(bs.assets || fin.assets)}
        <h3 className="sub">負債</h3>{table(bs.liabilities || fin.liabilities)}
        <dl className="kv total"><div><dt>純資産</dt><dd><Coins value={bs.equity ?? fin.equity} /></dd></div></dl>
      </Section>
    </div>
    <Section title="仕訳帳" extra={<small className="muted">新しい順</small>}>
      {rows.length ? <div className="table-scroll"><table><thead><tr><th>日</th><th>摘要</th><th>勘定</th><th>借方</th><th>貸方</th></tr></thead>
        <tbody>{rows.map((r: Row, i: number) => <tr key={r.id || i}><td>{r.happened_day ?? r.day}</td><td>{r.memo}</td><td>{label(r.account)}</td><td>{r.debit ? r.debit.toLocaleString() : ''}</td><td>{r.credit ? r.credit.toLocaleString() : ''}</td></tr>)}</tbody></table></div>
        : <Empty title="仕訳はまだありません" />}
    </Section>
  </>;
}

function Ventures({ s }: { s: Row }) {
  const ventures = s.ventures || [];
  if (!ventures.length) return <Empty icon="🏗️" title="事業はまだありません">街の困りごとを見つけたら、それを解決する商売を相手に提案してみよう。売り切り・受託・月額貸しの3つの形がある。</Empty>;
  const ST: Row = { design: '構想中', prototype: '試作中', operating: '営業中', closed: '休止' };
  return <div className="ventures">{ventures.map((v: Row) => {
    const m = object(v.metrics);
    return <Section key={v.id} title={v.name} extra={<span className={`status ${v.status}`}>{ST[v.status] || v.status}</span>}>
      <div className="stats small">
        <div className="stat"><small>価格</small><Coins value={v.price} /></div>
        <div className="stat"><small>月額</small><Coins value={v.monthly_price} /></div>
        <div className="stat"><small>顧客</small><b>{m.active_customers ?? 0}</b></div>
        <div className="stat"><small>累計売上</small><Coins value={m.revenue_to_date ?? 0} /></div>
      </div>
      {m.fit_reason && <p className="muted">需要との適合：{m.fit_reason}</p>}
    </Section>;
  })}</div>;
}
