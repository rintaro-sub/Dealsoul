import { object, type Message, type Row } from './types.ts';

export function hasBreach(state: Row) { return !!state.breach_mark || Number(state.breach_until) > Number(state.day); }
export function termsOf(deal: Row): Row {
 const terms = object(deal.clauses_json || deal.clauses || deal.terms || deal.terms_json);
 return { ...terms, parties: terms.parties ?? [deal.drafter_id, deal.counterparty_id].filter(Boolean), language: deal.language ?? terms.language,
   consideration: terms.consideration ?? terms.payment, due_day: deal.due_day ?? terms.due_day };
}
export function nextDeadline(snapshot: Row): Row | undefined {
 const candidates = (snapshot.deals || []).filter((d: Row)=>['active','sealed'].includes(d.status)).map((d: Row)=>({...d,due:termsOf(d).due_day}));
 const loan = snapshot.financials?.next_due;
 if (loan) candidates.push({due:loan.day,title:loan.lender_id ? `${snapshot.entities?.find((e: Row)=>e.id===loan.lender_id)?.name || loan.lender_id} 返済` : snapshot.deals?.find((d:Row)=>d.id===loan.deal_id)?.title || 'Deal の履行'});
 return candidates.filter((d: Row)=>d.due != null && Number(d.due)>=Number(snapshot.state?.day || 0)).sort((a: Row,b: Row)=>Number(a.due)-Number(b.due))[0];
}
export function vocabularyWords(text: string) { return text.split(/([A-Za-z]+(?:['’-][A-Za-z]+)*)/g); }

export function messagesFrom(turns:Row[]):Message[] {
 return turns.flatMap((row,i)=>{
  const data=object(row.response_json || row.response || row.output || row),list:Message[]=[];
  const input=row.input || row.player_text || row.message;
  const failed=(row.route==='gm'||row.route==null)&&!data.automatic&&data.warnings?.some((w:string)=>['gm_unavailable','gm_output_rejected'].includes(w));
  if(input && data.automatic!==true && row.route!=='tiger_opening')list.push({id:`${row.id ?? i}-p`,speaker:'あなた',text:input,kind:'player',turnId:row.route==='gm'&&!data.automatic?row.id:undefined,canRollback:row.can_rollback===true});
  if(row.role && row.content)return [{id:String(row.id ?? i),speaker:row.speaker || (row.role==='user'?'あなた':row.role==='mina'?'ミナ':'語り手'),text:row.content,kind:row.role==='user'?'player':row.role}];
  if(data.narration&&!failed)list.push({id:`${row.id ?? i}-n`,speaker:'語り手',text:data.narration,kind:'narration',turnId:row.route==='gm'&&!data.automatic?row.id:undefined,canRollback:row.can_rollback===true});
  if(data.speech)list.push({id:`${row.id ?? i}-m`,speaker:'ミナ',text:data.speech,kind:'mina'});
  for(const [j,d] of (data.dialogue || []).entries())list.push({id:`${row.id ?? i}-d${j}`,speaker:d.speaker_id || d.speaker,text:d.text,lang:d.lang,kind:'npc'});
  if(data.judgment)list.push({id:`${row.id ?? i}-judgment`,speaker:'面談の判定',text:JSON.stringify(data.judgment,null,2),kind:'narration'});
  if(Array.isArray(data.automatic))list.push(...messagesFrom(data.automatic.map((response:Row,j:number)=>({id:`${row.id ?? i}-a${j}`,response}))));
  if(failed)list.push({id:`${row.id ?? i}-retry`,speaker:'語り手',text:'この応答は確定できませんでした。ゲームの状態は変更していません。',kind:'narration',turnId:row.id,canRollback:row.can_rollback===true,failed:true});
  return list;
 });
}
export function learningRows(log:Row[],words:Row[]):Row[] {
 return [...log.filter(r=>r.kind!=='vocabulary').map(r=>{const item=object(r.content_json);return {...r,...item,kind:({english_correction:'correction',growth_report:'report'} as Row)[item.kind || r.kind] || item.kind || r.kind,corrected:item.corrected ?? item.correction};}),...words.map(w=>({...w,kind:'vocabulary'}))];
}

// Goals require structured persisted evidence. Narration is never evidence of an outcome.
export function milestones(snapshot:import('./types.ts').Snapshot) {
 const sealed=(snapshot.deals || []).filter(d=>['sealed','active','completed'].includes(d.status));
 const ventures=snapshot.ventures || [];
 return [
  {id:'deal',title:'初めての Deal',unlocked:sealed.length>0},
  {id:'debt',title:'借金を返す',unlocked:sealed.some(d=>d.status==='completed' && ['loan','debt'].includes(d.kind ?? termsOf(d).kind))},
  {id:'employee',title:'仲間を雇う',unlocked:sealed.some(d=>['employment','employee'].includes(d.kind ?? termsOf(d).kind))},
  {id:'venture',title:'事業を始める',unlocked:ventures.length>0},
  {id:'subscription',title:'月額の商い',unlocked:ventures.some(v=>(v.model ?? v.business_model)==='subscription')},
  {id:'english',title:'英語の Deal',unlocked:sealed.some(d=>termsOf(d).language==='en')}
 ];
}
export function adventure(snapshot:import('./types.ts').Snapshot) {
 const raw=snapshot.state.slot ?? snapshot.state.time_slot ?? snapshot.state.slot_name;
 const slot=typeof raw==='number' && raw>=0 && raw<=3?raw:['朝','昼','夕','夜'].indexOf(raw);
 const skills=(snapshot.skill_map || []).filter(s=>typeof s.level==='number' && Number.isFinite(s.level));
 return {slot,skills};
}

export interface Choice { label: string; input: string; kind?: string }
/** The latest committed GM turn's suggested actions (advisory; never applied automatically). */
export function latestChoices(turns: Row[] = []): Choice[] {
 for (let i = turns.length - 1; i >= 0; i--) {
  const t = turns[i], r = object(t.response ?? t.response_json);
  if (t.route !== 'gm' || r.automatic) continue;
  if (r.warnings?.some((w: string) => ['gm_unavailable', 'gm_output_rejected'].includes(w))) return [];
  return Array.isArray(r.choices) ? r.choices.filter((c: Row) => c && typeof c.label === 'string' && typeof c.input === 'string') : [];
 }
 return [];
}
/** NPCs who spoke in the most recent world turn: treated as "here now" for the scene. */
export function presentNpcIds(turns: Row[] = []): string[] {
 for (let i = turns.length - 1; i >= 0; i--) {
  const t = turns[i], r = object(t.response ?? t.response_json);
  if (t.route === 'mina') continue;
  const ids = (r.dialogue || []).map((d: Row) => d.speaker_id).filter((id: string) => id && id !== 'mina');
  return [...new Set<string>(ids)];
 }
 return [];
}
