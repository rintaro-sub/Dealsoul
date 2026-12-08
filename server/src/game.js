import { capture, restore } from './checkpoints.js';
import { randomUUID } from 'node:crypto';
import { callGm, callMina, callWorld, callTiger, callDaily, LlmUnavailable } from './llm.js';
import { Services } from './services.js';
import { applyAction } from './actions.js';
import { invariant, rng } from './engine.js';
import { validateTextReferences } from './references.js';
import { objectives } from './objectives.js';

const JAPANESE = /[ぁ-んァ-ヶ一-龯々]/;
const fail = (message,code='validation_failed') => { const error=new Error(message);error.code=code;throw error; };
const int = (value, min = 0, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(value) && value >= min && value <= max;
const text = (value, max = 1000, allowEmpty = false) => typeof value === 'string' && value.length <= max && (allowEmpty || value.trim().length > 0);
const array = (value, max) => Array.isArray(value) && value.length <= max;

export function validateGmOutput(output, store, input = '') {
  if (!output || typeof output !== 'object' || Array.isArray(output)) fail('GM output must be an object');
  if (!text(output.narration, 12000)) fail('narration must be a non-empty string up to 12000 chars');
  output.choices = sanitizeChoices(output.choices);
  if (!array(output.dialogue, 30) || !array(output.actions, 12) || !array(output.new_entities, 0) ||
      !array(output.new_facts, 12) || !array(output.new_memories, 12) || !array(output.checks, 8)) fail('invalid or unsupported GM arrays');
  if (!int(output.time_cost, 0, 4)) fail('time_cost must be integer 0..4');
  if (output.mode_change != null && !['free','negotiation','pitch'].includes(output.mode_change)) fail('invalid mode_change');
  const state = store.state();
  const entities = new Map(state.entities.map(e => [e.id,e]));
  for (const line of output.dialogue) {
    if (!line || !entities.has(line.speaker_id) || entities.get(line.speaker_id).kind !== 'npc') fail(`unknown dialogue speaker: ${line.speaker_id}`);
    if (line.speaker_id === 'mina') fail('GM cannot write Mina dialogue');
    if(line.topic_subject_ids!=null&&(!array(line.topic_subject_ids,30)||!line.topic_subject_ids.every(id=>entities.has(id)&&(input.includes(id)||input.includes(entities.get(id).name)))))fail('topic_subject_ids must reference persisted entities mentioned by player','invalid_topic_reference');
    if(line.claim_subject_ids!=null&&(!array(line.claim_subject_ids,30)||!line.claim_subject_ids.every(id=>typeof id==='string')))fail('claim_subject_ids must be an array of persisted entity IDs');
    if (!text(line.text, 4000) || !['ja','en'].includes(line.lang)) fail('invalid dialogue line');
    const npc = entities.get(line.speaker_id).immutable;
    if (npc.language !== line.lang) fail(`${line.speaker_id} must use ${npc.language}`);
    if (npc.language === 'en' && JAPANESE.test(line.text)) fail(`${line.speaker_id} used Japanese`);
  }
  for (const check of output.checks) {
    if (!check || !text(check.description,500) || typeof check.probability !== 'number' || check.probability < 0 || check.probability > 1 || !text(check.reason,500)) fail('invalid check');
  }
  for (const fact of output.new_facts) {
    if (!fact || (fact.subject_id !== null && !entities.has(fact.subject_id)) || !text(fact.fact,1000)) fail('invalid new fact');
  }
  for (const memory of output.new_memories) {
    if (!memory || !entities.has(memory.npc_id) || entities.get(memory.npc_id).kind !== 'npc' || !text(memory.text,1000)) fail('invalid new memory');
  }
  validateTextReferences(output,state);
  for(const a of output.actions)if(a?.type==='move'&&!state.entities.some(e=>e.id===a.location_id&&e.kind==='place'))fail('Unknown move location. Return world_request {district_id,shop_type,keyword} with actions:[] before visiting; never invent a location_id. District/shop types: port(tavern,lodging,eatery,warehouse,stall), old_town(workshop,guild,eatery,contract), hill(luxury,bank,trading), downtown(eatery,pawn,employment,retail).','unknown_move_location');
  const services=new Services(store);
  store.db.exec('SAVEPOINT action_validation');
  try{for(const a of output.actions)applyAction(services,a);}finally{store.db.exec('ROLLBACK TO action_validation; RELEASE action_validation');}
  validateSemantics(output,store,input);
  return output;
}

export class Game {
  constructor(store, options={}) {
    this.store=store;this.services=options.services||new Services(store);
    this.diagnostic=options.diagnostic||((entry)=>console.warn(JSON.stringify(entry)));
    this.llm={gm:callGm,mina:callMina,world:callWorld,tiger:callTiger,daily:callDaily,...options.llm};
  }
  recentTurns(){return this.store.db.prepare('SELECT * FROM turns ORDER BY id DESC LIMIT 40').all().reverse().map(t=>({...t,response:JSON.parse(t.response_json),response_json:undefined}));}
  context(mina=false){const s=this.store.state(),db=this.store.db;return {...s,ventures:db.prepare('SELECT id FROM ventures').all().map(v=>this.services.ventures.get(v.id)),facts:mina?db.prepare("SELECT f.* FROM facts f WHERE f.source!='city' OR EXISTS(SELECT 1 FROM world_events e WHERE e.discovered=1 AND e.actor_id=f.subject_id AND json_extract(e.detail_json,'$.fact')=f.fact)").all():db.prepare('SELECT * FROM facts').all(),memories:db.prepare('SELECT * FROM memories').all(),player_relations:db.prepare('SELECT * FROM player_relations').all(),summaries:db.prepare('SELECT * FROM summaries ORDER BY id DESC LIMIT 30').all(),needs:mina?undefined:db.prepare('SELECT * FROM needs').all(),discovered_needs:this.services.world.discovered(),learning_log:this.services.learning.status().learning_log,settings:this.services.settings(),objective:(()=>{try{const c=objectives(this.store).current;return c?{label:c.label,hint:c.hint}:null;}catch{return null;}})()};}
  recordTurn(route,input,response){const s=this.store.state();return Number(this.store.db.prepare('INSERT INTO turns(day,slot,route,input,response_json,created_at) VALUES(?,?,?,?,?,?)').run(s.day,s.slot,route,input,JSON.stringify(response),new Date().toISOString()).lastInsertRowid);}
  safeGmFallback(input,warning){const o={narration:warning==='gm_unavailable'?'接続で応答を確定できませんでした。ゲームの状態は変更していません。「再実行」で同じ入力を試せます。':'検証で応答を確定できませんでした。ゲームの状態は変更していません。「再実行」で同じ入力を試せます。',dialogue:[],actions:[],new_entities:[],new_facts:[],new_memories:[],checks:[],time_cost:0,mode_change:null,choices:[],warnings:[warning]};return {turn_id:this.recordTurn('gm',input,o),route:'gm',...o,state:this.clientState()};}
  clientState(){return this.services.dashboard().state;}
  rebind(){Object.assign(this.services,new Services(this.store));}
  restore(snapshot, checkpoints){restore(this.store,snapshot,checkpoints);this.rebind();}
  async replaceTurn(request,stream=null){
    invariant(request.expected_revision===this.store.revision,'別の操作で状態が変わりました。状態を確認してください。','stale_state');
    invariant(Number.isSafeInteger(request.turn_id)&&request.turn_id>0,'invalid turn_id');
    const row=this.store.db.prepare('SELECT * FROM turns WHERE id=?').get(request.turn_id);
    invariant(row&&row.route==='gm','GMのプレイヤー入力だけを対象にできます。','invalid_target');
    const checkpoint=this.store.db.prepare('SELECT snapshot FROM turn_checkpoints WHERE turn_id=?').get(row.id);
    invariant(checkpoint,'この古い発言には復元用の記録がありません。','checkpoint_missing');
    const response=JSON.parse(row.response_json);
    invariant(!response.automatic,'自動応答は対象にできません。','invalid_target');
    invariant(request.edit_input!==undefined||response.warnings?.some(w=>['gm_unavailable','gm_output_rejected'].includes(w)),'再実行は失敗した応答だけが対象です。','invalid_target');
    const input=request.edit_input===undefined?row.input:request.edit_input;
    invariant(text(input,4000),'input must be 1..4000 characters');
    invariant(!input.trim().startsWith('ミナ')&&input.trim()!=='タイム','ミナへの入力は対象にできません。','invalid_target');
    const previous=capture(this.store), all=this.store.db.prepare('SELECT * FROM turn_checkpoints').all();
    this.store.revision=randomUUID();
    try {
      this.restore(checkpoint.snapshot,all.filter(c=>c.turn_id<row.id));
      const result=await this.turn(input,null,stream);
      return {...result,replaced_turn_id:row.id,reconciliation:this.services.reconcile()};
    }catch(error){this.restore(previous,all);this.store.revision=randomUUID();throw error;}
  }
  async turn(input,target=null,stream=null){
    invariant(text(input,4000),'input must be 1..4000 characters');
    const before=capture(this.store), checkpoints=this.store.db.prepare('SELECT * FROM turn_checkpoints').all();
    this.store.revision=randomUUID();
    try {
      const result=await this.runTurn(input,target,stream);
      if(result.route==='gm'&&result.turn_id){
        if(result.warnings?.some(w=>['gm_unavailable','gm_output_rejected'].includes(w))){
          // A failed GM proposal, including World generation, must leave no game effects.
          const output={...result};delete output.state;delete output.turn_id;delete output.route;
          this.restore(before,checkpoints);
          result.turn_id=this.recordTurn('gm',input,output);
        }
        this.store.db.prepare('INSERT INTO turn_checkpoints(turn_id,snapshot) VALUES(?,?)').run(result.turn_id,before);
        result.state=this.clientState();
      }
      this.store.revision=randomUUID();
      result.state=this.clientState();
      return result;
    }catch(error){this.restore(before,checkpoints);this.store.revision=randomUUID();throw error;}
  }
  async runTurn(input,target=null,stream=null){
    invariant(text(input,4000),'input must be 1..4000 characters');
    if(target==='mina'||input.trim().startsWith('ミナ')||input.trim()==='タイム')return this.minaTurn(input,'consultation',false,stream);
    const active=this.store.db.prepare("SELECT id FROM pitch_sessions WHERE status='open' ORDER BY rowid DESC LIMIT 1").get();
    if(active)return this.pitchExchange(active.id,input);
    let output,lastValidation='';
    const previousMode=this.store.state().mode;
    let worldRequested=false;
    // Reset provisional text only when a new attempt starts emitting, not while it is being generated.
    const liveNarration=()=>{if(!stream)return undefined;let fresh=false;return delta=>{if(!fresh){stream('reset',{});fresh=true;}stream('narration',{delta});};};
    for(let attempt=0;attempt<2;attempt++){
      try{
        const gmContext=()=>{const c=this.context();c.claim_allowlist=Object.fromEntries(c.entities.filter(e=>e.kind==='npc').map(e=>[e.id,claimScopeIds(this.store,e.id)]));return c;};
        output=await this.llm.gm({state:gmContext(),recentTurns:this.recentTurns(),input,validationError:lastValidation,...(stream?{onNarration:liveNarration()}:{})});
        if(output?.world_request){
          invariant(!worldRequested,'Only one world_request is allowed per turn; use the persisted result.');
          invariant(array(output.actions,0),'world_request requires actions:[]');
          worldRequested=true;await this.discoverWorld(output.world_request);
          output=await this.llm.gm({state:gmContext(),recentTurns:this.recentTurns(),input,validationError:'Use the persisted world generation result. No more world_request.',...(stream?{onNarration:liveNarration()}:{})});
          invariant(!output?.world_request,'Use the persisted world generation result; no more world_request.');
        }
        validateGmOutput(output,this.store,input);
        // Validate every expanded action in order against real constraints, then roll back the rehearsal.
        this.store.db.exec('SAVEPOINT proposal_validation');
        try{this.applyOutput(structuredClone(output),input);}
        finally{this.store.db.exec('ROLLBACK TO proposal_validation; RELEASE proposal_validation');}
        break;
      }catch(e){this.warnDiagnostic('gm',attempt,e);if(e instanceof LlmUnavailable)return this.safeGmFallback(input,'gm_unavailable');lastValidation=e.message.slice(0,1000);if(attempt===1)return this.safeGmFallback(input,'gm_output_rejected');}
    }
    const day=this.store.state().day;let turnId;
    this.store.transaction(()=>{this.applyOutput(output,input);turnId=this.recordTurn('gm',input,output);});
    const automatic=[];
    const pitch=this.store.db.prepare("SELECT id FROM pitch_sessions WHERE status='open' ORDER BY rowid DESC LIMIT 1").get();
    if(pitch)automatic.push(await this.pitchExchange(pitch.id,null));
    const scene=output.actions.some(a=>['end_scene','propose_deal'].includes(a.type))||output.mode_change==='free'&&previousMode==='negotiation';
    const english=output.dialogue.some(d=>d.lang==='en');
    if(scene||english){try{automatic.push(await this.gradeScene(input,{reflection:scene&&this.services.settings().reflection_enabled,english:english&&this.services.settings().english_correction}));}catch(e){this.warnDiagnostic('automatic_mina',0,e);output.warnings=[...(output.warnings||[]),'automatic_mina_unavailable'];}}
    for(let d=day+1;d<=this.store.state().day;d++)automatic.push(await this.dailyNarrative(d));
    return {turn_id:turnId,route:'gm',...output,automatic,state:this.clientState()};
  }
  applyOutput(output,input){
    const db=this.store.db;
    output.action_results=[];
    const random=rng(`${this.store.state().day}:${this.store.state().slot}:${input}`);
    for(const c of output.checks)c.success=random()<c.probability;
    for(const a of output.actions){
      if(a.check_index!=null){invariant(int(a.check_index,0,output.checks.length-1),'unknown check index');if(!output.checks[a.check_index].success)continue;}
      const result=applyAction(this.services,a);output.action_results.push({type:a.type,result});
      if(a.type==='update_venture'&&a.operation==='prototype')for(let d=0;d<(a.development_days??1);d++)this.services.advance(4);
    }
    for(const f of output.new_facts)db.prepare('INSERT INTO facts(id,subject_id,fact,source,created_day) VALUES(?,?,?,?,?)').run(randomUUID(),f.subject_id,f.fact,'gm',this.store.state().day);
    for(const m of output.new_memories)db.prepare('INSERT INTO memories(id,npc_id,day,text) VALUES(?,?,?,?)').run(randomUUID(),m.npc_id,this.store.state().day,m.text);
    let cost=output.time_cost;
    if(isChat(input)&&output.dialogue.length){const npc=output.dialogue[0].speaker_id,s=this.store.state(),count=s.chatter_npc===npc?s.chatter_count+1:1;db.prepare('UPDATE game_state SET chatter_count=?,chatter_npc=? WHERE id=1').run(count,npc);cost=count>6?Math.max(1,cost):0;}
    this.services.advance(cost);
    if(output.mode_change)db.prepare('UPDATE game_state SET mode=? WHERE id=1').run(output.mode_change);
  }
  advanceTime(cost){return this.services.advance(cost);}
  dailyClose(day){return this.services.dailyClose(day);}
  proposeDeal(input){return this.services.contracts.propose(input);}
  sealDeal(id,confirmation){return this.services.contracts.seal(id,confirmation);}
  warnDiagnostic(stage,attempt,error){
    // Fixed metadata only: never log model text, input, prompt, endpoints or credentials.
    const code=['unpersisted_reference','unknown_move_location','world_schema_invalid'].includes(error.code)?error.code:error instanceof LlmUnavailable?'unavailable':error instanceof SyntaxError?'invalid_json':'validation_failed';
    const reason=diagnosticReason(error);
    try{this.diagnostic({reason,event:'llm_output_warning',stage,attempt:attempt+1,code});}catch{}
  }
  async discoverWorld(request){
    invariant(request&&typeof request==='object'&&text(request.district_id,30)&&text(request.shop_type,30)&&(request.keyword==null||text(request.keyword,200,true)),'world_request requires district_id, shop_type and optional keyword string');
    const existing=this.services.world.find(request);if(existing)return existing;
    let validationError='';
    for(let attempt=0;attempt<2;attempt++)try{
      const generated=await this.llm.world({request,state:this.context(),recentTurns:this.recentTurns(),validationError});
      invariant(generated&&generated.district_id===request.district_id,'world.district_id must equal request.district_id (English ID)');
      invariant(generated.shop_type===request.shop_type,'world.shop_type must equal request.shop_type (English ID)');
      return this.services.world.generateLocation(generated);
    }catch(e){
      this.warnDiagnostic('world',attempt,e);
      if(e instanceof LlmUnavailable||attempt===1)throw e;
      validationError=e instanceof SyntaxError?'Response must be valid JSON with English schema keys.':e.message.slice(0,1000);
    }
  }
  async minaTurn(input,kind='consultation',automatic=false,stream=null){
    const active=this.store.db.prepare("SELECT * FROM pitch_sessions WHERE status='open' ORDER BY rowid DESC LIMIT 1").get();
    if(!automatic&&(active||this.store.state().mode==='negotiation')){
      if(input.trim()!=='タイム')return {route:'mina',speech:'終わってからね。',state:this.clientState()};
      if(active){try{this.services.pitches.timeout(active.id);}catch{return {route:'mina',speech:'タイムはもう使えないよ。',state:this.clientState()};}}
      kind='timeout';
    }
    let lastValidation='';
    for(let attempt=0;attempt<2;attempt++)try{
      const history=this.recentTurns().map(t=>({day:t.day,slot:t.slot,route:t.route,input:t.input,response:{narration:t.response?.narration,dialogue:t.response?.dialogue,speech:t.response?.speech,actions:t.response?.actions}}));
      let fresh=false;const minaNarration=stream?delta=>{if(!fresh){stream('reset',{});fresh=true;}stream('narration',{delta});}:undefined;
      const o=await this.llm.mina({state:this.context(true),recentTurns:history,input,kind,validationError:lastValidation,...(stream?{onNarration:minaNarration}:{})});
      for(const claim of o?.world_claims||[]){invariant(this.store.state().entities.some(e=>e.id===claim.subject_id),'Mina referenced an unknown entity');if(claim.fact_id)invariant(this.context(true).facts.some(f=>f.id===claim.fact_id),'Mina cited unknown fact');}
      invariant(o&&text(o.speech,12000)&&array(o.learning_items,20)&&array(o.skill_updates,16)&&array(o.hole_updates,20)&&!o.actions,'invalid Mina output');
      this.store.transaction(()=>{this.services.learning.applyMina(o);if(kind==='growth_report')this.store.db.prepare("INSERT INTO learning_log(day,kind,content_json) VALUES(?,'report',?)").run(this.store.state().day,JSON.stringify({kind:'report',speech:o.speech}));this.recordTurn('mina',input,{...o,kind,automatic});});
      return {route:'mina',...o,kind,automatic,state:this.clientState()};
    }catch(e){console.warn(`[mina] ${e instanceof LlmUnavailable?'provider':'output'}: ${String(e.message).slice(0,300)}`);if(e instanceof LlmUnavailable)return this.safeMinaFallback(input,'mina_unavailable');lastValidation=e.message.slice(0,1000);if(attempt===1)return this.safeMinaFallback(input,'mina_output_rejected');}
  }
  safeMinaFallback(input,warning){const o={speech:'今は上手く答えられないみたい。本編はそのまま進められるよ。',learning_items:[],skill_updates:[],hole_updates:[],warnings:[warning]};return {turn_id:this.recordTurn('mina',input,o),route:'mina',...o,state:this.clientState()};}
  async gradeScene(input,{reflection=true,english=false}={}){return this.minaTurn(`Scene grading. Player: ${input}. Grade only observed evidence. ${reflection?'Give a brief reflection: claims, objections, genuine concern or bargaining, concepts, next experiment.':''} ${english?'Correct English: original, correction, reason, natural alternative, three expressions.':''} Update skills and thinking holes; include evidence, and review learning items with domain,prompt,answer.`, 'grading',true);}
  async dailyNarrative(day){
    let warning;
    try{const snapshot=this.context();snapshot.day=day;snapshot.facts=snapshot.facts.filter(f=>f.created_day<=day);snapshot.daily_summary=JSON.parse(this.store.db.prepare("SELECT text FROM summaries WHERE day=? AND kind='daily_full'").get(day)?.text||'{}');snapshot.cash=snapshot.daily_summary.ending_cash??snapshot.cash;const o=await this.llm.daily({state:snapshot,director:this.services.learning.director(day)});this.services.world.applyDaily(day,o);}catch{warning='world_llm_unavailable_or_rejected';}
    if(day%7===0)await this.minaTurn('Give a growth report from observed learning_log, skills and thinking holes.','growth_report',true);
    return {day,warning,reviews:this.services.learning.status().reviews.filter(r=>r.due_day<=day)};
  }
  async pitchExchange(pitchId,input){
    const p=this.services.pitches.get(pitchId),persona=this.store.state().entities.find(e=>e.id===p.tiger_id).immutable;
    if(input!==null){if(p.exchanges<3)this.services.pitches.exchange(pitchId,input);else invariant(this.services.pitches.transcript(pitchId).at(-1)===input,'three exchanges already completed; repeat the last answer to retry failed scoring');}
    let lastValidation='';
    for(let attempt=0;attempt<2;attempt++)try{
      const pitch=this.services.pitches.get(pitchId),transcript=this.services.pitches.transcript(pitchId);
      const o=await this.llm.tiger({persona,pitch,transcript,financials:this.services.economy.financials(),validationError:lastValidation});
      invariant(text(o.text,4000)&&!(persona.language==='en'&&JAPANESE.test(o.text)),'invalid Tiger dialogue');
      let judgment;
      this.store.transaction(()=>{
        if(pitch.exchanges>=3){judgment=this.services.pitches.score(pitchId,o.scores,transcript);if(judgment.result!=='decline')judgment.draft=this.services.pitches.investment(pitchId,o.investment);}
        this.recordTurn('tiger',input??p.plan,{dialogue:[{speaker_id:p.tiger_id,lang:persona.language,text:o.text}],judgment});
      });
      if(judgment)await this.gradeScene(input||p.plan,{reflection:this.services.settings().reflection_enabled,english:persona.language==='en'&&this.services.settings().english_correction});
      return {route:'tiger',pitch_id:pitchId,dialogue:[{speaker_id:p.tiger_id,lang:persona.language,text:o.text}],judgment,state:this.clientState()};
    }catch(e){lastValidation=e.message;if(attempt===1||e instanceof LlmUnavailable)return {route:'tiger',pitch_id:pitchId,warnings:['tiger_unavailable_or_rejected'],state:this.clientState()};}
  }
}

export function isChat(input){return /雑談|世間話|冗談|天気|small talk|chat about/i.test(input)&&!isProposal(input);}
export function isProposal(input){return /提案|値付|月額|売り込|計画|貸し|出資|考案|アイデア|prototype|propos|pricing|pitch|idea|business plan/i.test(input);}
export function validateSemantics(o,store,input){
  const s=store.state();
  if(isChat(input)){
    invariant(o.actions.every(a=>['relation_delta','promise','end_scene','move'].includes(a.type)),'chatter cannot include business actions');
    invariant(!o.proposal_review&&!/出資|事業を始め|商売を始め|business plan/.test(o.narration+o.dialogue.map(d=>d.text).join('')),'chatter must not be redirected to business');
  }
  if(isProposal(input)&&o.dialogue.length){
    const r=o.proposal_review;
    invariant(r&&o.dialogue.some(d=>d.speaker_id===r.npc_id&&d.text.includes(r.objection))&&text(r.objection,1000),'proposal requires a voiced stakeholder objection');
    if(r.concession_quote!=null){const quotes=[input,...store.db.prepare('SELECT input FROM turns ORDER BY id DESC LIMIT 40').all().map(t=>t.input)];invariant(text(r.concession_quote,1000)&&quotes.some(q=>q.includes(r.concession_quote))&&/[0-9]|試用|実験|実物|譲歩|責任|tested|trial|evidence/i.test(r.concession_quote),'concession requires cited concrete evidence');}
  }
  for(const d of o.dialogue){
    const npc=s.entities.find(e=>e.id===d.speaker_id);
    for(const subject of d.claim_subject_ids||[]){
      invariant(s.entities.some(e=>e.id===subject),'unknown knowledge claim');
      invariant(claimScopeIds(store,d.speaker_id).includes(subject),`NPC knowledge claim outside known scope: speaker=${d.speaker_id}, subject=${subject}. Keep claims within persisted knowledge. If only acknowledging a persisted entity named in the player input, use topic_subject_ids with no unsupported factual assertion; otherwise say the NPC does not know.`);
    }
  }
}

// Single source of truth for what an NPC may assert knowledge about.
export function claimScopeIds(store,speakerId){
  const s=store.state();
  const related=id=>!!store.db.prepare('SELECT 1 FROM relations WHERE (from_id=? AND to_id=?) OR (from_id=? AND to_id=?)').get(speakerId,id,id,speakerId);
  const npc=s.entities.find(e=>e.id===speakerId);
  return s.entities.filter(e=>{
    if(e.id===speakerId||e.id===s.location_id)return true;
    if(related(e.id))return true;
    if(store.db.prepare('SELECT 1 FROM memories WHERE npc_id=? AND instr(text,?)>0').get(speakerId,e.id))return true;
    if(npc?.immutable.known_entity_ids?.includes(e.id))return true;
    if(e.kind==='place'){const owner=e.immutable.owner_id;if(owner&&(owner===speakerId||related(owner)))return true;}
    return false;
  }).map(e=>e.id);
}

export function diagnosticReason(error){
  const message=String(error.message||'');
  for(const [pattern,reason] of [[/knowledge claim/,'npc_knowledge_scope'],[/claim_subject|topic_subject/,'entity_claim_schema'],[/narration/,'narration_schema'],[/arrays/,'array_schema'],[/time_cost/,'time_cost_schema'],[/dialogue|speaker|Japanese|must use/,'dialogue_schema'],[/proposal|concession/,'proposal_evidence'],[/chatter/,'conversation_semantics'],[/world_request|world\./,'world_request_schema'],[/move location/,'move_location'],[/Unpersisted/,'unpersisted_reference']])if(pattern.test(message))return reason;
  return error instanceof LlmUnavailable?'connection':error instanceof SyntaxError?'json_syntax':'action_or_state_constraint';
}

// Suggested next actions are advisory UI hints only: malformed entries are dropped, never fatal.
export function sanitizeChoices(value){
  if(!Array.isArray(value))return [];
  const seen=new Set();
  return value.filter(c=>c&&typeof c==='object'&&text(c.label,40)&&text(c.input,300)).map(c=>({label:c.label.trim().slice(0,24),input:c.input.trim()}))
    .filter(c=>!seen.has(c.input)&&seen.add(c.input)&&!/^ミナ/.test(c.input)).slice(0,4);
}
