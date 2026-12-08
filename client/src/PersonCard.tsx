import { useRef, useState } from 'react';
import * as api from './api';
import type { Row } from './types';
import { portraitFor } from './art';
export function Avatar({person}:{person:Row}){
 const species=person.public_profile?.species;
 return <span className={`avatar portrait ${species==='精霊'?'spirit':species==='ドワーフ'?'dwarf':'human'}`} aria-hidden="true"><span>{person.name?.[0] || '?'}</span><small>{species==='精霊'?'✧':species==='ドワーフ'?'◆':'◇'}</small></span>;
}
export default function PersonCard({person,disabled,onSaved,children,draft,onDraft}:{person:Row;disabled:boolean;onSaved:(note:string)=>void;children?:React.ReactNode;draft?:string;onDraft:(note:string)=>void}){
 const [note,setNote]=useState(draft ?? person.note ?? ''),[saving,setSaving]=useState(false),[status,setStatus]=useState(''),[failed,setFailed]=useState(false);
 const guard=useRef(false),p=person.public_profile || {};
 async function save(){if(guard.current||disabled)return;guard.current=true;setSaving(true);setStatus('保存中…');setFailed(false);
  try{const result=await api.post(`/people/${encodeURIComponent(person.id)}/note`,{note});onSaved(result.note);setStatus('メモを保存しました。');}
  catch(e){setFailed(true);setStatus(e instanceof Error?e.message:'メモを保存できませんでした。');}
  finally{guard.current=false;setSaving(false);}
 }
 return <article className="person-card" aria-busy={saving}>
  <header className="person-card-head">{portraitFor(person.id)?<img className="person-hero" src={portraitFor(person.id)!} alt=""/>:<Avatar person={person}/>}<div><p className="eyebrow">{person.id==='mina'?'案内精霊':person.language==='en'?'人物カード · 英語のみ話す':'人物カード'}</p><h2 id="person-card-title">{person.name}</h2><p>会ったときに分かる範囲</p><span>{p.species || '未確認'} · {p.apparent_age || '未確認'}</span></div></header>
  <div className="profile-observations">{[['appearance','見た目'],['attire','服装・持ち物'],['first_impression','初めての印象'],...(p.visible_role?[['visible_role','見て分かる役割']]:[])].map(([key,label])=><section key={key}><h3>{label}</h3><p>{p[key] || '未確認'}</p></section>)}</div>
  {children}
  <section className="personal-note"><h3>あなたのメモ</h3><p className="muted">自分用の記録です。会話のAIには送信しません。空欄で保存すると削除します。</p><label className="form-label" htmlFor="npc-note">自由メモ<textarea id="npc-note" rows={5} maxLength={2000} value={note} disabled={saving||disabled} onChange={e=>{setNote(e.target.value);onDraft(e.target.value);}}/></label><div className="note-actions"><small>{note.length} / 2000文字</small><button className="primary" disabled={saving||disabled} onClick={()=>void save()}>{saving?'保存中…':'メモを保存'}</button></div>{status&&<p role={failed?'alert':'status'}>{status}</p>}</section>
 </article>;
}
