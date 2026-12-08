import {Avatar} from './PersonCard';
import type {Message,Row} from './types';
export default function ChatSpeaker({message:m,entities,busy,openPerson}:{message:Message;entities:Row[];busy:boolean;openPerson:(p:Row)=>void}){
 const person=entities.find(e=>e.id===m.speaker);
 return <div className="speaker">{m.kind==='npc'&&m.speaker!=='mina'&&person?.kind==='npc'?<button className="speaker-button" disabled={busy} aria-haspopup="dialog" aria-label={`${person.name}の人物カードを開く`} onClick={()=>openPerson(person)}><Avatar person={person}/><span>{person.name}<small className="speaker-help">人物カード ↗</small></span></button>:<><span aria-hidden="true">{m.kind==='player'?'YOU':m.kind==='mina'?'✧':'◈'}</span>{person?.name || m.speaker}</>}{m.lang==='en'&&<small className="speaker-language">EN · 単語をタップして保存</small>}{m.provisional&&<small className="provisional">未確定 · 保存前</small>}</div>;
}
