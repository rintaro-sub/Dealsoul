import { GameStore, id, integer, invariant, text, object } from './engine.js';
import { installExpansion } from './schema.js';
import { Economy } from './economy.js';
import { Contracts } from './contracts.js';
import { Ventures } from './ventures.js';
import { People } from './people.js';
import { Learning } from './learning.js';
import { World } from './world.js';
import { Pitches } from './pitches.js';
import { objectives } from './objectives.js';

export class Services{
  constructor(store){this.store=store;installExpansion(store);this.economy=new Economy(store);this.contracts=new Contracts(store,this.economy);this.ventures=new Ventures(store,this.economy);this.people=new People(store,this.economy);this.learning=new Learning(store);this.world=new World(store,this.learning,this.economy);this.pitches=new Pitches(store,this.contracts,this.economy);}
  dailyClose(day){return this.store.transaction(()=>{invariant(integer(day,1,100000),'invalid close day');const previous=this.store.db.prepare("SELECT text FROM summaries WHERE day=? AND kind='daily_full'").get(day);if(previous)return {day,...JSON.parse(previous.text),already_closed:true};this.store.db.prepare('UPDATE game_state SET day=MAX(day,?) WHERE id=1').run(day);this.economy.accrueLoanInterest(day);const dueContracts=this.contracts.executeDue(day),loans=this.economy.enforceDueLoans(day);this.economy.payWagesAndRent(day);const ventures=this.ventures.processDay(day);this.people.daily(day);this.spoilage(day);if(this.store.cash()<0)this.world.event(day,{kind:'cash_shortage',actor_id:'player',location_id:this.store.state().location_id,detail:{cash:this.store.cash()},public_hint:'A merchant cannot cover operating costs.'});this.economy.updateMarket(day);this.world.daily(day);this.store.db.prepare('INSERT INTO summaries(day,kind,text) VALUES(?,\'daily_full\',?)').run(day,JSON.stringify({day,ending_cash:this.store.cash(),contracts:dueContracts.length,loans,ventures,financials:this.economy.financials()}));return {day,contracts:dueContracts,loans,ventures,financials:this.economy.financials()};});}
  spoilage(day){for(const item of this.store.state().inventory){const meta=item.metadata;if((meta.expires_day!=null&&meta.expires_day<=day)||meta.perishable===true){const qty=meta.expires_day?item.quantity:Math.max(1,Math.floor(item.quantity*(meta.spoilage_rate??0.1)));const value=qty*item.unit_cost;this.store.db.prepare('UPDATE inventory SET quantity=MAX(0,quantity-?) WHERE item_id=?').run(qty,item.item_id);if(value)this.store.postTransaction('spoilage',item.name,[['cost_of_goods',value,0],['inventory',0,value]]);}}}
  advance(cost=1){invariant(integer(cost,0,4),'time cost must be 0..4');const state=this.store.state();const total=state.slot+cost;const newDay=state.day+Math.floor(total/4),slot=total%4;const closes=[];this.store.transaction(()=>{this.store.db.prepare('UPDATE game_state SET day=?,slot=?,updated_at=? WHERE id=1').run(newDay,slot,new Date().toISOString());for(let d=state.day+1;d<=newDay;d++)closes.push(this.dailyClose(d));});return {state:this.store.state(),daily_closes:closes};}
  dashboard(){const s=this.store.state();return {state:{...s,revision:this.store.revision,objectives:objectives(this.store),entities:s.entities.map(e=>({...this.clientEntity(e),met:e.kind==='npc'&&this.store.db.prepare('SELECT 1 FROM memories WHERE npc_id=?').get(e.id)!=null,discovered:e.kind==='place'&&(e.id===s.location_id||e.source!=='fixed')})),facts:this.store.db.prepare("SELECT f.* FROM facts f WHERE f.source!='city' OR EXISTS(SELECT 1 FROM world_events e WHERE e.discovered=1 AND e.actor_id=f.subject_id AND json_extract(e.detail_json,'$.fact')=f.fact)").all(),summaries:this.store.db.prepare('SELECT * FROM summaries ORDER BY id DESC LIMIT 30').all(),ledger:this.store.db.prepare('SELECT * FROM ledger ORDER BY id DESC LIMIT 500').all().reverse().map(row=>({...row,day:row.happened_day})),needs:this.world.discovered(),relations:[...this.store.db.prepare('SELECT * FROM player_relations').all().map(r=>({...r,from_id:'player',to_id:r.npc_id,type:'personal'}))],pitch_sessions:this.store.db.prepare("SELECT * FROM pitch_sessions WHERE status='open'").all().map(p=>({...p,status:'active'})),timeouts_used:this.store.db.prepare("SELECT timeouts_used FROM pitch_sessions WHERE status='open' ORDER BY rowid DESC LIMIT 1").get()?.timeouts_used,financials:{...this.economy.financials(),next_due:this.nextDue()},ventures:this.store.db.prepare('SELECT id FROM ventures').all().map(v=>this.ventures.get(v.id)),memories:this.store.db.prepare('SELECT * FROM memories').all(),player_relations:this.store.db.prepare('SELECT * FROM player_relations').all(),learning_log:[...this.learning.clientLog(),...this.learning.vocabulary().map(word=>({...word,kind:'vocabulary',content_json:JSON.stringify({...word,kind:'vocabulary'})}))],vocabulary:this.learning.vocabulary(),turns:this.store.db.prepare('SELECT * FROM turns ORDER BY id DESC LIMIT 40').all().reverse().map(t=>({...t,can_rollback:t.route==='gm'&&!!this.store.db.prepare('SELECT 1 FROM turn_checkpoints WHERE turn_id=?').get(t.id),response:JSON.parse(t.response_json)})),skills:s.skills,thinking_holes:s.thinking_holes,pitch:this.store.db.prepare("SELECT * FROM pitch_sessions WHERE status='open' ORDER BY rowid DESC LIMIT 1").get()||null},deals:s.deals.map(d=>this.contracts.getDeal(d.id)),people:s.entities.filter(e=>e.kind==='npc').map(e=>this.people.profile(e.id)),map:s.entities.filter(e=>e.kind==='place'),ventures:this.store.db.prepare('SELECT id FROM ventures').all().map(v=>this.ventures.get(v.id)),learning:this.learning.status(),milestones:this.store.db.prepare('SELECT * FROM milestone_records ORDER BY achieved_day').all(),settings:this.settings(),opportunities:this.store.db.prepare("SELECT o.* FROM opportunities o JOIN world_events e ON e.id=json_extract(o.detail_json,'$.event_id') WHERE o.status='open' AND e.discovered=1 ORDER BY o.day").all(),discovered_needs:this.world.discovered()};}
  // One complete public snapshot, without duplicate JSON representations or unused profile copies.
  reconcile(){
    const d=this.dashboard();
    const {people,map,discovered_needs,ventures,deals,...rest}=d;
    const state={...rest.state,deals,ventures:ventures.map(v=>({...v,metrics:this.ventures.metrics(v.id)})),
      settings:d.settings,report:this.learning.weeklyReport(rest.state.day)};
    const compact=value=>{
      if(Array.isArray(value))return value.map(compact);
      if(!value || typeof value!=='object')return value;
      return Object.fromEntries(Object.entries(value).filter(([k])=>
        !((k==='response_json'&&value.response) || (k==='immutable_json'&&value.immutable) || (k==='mutable_json'&&value.mutable))
      ).map(([k,v])=>[k,compact(v)]));
    };
    return compact(this.publicResponse({...rest,state,reconciled:true}));
  }
  publicResponse(value){
    if(Array.isArray(value))return value.map(v=>this.publicResponse(v));
    if(!value||typeof value!=='object')return value;
    if(value.kind==='npc'&&(value.immutable||value.immutable_json)&&value.id&&this.store.db.prepare("SELECT 1 FROM entities WHERE id=? AND kind='npc'").get(value.id))return this.clientEntity(value);
    return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,this.publicResponse(v)]));
  }
  clientEntity(e){
    if(e.kind!=='npc')return e;
    const p=this.people.profile(e.id);
    return {id:e.id,kind:'npc',name:e.name,source:e.source,public_profile:p.public_profile,note:p.note,language:(e.immutable||JSON.parse(e.immutable_json)).language,tiger:!!(e.immutable||JSON.parse(e.immutable_json)).tiger};
  }
  nextDue(){const due=[...this.store.state().loans.map(l=>({day:l.due_day,amount:l.amount_due,lender_id:l.lender_id})),...this.store.db.prepare("SELECT COALESCE(next_due_day,due_day) day,amount,deal_id FROM deal_obligations WHERE state='open' AND COALESCE(next_due_day,due_day) IS NOT NULL").all()];return due.sort((a,b)=>a.day-b.day)[0]||null;}
  settings(){return Object.fromEntries(this.store.db.prepare('SELECT * FROM settings').all().map(x=>[x.key,JSON.parse(x.value_json)]));}
  updateSettings(values){invariant(object(values),'settings object required');const allowed=new Set(['action_suggestions','auto_review','english_correction','english_difficulty','reflection_enabled']);for(const [k,v] of Object.entries(values)){invariant(allowed.has(k),'unknown setting');invariant(k==='english_difficulty'?['adaptive','beginner','intermediate','advanced'].includes(v):typeof v==='boolean','invalid setting value');this.store.db.prepare('INSERT INTO settings(key,value_json) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json').run(k,JSON.stringify(v));}return this.settings();}
}
