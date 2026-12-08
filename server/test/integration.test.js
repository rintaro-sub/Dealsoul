import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { IncomingMessage, ServerResponse } from 'node:http';
import { PassThrough } from 'node:stream';
import { GameStore } from '../src/db.js';
import { createServer } from '../src/http.js';
import { LlmUnavailable } from '../src/llm.js';
import { rng } from '../src/engine.js';

const base=()=>({narration:'港の風が吹く。',dialogue:[],actions:[],new_entities:[],new_facts:[],new_memories:[],checks:[],time_cost:0,mode_change:null});
const line=(id,text,lang='ja')=>({speaker_id:id,lang,text});
const criteria=['fit','numeric_basis','risk_preparation','rebuttal_response','track_record'];
const product={name:'Ledger',model:'sale',price:50,spec:{purpose:'Sum entries',user:'Clerk',input:'Entries',output:'Totals',magic_stones_per_use:0}};
async function fixture(t){
 const dir=mkdtempSync(path.join(tmpdir(),'dealsoul-integration-')),store=new GameStore(path.join(dir,'game.sqlite'));
 const calls={gm:[],world:[],mina:[],tiger:[],daily:[]};let gm=()=>base(),mina=()=>({speech:'お兄ちゃん、根拠は何？',learning_items:[],skill_updates:[],hole_updates:[]}),tiger=()=>({text:'What evidence supports your price?'}),world;
 const llm={};for(const kind of Object.keys(calls))llm[kind]=async args=>{calls[kind].push(args);if(kind==='gm')return gm(args);if(kind==='mina')return mina(args);if(kind==='tiger')return tiger(args);if(kind==='world')return world(args);return {events:[{kind:'daily',actor_id:'tina',location_id:'port',public_hint:'Dock schedules changed.',fact:'Tina heard dock schedules changed on day '+args.state.day}]};};
 const server=createServer(store,{llm});const origin='http://in-process';
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
 async function raw(p,body,method=body===undefined?'GET':'POST'){
   const req=new IncomingMessage(new PassThrough());req.method=method;req.url='/api'+p;req.headers={'content-type':Buffer.isBuffer(body)?'application/octet-stream':'application/json'};
   const socket=new PassThrough(),chunks=[];socket.on('data',c=>chunks.push(c));const res=new ServerResponse(req);res.assignSocket(socket);
   const done=once(res,'finish');server.emit('request',req,res);if(body!==undefined)req.push(Buffer.isBuffer(body)?body:Buffer.from(JSON.stringify(body)));req.push(null);await done;
   const bytes=Buffer.concat(chunks),boundary=bytes.indexOf('\r\n\r\n');const wireHeaders=Object.fromEntries(bytes.subarray(0,boundary).toString().split('\r\n').slice(1).filter(line=>line.includes(':')).map(line=>{const at=line.indexOf(':');return [line.slice(0,at).toLowerCase(),line.slice(at+1).trim()];}));return {status:res.statusCode,headers:{...res.getHeaders(),...wireHeaders},body:bytes.subarray(boundary+4)};
 }
 async function request(p,body,method){const r=await raw(p,body,method);return {status:r.status,...JSON.parse(r.body.toString())};}

 return {store,calls,origin,request,raw,setGm:f=>gm=f,setMina:f=>mina=f,setTiger:f=>tiger=f,setWorld:f=>world=f,turn:input=>request('/turns',{input}),action:async(actions,input='行動する',extra={})=>{gm=()=>({...base(),actions,...extra});return request('/turns',{input});}};
}

test('AC01 HTTP dispatch: persisted voice, promise and memories enter GM context days later',async t=>{
 const f=await fixture(t);await f.action([{type:'promise',npc_id:'tina',reason:'Return the red book'}]);
 for(let i=0;i<3;i++)await f.action([],'待つ',{time_cost:4});
 f.setGm(({state})=>{assert.match(state.entities.find(e=>e.id==='tina').immutable.voice,/気さく/);assert.ok(state.memories.some(m=>m.text.includes('red book')));return {...base(),dialogue:[line('tina','あの赤い本、覚えているよ。')]};});
 const r=await f.turn('ティナに再会する');assert.equal(r.dialogue[0].speaker_id,'tina');assert.equal(r.state.day,4);
});
test('AC02 HTTP dispatch: overspending and multi-action failure roll back, cash always equals ledger',async t=>{
 const f=await fixture(t),r=await f.action([{type:'receive',sender_id:'tina',amount:10,reason:'Work'},{type:'buy',item_id:'magic_board',item_name:'Board',quantity:1,unit_price:2000,counterparty_id:'tina'}]);
 assert.equal(r.warnings[0],'gm_output_rejected');assert.equal(r.state.cash,340);
 const ok=await f.action([{type:'buy',item_id:'black_bread',item_name:'Bread',quantity:2,unit_price:2,counterparty_id:'tina'}]);assert.equal(ok.state.cash,336);assert.equal(f.store.cash(),336);
 assert.equal(f.store.db.prepare('SELECT COUNT(*) n FROM (SELECT tx_id FROM ledger GROUP BY tx_id HAVING SUM(debit)<>SUM(credit))').get().n,0);
});
test('AC03 HTTP dispatch: Albion refuses Japanese; Japanese output regenerates then rejects',async t=>{
 const f=await fixture(t);f.setGm(()=>({...base(),dialogue:[line('mary_stone','日本語','en')]}));let r=await f.turn('メアリー、こんにちは');assert.equal(r.warnings[0],'gm_output_rejected');assert.equal(f.calls.gm.length,2);
 f.setGm(()=>({...base(),dialogue:[line('mary_stone',"I do not understand Japanese.",'en')]}));r=await f.turn('メアリー、こんにちは');assert.match(r.dialogue[0].text,/do not understand/);assert.equal(r.automatic[0].route,'mina');
});
test('AC04 HTTP dispatch free text can create and run a venture and repay debt without Tigers',async t=>{
 const f=await fixture(t);let r=await f.action([{type:'create_venture',...product}],'帳簿サービスを設計する');const v=r.state.ventures[0].id;
 await f.action([{type:'update_venture',venture_id:v,operation:'prototype',material_cost:10,development_days:1}],'試作する');
 await f.action([{type:'update_venture',venture_id:v,operation:'launch',capacity:10}],'開業する');
 await f.action([{type:'receive',sender_id:'tina',amount:12000,reason:'Completed paid commission'}],'仕事の報酬を受け取る');
 r=await f.action([{type:'repay',loan_id:'loan_initial_volk'}],'ヴォルクに返済する');assert.equal(r.state.loans.length,0);assert.equal(r.state.ventures[0].status,'operating');assert.equal(f.calls.tiger.length,0);assert.equal(r.state.cash,830);
});
test('AC05 HTTP dispatch: thirty chatter turns stay social, six exchanges are free',async t=>{
 const f=await fixture(t);f.setGm(()=>({...base(),dialogue:[line('tina','海風が気持ちいいね。')]}));
 for(let i=0;i<30;i++){const r=await f.turn('ティナと天気の雑談');assert.equal(r.state.cash,340);assert.equal(r.actions.length,0);if(i===5)assert.equal(r.state.slot,0);}
 assert.equal(f.store.state().day,7);assert.equal(f.calls.tiger.length,0);
 const r=await f.action([{type:'receive',sender_id:'tina',amount:100,reason:'Unasked business'}],'ティナと雑談');assert.equal(r.warnings[0],'gm_output_rejected');
});
function generated(name,owner){return {district_id:'port',shop_type:'eatery',name,owner:{public_profile:{species:'人間',apparent_age:'中年ほど',appearance:'短い髪。',attire:'前掛け。',first_impression:'忙しそう。'},id:owner,name:owner,species:'Human',age:40,role:'Cook',address:'Port',voice:'Brisk',catchphrase:'Fresh today',goal:'Feed sailors',language:'ja',personality:{pride:5,greed:5,loyalty:5,envy:2,risk:3,warmth:6},values:['Fresh food'],avoided:'Waste',knowledge_scope:'Port kitchens'},prices:{tavern_meal:8},hours:'Morning to evening',customers:'Sailors',needs:[{pain:'Queues at noon',alternative:'Paper tickets',people:100,frequency:1,max_price:30}],relationships:[{to_id:'tina',type:'friend',strength:30}]};}
test('AC06 HTTP dispatch: free-text recommendation generates once, biased recommendations retain owners/prices',async t=>{
 const f=await fixture(t);f.setWorld(({request})=>generated(request.keyword,request.keyword==='飯屋A'?'cook_a':'cook_b'));
 f.setGm(({input,state})=>{const name=input.includes('ティナ')?'飯屋A':'飯屋B',shop=state.entities.find(e=>e.name===name);if(!shop)return {...base(),world_request:{district_id:'port',shop_type:'eatery',keyword:name}};return {...base(),dialogue:[line(input.includes('ティナ')?'tina':'glad_ironheart',name+'がおすすめだ。')],new_facts:[{subject_id:shop.id,fact:'Recommended '+name}]};});
 await f.turn('ティナ、おすすめの飯屋ある？');await f.turn('グラッド、おすすめの飯屋ある？');assert.equal(f.calls.world.length,2);
 await f.action([],'休む',{time_cost:4});f.setGm(({state})=>{const shop=state.entities.find(e=>e.name==='飯屋A');return {...base(),actions:[{type:'move',location_id:shop.id}]};});
 const r=await f.turn('翌日飯屋Aへ行く');const shop=r.state.entities.find(e=>e.name==='飯屋A');assert.equal(shop.immutable.owner_id,'cook_a');assert.equal(shop.immutable.prices.tavern_meal,8);assert.equal(f.calls.world.length,2);
 const known=await f.request('/world/generate',{district_id:'port',shop_type:'eatery',keyword:'飯屋A'});assert.equal(known.id,shop.id);assert.equal(f.calls.world.length,2);
 assert.equal((await f.request('/needs?gm=1')).needs.length,0);
});
test('AC07 HTTP dispatch: SaaS proposal needs an actual voiced stakeholder objection',async t=>{
 const f=await fixture(t);f.setGm(()=>({...base(),dialogue:[line('glad_ironheart','素晴らしい、賛成だ。')]}));let r=await f.turn('ギルドに術式の月額貸しを提案する');assert.equal(r.warnings[0],'gm_output_rejected');
 r=await f.action([],'ギルドに術式の月額貸しを提案する',{dialogue:[line('glad_ironheart','壊れたら誰が責任を取る？')],proposal_review:{npc_id:'glad_ironheart',objection:'壊れたら誰が責任を取る？',concession_quote:null}});assert.equal(r.warnings,undefined);
});
test('AC08 HTTP dispatch: enthusiasm cannot justify concessions, cited trial data can',async t=>{
 const f=await fixture(t);const response=quote=>({dialogue:[line('glad_ironheart','値段の根拠は？試用の件だけは認めよう。')],proposal_review:{npc_id:'glad_ironheart',objection:'値段の根拠は？',concession_quote:quote}});
 let r=await f.action([],'提案します、熱意なら負けない',response('熱意なら負けない'));assert.equal(r.warnings[0],'gm_output_rejected');
 r=await f.action([{type:'relation_delta',npc_id:'glad_ironheart',respect:2,reason:'Trial evidence'}],'提案します、試用で10件の入力ミスが減った',response('試用で10件の入力ミスが減った'));assert.equal(r.warnings,undefined);assert.equal((await f.request('/people/glad_ironheart')).relation.respect,2);
});
test('AC09 HTTP dispatch: a product with no need gets zero sales and a concrete reason',async t=>{
 const f=await fixture(t);let r=await f.action([{type:'create_venture',...product}]);const v=r.state.ventures[0].id;await f.action([{type:'update_venture',venture_id:v,operation:'launch',capacity:20,awareness:1}]);r=await f.action([],'待つ',{time_cost:4});
 assert.equal(f.store.cash(),340);const summary=JSON.parse(f.store.db.prepare("SELECT text FROM summaries WHERE kind='daily_full'").get().text);assert.equal(summary.ventures[0].revenue,0);assert.match(summary.ventures[0].reason,/No observed customer need/);
});
async function draft(f,schedule=[],extra={}){const r=await f.action([{type:'propose_deal',counterparty_id:'tina',terms:{title:'Delivery',obligations:{tina:'Deliver bread',player:'Receive bread'},obligation_schedule:schedule,...extra}}]);assert.equal(r.warnings,undefined);return r.state.deal_drafts.at(-1);}
test('AC10 HTTP dispatch: free-text no-deadline Deal remains open and never breaches',async t=>{
 const f=await fixture(t),d=await draft(f,[{kind:'deliver',obligor_id:'tina',obligee_id:'player',item_id:'black_bread',quantity:1,due_day:null,description:'Someday'}]);const r=await f.request(`/deals/${d.id}/seal`,{confirmation:'Deal'});assert.equal(r.status,201);
 for(let i=0;i<3;i++)await f.action([],'待つ',{time_cost:4});const deals=(await f.request('/deals')).deals;assert.equal(deals.find(x=>x.id===r.deal.id).obligations[0].state,'open');assert.equal(f.store.state().breach_until,0);
});
test('AC11 HTTP dispatch: immutable Deal, explicit seal, automatic penalty and breach',async t=>{
 const f=await fixture(t),d=await draft(f,[{kind:'deliver',obligor_id:'player',obligee_id:'tina',item_id:'magic_board',quantity:1,due_day:2,description:'Deliver board'}],{default:{penalty_amount:50}});
 assert.equal((await f.action([{type:'seal_deal',draft_id:d.id}],'Dealと言う')).warnings[0],'gm_output_rejected');
 const r=await f.request(`/deals/${d.id}/seal`,{confirmation:'Deal'});assert.equal(r.status,201);assert.throws(()=>f.store.db.prepare('UPDATE deals SET terms_json=? WHERE id=?').run('{}',r.deal.id),/immutable/);
 await f.action([],'待つ',{time_cost:4});assert.equal(f.store.cash(),290);assert.ok(f.store.state().breach_until>2);
 assert.equal((await f.request(`/deals/${d.id}/seal`,{confirmation:'Deal'})).status,400);
});
test('AC12 HTTP dispatch: omitted specification generates an incident during operation',async t=>{
 const f=await fixture(t);let r=await f.action([{type:'create_venture',...product}]);const v=r.state.ventures[0].id;await f.action([{type:'update_venture',venture_id:v,operation:'launch',capacity:10}]);
 let incidentDay=2;while(rng(`${incidentDay}:${v}:operations`)()>=0.045)incidentDay++;
 for(let d=2;d<=incidentDay;d++)await f.action([],'待つ',{time_cost:4});assert.ok((await f.request(`/ventures/${v}`)).incidents.some(i=>i.kind==='specification_hole'));
});
test('AC13 HTTP dispatch: public insult affects subsequent terms and remembered response',async t=>{
 const f=await fixture(t);await f.action([{type:'relation_delta',npc_id:'bordeaux',grudge:5,respect:-5,reason:'Publicly mocked his craft and demanded a discount'}],'職人を人前で値切る');await f.action([],'待つ',{time_cost:4});
 f.setGm(({state})=>{assert.ok(state.memories.some(m=>m.npc_id==='bordeaux'&&m.text.includes('Publicly')));const r=state.player_relations.find(x=>x.npc_id==='bordeaux');return {...base(),dialogue:[line('bordeaux','人前で腕を侮辱した件は忘れていない。銅200だ。')],actions:[{type:'propose_deal',counterparty_id:'bordeaux',terms:{title:'Work',obligations:{player:`Pay ${r.grudge?200:100}`,bordeaux:'Repair'},payment:r.grudge?200:100}}]};});
 const r=await f.turn('ボルドーに修理を頼む');assert.equal(r.state.deal_drafts.at(-1).terms.payment,200);assert.match(r.dialogue[0].text,/忘れていない/);
});
test('AC14 HTTP dispatch: automatic Mina grading persists repeated weakness and report',async t=>{
 const f=await fixture(t);f.setMina(()=>({speech:'数字の根拠を出してね。',learning_items:[{kind:'reflection',text:'No numbers supplied'}],skill_updates:[{domain:'交渉',level:1,evidence:'Omitted price evidence'}],hole_updates:[{key:'no_numbers',evidence:'No quantified basis'}]}));
 for(let i=0;i<3;i++)await f.action([{type:'end_scene'}],'商談を終える');assert.equal((await f.request('/learning/report')).holes[0].occurrences,3);
 f.setGm(({state})=>{assert.equal(state.thinking_holes[0].key,'no_numbers');return {...base(),dialogue:[line('glad_ironheart','また数字がないぞ。いくらなのだ？')],proposal_review:{npc_id:'glad_ironheart',objection:'いくらなのだ？',concession_quote:null}};});const r=await f.turn('月額貸しを提案する');assert.match(r.dialogue[0].text,/数字/);
});
test('AC15 HTTP dispatch: waiting three days runs autonomous GM, graph rumors and hidden events',async t=>{
 const f=await fixture(t);await f.request('/people/link',{from_id:'tina',to_id:'bordeaux',type:'friend',strength:30});await f.request('/people/link',{from_id:'bordeaux',to_id:'volk',type:'friend',strength:30});
 for(let i=0;i<3;i++)await f.action([],'何もせず待つ',{time_cost:4});assert.equal(f.calls.daily.length,3);assert.ok(f.store.db.prepare('SELECT COUNT(*) n FROM world_events').get().n>=6);assert.equal((await f.request('/world/events')).events.length,0);
 assert.ok(f.store.db.prepare("SELECT 1 FROM rumors WHERE to_id='volk' AND hops=2").get());await f.request('/discoveries',{npc_id:'tina',evidence:'Ask about port rumors'});assert.ok((await f.request('/world/events')).events.length>0);
});
test('AC16 HTTP dispatch: Mina has no hidden needs; failure does not block GM',async t=>{
 const f=await fixture(t);f.setMina(({state})=>{assert.equal(state.needs,undefined);assert.deepEqual(state.discovered_needs,[]);return {speech:'まだ分からない、調べに行こう。',learning_items:[],skill_updates:[],hole_updates:[]};});assert.match((await f.turn('ミナ、未知の人物について教えて')).speech,/まだ分からない/);
 f.setMina(()=>{throw new LlmUnavailable('offline');});assert.equal((await f.turn('ミナ、教えて')).warnings[0],'mina_unavailable');const r=await f.action([{type:'buy',item_id:'black_bread',item_name:'Bread',quantity:1,unit_price:2,counterparty_id:'tina'}]);assert.equal(r.state.cash,338);
});

test('Tiger orchestration: free text, two Mina timeouts, three exchanges, cited scores and sealed investment',async t=>{
 const f=await fixture(t);f.setTiger(({pitch,transcript})=>({text:'Who pays, and under what exact terms?',...(pitch.exchanges===3?{scores:criteria.map(criterion=>({criterion,score:4,quote:transcript[0],reason:'Exact plan evidence'})),investment:{amount:1000,equity_percent:10,terms:'Monthly accounts and capped liability'}}:{})}));
 let r=await f.action([{type:'start_pitch',tiger_id:'edward_hargrave',plan:'A 100 copper pilot with 10 customers.'}],'虎との面談を申し込む');assert.equal(r.automatic[0].route,'tiger');assert.equal(f.calls.tiger.length,1);
 assert.match((await f.turn('ミナ、答えを教えて')).speech,/終わって/);await f.turn('タイム');await f.turn('タイム');assert.match((await f.turn('タイム')).speech,/もう使えない/);assert.equal(f.store.db.prepare('SELECT timeouts_used FROM pitch_sessions').get().timeouts_used,2);
 await f.turn('Customers pay 100 copper after a pilot.');await f.turn('A 30 copper reserve covers downtime.');r=await f.turn('Trial results showed 10 returning customers.');assert.equal(r.judgment.result,'invest');assert.equal(r.judgment.total,20);const d=r.judgment.draft;assert.equal(f.store.cash(),340);
 const sealed=await f.request(`/deals/${d.id}/seal`,{confirmation:'Deal'});assert.equal(sealed.deal.language,'en');assert.equal(f.store.cash(),1340);assert.equal(f.calls.tiger.length,4);assert.ok(f.calls.tiger.every(c=>c.persona.id==='edward_hargrave'));assert.equal((await f.request('/pitches',{tiger_id:'edward_hargrave',plan:'A 100 copper pilot with 10 customers.'})).status,400);
});
test('Tiger validation rejects invented transcript citations, duplicate criteria, over-limit offers and ledger contradictions',async t=>{
 const f=await fixture(t);let p=(await f.request('/pitches',{tiger_id:'garan_vest',plan:'Cash is 999 copper; ask 100.'})).pitch;
 f.setTiger(({pitch})=>({text:'で、いくら儲かる？',...(pitch.exchanges===3?{scores:criteria.map(criterion=>({criterion,score:5,quote:'invented proof',reason:'Bad'})),investment:{amount:1000,equity_percent:10,terms:'Scale'}}:{})}));
 await f.turn('First 10');await f.turn('Second 20');let r=await f.turn('Third 30');assert.equal(r.warnings[0],'tiger_unavailable_or_rejected');assert.equal(f.store.db.prepare('SELECT COUNT(*) n FROM pitch_scores').get().n,0);
 f.setTiger(({transcript})=>({text:'で、いくら儲かる？',scores:criteria.map(()=>({criterion:'fit',score:5,quote:transcript[0],reason:'Duplicate'})),investment:{amount:1000,equity_percent:10,terms:'Scale'}}));r=await f.turn('Third 30');assert.equal(r.warnings[0],'tiger_unavailable_or_rejected');assert.equal(f.store.db.prepare('SELECT COUNT(*) n FROM pitch_scores').get().n,0);
 f.setTiger(({transcript})=>({text:'で、いくら儲かる？',scores:criteria.map(criterion=>({criterion,score:5,quote:transcript[0],reason:'Evidence'})),investment:{amount:999999,equity_percent:10,terms:'Scale'}}));r=await f.turn('Third 30');assert.equal(r.warnings[0],'tiger_unavailable_or_rejected');assert.equal(f.store.db.prepare('SELECT COUNT(*) n FROM pitch_scores').get().n,0);
 f.setTiger(({transcript})=>({text:'で、いくら儲かる？',scores:criteria.map(criterion=>({criterion,score:5,quote:transcript[0],reason:'Evidence'})),investment:{amount:1000,equity_percent:10,terms:'Scale'}}));r=await f.turn('Third 30');assert.equal(r.judgment.pitch.scores.find(s=>s.criterion==='numeric_basis').score,0);
 assert.equal((await f.request(`/pitches/${p.id}/score`,{scores:[],quote_log:['fake']})).status,400);
});
test('All basic GM actions use domain transactions, including inventory, craft, gifts, employment, discovery and borrowing',async t=>{
 const f=await fixture(t);let r=await f.action([{type:'inventory_adjust',item_id:'wood',item_name:'Wood',quantity_delta:3,unit_cost:2,reason:'Salvaged timber'},{type:'craft',materials:[{item_id:'wood',quantity:2}],item_id:'toy',item_name:'Toy',quantity:1,unit_cost:4,reason:'Carved timber'},{type:'gift',npc_id:'tina',item_id:'toy',quantity:1,reason:'Birthday'}]);assert.equal(r.warnings,undefined, f.calls.gm.at(-1).validationError);assert.equal(r.state.inventory.find(i=>i.item_id==='wood').quantity,1);
 r=await f.action([{type:'hire',npc_id:'tina',role:'Clerk',wage:80}]);assert.equal(r.warnings,undefined);const staff=(await f.request('/staff')).staff[0];await f.action([{type:'fire',staff_id:staff.id,reason:'Mutual separation'}]);assert.equal((await f.request('/staff')).staff[0].active,0);
 r=await f.action([{type:'borrow',lender_id:'volk',principal:1000,rate_per_30_days:0.05,due_day:31,collateral:['old_cart']}]);const d=r.state.deal_drafts.at(-1);assert.equal(f.store.cash(),340);await f.request(`/deals/${d.id}/seal`,{confirmation:'Deal'});assert.equal(f.store.cash(),1340);assert.equal(f.store.state().loans.length,2);
 r=await f.action([{type:'rent',landlord_id:'tina',location_id:'harbor_lamp',daily_rent:5}]);assert.ok(r.state.deal_drafts.some(d=>d.terms.occupancy==='harbor_lamp'));
 const n=(await f.request('/needs',{holder_id:'tina',location_id:'port',pain:'Queues',alternative:'Paper',people:100,frequency:30,max_price:100})).need;
 r=await f.action([{type:'reveal_need',need_id:n.id,evidence:'Observed queues and asked payer'}]);assert.equal(r.warnings,undefined);assert.equal((await f.request('/needs')).needs[0].pain,'Queues');
});
test('Mina corrections, reviews, hole closure and vocabulary persist, malformed updates roll back',async t=>{
 const f=await fixture(t);f.setMina(()=>({speech:'お兄ちゃん、条件を明確にしよう。',learning_items:[{kind:'english_correction',original:'He pay',correction:'He pays',reason:'Third person',natural:'He will pay',expressions:['pay by','liable for','subject to']},{kind:'review',domain:'ビジネス英語',prompt:'Who pays?',answer:'The buyer',interval:1}],skill_updates:[{domain:'ビジネス英語',level:1,evidence:'Agreement grammar'}],hole_updates:[{key:'no_numbers',evidence:'No price'}]}));
 await f.action([],'英語で話す',{dialogue:[line('mary_stone','Who pays?','en')]});let learning=await f.request('/learning');assert.ok(learning.learning_log.some(l=>JSON.parse(l.content_json).kind==='english_correction'));assert.equal(learning.reviews.length,1);
 const word=await f.request('/vocabulary',{term:'liable',context:'liable for damages',note:'責任がある'});assert.equal(word.status,201);assert.equal((await f.request('/vocabulary')).vocabulary[0].term,'liable');
 f.setMina(()=>({speech:'よくなった。',learning_items:[],skill_updates:[],hole_updates:[{key:'no_numbers',evidence:'Used actual cash',demonstrated:true}]}));for(let i=0;i<3;i++)await f.turn('ミナ、振り返り');assert.equal((await f.request('/learning')).holes[0].closed,1);
 f.setMina(()=>({speech:'Invalid update',learning_items:[],skill_updates:[{domain:'交渉',level:4,evidence:'valid'},{domain:'unknown',level:4,evidence:'invalid'}],hole_updates:[]}));assert.equal((await f.turn('ミナ、確認')).warnings[0],'mina_output_rejected');assert.equal(f.store.state().skills.find(s=>s.domain==='交渉').level,0);
});
test('Daily close records wage arrears, spoilage, magic costs and cash shortage',async t=>{
 const f=await fixture(t);await f.action([{type:'hire',npc_id:'tina',role:'Clerk',wage:1000},{type:'inventory_adjust',item_id:'fish',item_name:'Fish',quantity_delta:2,unit_cost:3,reason:'Catch',metadata:{expires_day:2}}]);
 let r=await f.action([{type:'create_venture',...product,spec:{...product.spec,magic_stones_per_use:100}}]);const v=r.state.ventures[0].id;
 const n=(await f.request('/needs',{holder_id:'tina',location_id:'port',pain:'Slow books',alternative:'Paper',people:100,frequency:30,max_price:100})).need;
 await f.action([{type:'update_venture',venture_id:v,operation:'attach_need',need_id:n.id},{type:'update_venture',venture_id:v,operation:'fit',fit:1,reason:'Totals address slow books'},{type:'update_venture',venture_id:v,operation:'launch',capacity:10,awareness:1}]);
 await f.action([],'待つ',{time_cost:4});assert.ok(f.store.cash()<0);assert.equal(f.store.db.prepare("SELECT quantity FROM inventory WHERE item_id='fish'").get().quantity,0);assert.ok(f.store.db.prepare("SELECT 1 FROM world_events WHERE kind='cash_shortage'").get());assert.ok(f.store.db.prepare("SELECT SUM(credit-debit) n FROM ledger WHERE account='payables'").get().n>0);
});
test('Knowledge scope validation rejects unknown or unrelated referenced subjects',async t=>{
 const f=await fixture(t);let r=await f.action([],'話を聞く',{dialogue:[{...line('tina','銀行の秘密を知っている。'),claim_subject_ids:['celestia_orm']}]});assert.equal(r.warnings[0],'gm_output_rejected');
 r=await f.action([],'話を聞く',{dialogue:[{...line('tina','自分の仕事の話なら。'),claim_subject_ids:['tina']}]});assert.equal(r.warnings,undefined);
});
test('Current client setting aliases, dashboard and conversation APIs expose persisted data',async t=>{
 const f=await fixture(t);const r=await f.request('/turns',{input:'待つ',settings:{suggestions:true,auto_reflection:false,auto_correction:false,english_level:'B2'}});assert.equal(r.status,200);const settings=await f.request('/settings');assert.equal(settings.english_difficulty,'intermediate');assert.equal(settings.reflection_enabled,false);
 const state=(await f.request('/state')).state;for(const key of ['ventures','memories','player_relations','learning_log','vocabulary','turns','pitch'])assert.ok(key in state);assert.equal((await f.request('/conversations')).turns.length,1);assert.ok('next_due' in state.financials);
 await f.request('/new-game',{player_name:'Reset'});assert.equal((await f.action([{type:'buy',item_id:'black_bread',item_name:'Bread',quantity:1,unit_price:2,counterparty_id:'tina'}])).state.cash,338);
});

test('Profitable ventures create competitors whose revenue, costs and cash use the same demand calculation',async t=>{
 const f=await fixture(t);let r=await f.action([{type:'create_venture',...product}]);const v=r.state.ventures[0].id;
 const n=(await f.request('/needs',{holder_id:'tina',location_id:'port',pain:'Slow totals',alternative:'Paper',people:100,frequency:30,max_price:100})).need;
 await f.action([{type:'update_venture',venture_id:v,operation:'attach_need',need_id:n.id},{type:'update_venture',venture_id:v,operation:'fit',fit:1,reason:'Totals address slow totals'},{type:'update_venture',venture_id:v,operation:'launch',capacity:100,awareness:1}]);
 for(let i=0;i<6;i++)await f.action([],'待つ',{time_cost:4});const competitor=f.store.db.prepare('SELECT * FROM competitors WHERE venture_id=?').get(v);assert.ok(competitor.revenue>0);assert.equal(competitor.cash,10000+competitor.revenue-competitor.expenses);assert.ok(f.store.db.prepare("SELECT 1 FROM world_events WHERE kind='competitor_entry'").get());
});
test('Recurring Deals respect end dates and unpaid penalties require clearance',async t=>{
 const f=await fixture(t);const d=await draft(f,[{kind:'pay',obligor_id:'player',obligee_id:'tina',amount:10,due_day:2,recurring_days:1,end_day:3,description:'Two daily payments'}]);await f.request(`/deals/${d.id}/seal`,{confirmation:'Deal'});
 for(let i=0;i<3;i++)await f.action([],'待つ',{time_cost:4});assert.equal(f.store.cash(),320);
 const b=await draft(f,[{kind:'deliver',obligor_id:'player',obligee_id:'tina',item_id:'missing',quantity:1,due_day:5,description:'Missing delivery'}],{default:{penalty_amount:500},collateral:[]});await f.request(`/deals/${b.id}/seal`,{confirmation:'Deal'});await f.action([],'待つ',{time_cost:4});assert.equal(f.store.cash(),0);assert.equal(f.store.db.prepare('SELECT amount FROM breach_debts').get().amount,180);assert.equal((await f.request('/deals/clear-breach',{})).status,400);
 await f.action([{type:'receive',sender_id:'tina',amount:180,reason:'Work payment'}]);assert.equal((await f.request('/deals/clear-breach',{})).state.breach_until,0);
});
test('Checks are resolved by code; failed checked actions do not change cash',async t=>{
 const f=await fixture(t);const r=await f.action([{type:'receive',sender_id:'tina',amount:100,reason:'Contingent reward',check_index:0}],'不確かな仕事',{checks:[{description:'Try task',probability:0,reason:'No preparation'}]});assert.equal(r.checks[0].success,false);assert.equal(f.store.cash(),340);
});

test('Expanded SQLite HTTP save/load restores vocabulary, venture, learning and conversation history',async t=>{
 const f=await fixture(t);await f.action([{type:'create_venture',...product},{type:'promise',npc_id:'tina',reason:'Keep the records'}]);await f.request('/vocabulary',{term:'by',context:'pay by Friday',note:'Deadline'});await f.turn('ミナ、相談');const saved=await f.raw('/save');assert.equal(saved.body.subarray(0,16).toString(),'SQLite format 3\0');
 await f.request('/new-game',{player_name:'Other'});assert.equal((await f.request('/vocabulary')).vocabulary.length,0);const loaded=await f.raw('/load',saved.body);assert.equal(loaded.status,200);assert.equal((await f.request('/vocabulary')).vocabulary[0].term,'by');assert.equal((await f.request('/ventures')).ventures.length,1);assert.equal((await f.request('/conversations')).turns.length,2);
 assert.equal((await f.action([{type:'buy',item_id:'black_bread',item_name:'Bread',quantity:1,unit_price:2,counterparty_id:'tina'}])).state.cash,338);
});
test('SSE emits validated narration, automatic reflection and committed dashboard state',async t=>{
 const f=await fixture(t);f.setGm(()=>({...base(),actions:[{type:'end_scene'}]}));const r=await f.raw('/turns?stream=1',{input:'商談を終える'});const body=r.body.toString();assert.match(body,/event: committed/);assert.match(body,/event: automatic/);assert.match(body,/event: state/);assert.match(body,/learning_log/);assert.equal(r.status,200);assert.equal(r.headers['cache-control'],'no-store');const final=JSON.parse(body.split('event: state\ndata: ')[1].split('\n\n')[0]);assert.equal(final.reconciled,true);assert(final.state.turns.length>=2);assert(final.state.report.period);assert(Array.isArray(final.milestones));assert(final.settings);assert(!JSON.stringify(final).includes('response_json'));
});
test('Initial loan default seizes cart and residence, records labor balance, and gameplay continues',async t=>{
 const f=await fixture(t);f.store.db.prepare('UPDATE game_state SET day=89,slot=3,location_id=\'attic\' WHERE id=1').run();const r=await f.action([],'夜を過ごす',{time_cost:1});assert.equal(r.state.day,90);assert.ok(r.state.breach_until>90);assert.equal(r.state.location_id,'downtown');assert.ok(!r.state.inventory.some(i=>i.item_id==='old_cart'));const event=f.store.db.prepare("SELECT detail_json FROM deal_events WHERE event_type='breach'").get();assert.equal(JSON.parse(event.detail_json).labor_repayment,7500);assert.equal((await f.action([{type:'receive',sender_id:'tina',amount:10,reason:'Paid labor'}])).state.cash,350);
});

test('Service obligations use database performance conditions; unsupported prose stays unresolved',async t=>{
 const f=await fixture(t);const v=(await f.action([{type:'create_venture',...product}])).state.ventures[0].id;
 await f.action([{type:'update_venture',venture_id:v,operation:'launch',capacity:1}]);const d=await draft(f,[{kind:'service',obligor_id:'player',obligee_id:'tina',due_day:2,description:'Operate Ledger',condition:{kind:'venture_operating',venture_id:v}},{kind:'service',obligor_id:'tina',obligee_id:'player',due_day:2,description:'Unmeasurable craftsmanship'}]);const sealed=await f.request(`/deals/${d.id}/seal`,{confirmation:'Deal'});await f.action([],'待つ',{time_cost:4});const deal=(await f.request('/deals')).deals.find(x=>x.id===sealed.deal.id);assert.equal(deal.obligations[0].state,'fulfilled');assert.equal(deal.obligations[1].state,'open');assert.ok(deal.events.some(e=>e.event_type==='unresolved'));assert.equal(f.store.state().breach_until,0);
});

test('Seventh morning automatically records Mina growth report and due reviews stay optional',async t=>{
 const f=await fixture(t);f.store.db.prepare('UPDATE game_state SET day=6,slot=3 WHERE id=1').run();await f.action([],'朝まで休む',{time_cost:1});assert.ok(f.calls.mina.some(c=>c.kind==='growth_report'));assert.ok((await f.request('/learning')).learning_log.some(l=>l.kind==='report'));assert.equal(f.store.state().day,7);
});

test('Daily interest accrues a liability without inflating the fixed loan amount',async t=>{
 const f=await fixture(t);f.store.db.prepare('UPDATE game_state SET day=29,slot=3 WHERE id=1').run();await f.action([],'翌朝まで休む',{time_cost:1});assert.equal(f.store.state().loans[0].amount_due,11500);assert.equal(f.store.db.prepare("SELECT SUM(credit-debit) n FROM ledger WHERE account='loan_interest_payable'").get().n,500);assert.equal(f.store.cash(),340);
});
