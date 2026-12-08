import { useState } from 'react';
import type { Game } from '../useGame';
import type { Row } from '../types';
import { art, portraitFor, DISTRICTS, districtOf, sceneFor } from '../art';
import { Empty, Portrait, hue } from '../ui';

export const RELATIONS: [string, string][] = [['trust', '信用'], ['affection', '好意'], ['respect', '敬意'], ['obligation', '貸し借り'], ['grudge', '恨み']];

export function knownPeople(game: Game): Row[] {
  const s = game.snapshot, entities = s.entities || [];
  const ids = new Set<string>(['mina']);
  for (const m of game.messages) if (m.kind === 'npc') ids.add(m.speaker);
  for (const t of s.turns || []) for (const d of (t.response?.dialogue || [])) ids.add(d.speaker_id);
  for (const d of s.deals || []) { ids.add(d.drafter_id); ids.add(d.counterparty_id); }
  return entities.filter(e => e.kind === 'npc' && (e.met || ids.has(e.id)));
}

export default function People({ game, onPerson, onGo, initial = 'people' }: { game: Game; onPerson: (id: string) => void; onGo: (name: string) => void; initial?: string }) {
  const [tab, setTab] = useState(initial);
  return <div className="people">
    <div className="segments" role="tablist">
      {[['people', '人物録'], ['map', '地図']].map(([id, l]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{l}</button>)}
    </div>
    {tab === 'people' ? <PeopleList game={game} onPerson={onPerson} /> : <MapView game={game} onGo={onGo} />}
  </div>;
}

function PeopleList({ game, onPerson }: { game: Game; onPerson: (id: string) => void }) {
  const people = knownPeople(game), rel = game.snapshot.player_relations || [];
  if (people.length <= 1) return <Empty icon="👥" title="まだ誰とも知り合っていません">物語の中で話した人物が、ここに記録されます。</Empty>;
  return <div className="person-grid">{people.map(p => {
    const r = rel.find((x: Row) => x.npc_id === p.id) || {}, img = portraitFor(p.id);
    return <button key={p.id} className="person-tile" onClick={() => onPerson(p.id)} style={{ '--hue': hue(p.name) } as React.CSSProperties}>
      <div className="tile-art">{img ? <img src={img} alt="" loading="lazy" /> : <Portrait id={p.id} name={p.name} size={88} />}{p.language === 'en' && <span className="en-tag">EN</span>}{p.tiger && <span className="tiger-tag">金虎会</span>}</div>
      <div className="tile-body"><strong>{p.name}</strong><small>{p.public_profile?.visible_role || p.public_profile?.first_impression || ''}</small>
        {p.id !== 'mina' && <div className="mini-rel">{RELATIONS.slice(0, 3).map(([k, l]) => <span key={k} title={`${l} ${r[k] ?? 0}`}><i style={{ width: `${Math.min(100, Math.abs(r[k] ?? 0) * 5)}%` }} className={(r[k] ?? 0) < 0 ? 'neg' : ''} />{l}</span>)}</div>}
      </div>
    </button>;
  })}</div>;
}

function MapView({ game, onGo }: { game: Game; onGo: (name: string) => void }) {
  const s = game.snapshot, entities = s.entities || [], here = entities.find(e => e.id === s.state.location_id);
  const currentDistrict = districtOf(here);
  const places = entities.filter(e => e.kind === 'place' && !DISTRICTS.some(d => d.id === e.id) && e.id !== 'attic');
  return <>
    <div className="district-grid">{DISTRICTS.map(d => {
      const here2 = d.id === currentDistrict;
      return <article key={d.id} className={`district ${here2 ? 'here' : ''}`} style={{ backgroundImage: `url(${art(`scene_${d.id}`)})` }}>
        <div className="district-shade" />
        <div className="district-body"><h3><span aria-hidden="true">{d.icon}</span> {d.name}{here2 && <em>現在地</em>}</h3><p>{d.blurb}</p>
          {here?.id !== d.id && <button className="btn small light" disabled={!game.canSend} onClick={() => onGo(d.name)}>ここへ行く</button>}</div>
      </article>;
    })}</div>
    <h2 className="list-title">知っている場所</h2>
    {places.length ? <div className="place-list">{places.map(p => <article key={p.id} className={`place ${p.id === here?.id ? 'here' : ''}`}>
      <img src={sceneFor(p)} alt="" loading="lazy" />
      <div><strong>{p.name}</strong><small>{DISTRICTS.find(d => d.id === districtOf(p))?.name}{p.description ? ` · ${p.description}` : ''}</small></div>
      {p.id !== here?.id ? <button className="btn small" disabled={!game.canSend} onClick={() => onGo(p.name)}>行く</button> : <em>現在地</em>}
    </article>)}</div> : <Empty title="まだ場所を見つけていません" />}
    <p className="muted center">移動には時間がかかります。遠出の日数や費用は、現地の人に聞いて確かめよう。</p>
  </>;
}
