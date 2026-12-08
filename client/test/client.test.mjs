import test from 'node:test';
import assert from 'node:assert/strict';
import {readEvents} from '../src/stream.ts';
import {normalize,turn,importSave} from '../src/api.ts';
import {hasBreach,termsOf,nextDeadline} from '../src/model.ts';
import {money} from '../src/types.ts';
import {apiBase} from '../src/urls.ts';

test('API base follows Vite base, normalizes trailing slashes and keeps credentials same-origin',()=>{
 for(const [base,expected] of [
  [undefined,'/api'],['/','/api'],['/dealsoul/','/dealsoul/api'],
  ['/dealsoul','/dealsoul/api'],['/dealsoul///','/dealsoul/api'],
  ['/games/dealsoul/','/games/dealsoul/api'],['./','./api'],['','./api'],
  ['https://cdn.example/games/dealsoul/','/games/dealsoul/api']
 ])assert.equal(apiBase(base),expected);
});
test('Vite serves development at root and builds production under /dealsoul/',async()=>{
 const {default:config}=await import('../vite.config.ts');
 assert.equal(config({command:'serve'}).base,'/');
 assert.equal(config({command:'build'}).base,'/dealsoul/');
 assert.equal(config({command:'serve'}).server.proxy['/api'],'http://127.0.0.1:3000');
});

const state={day:1,cash:340,slot_name:'朝',location_id:'port',entities:[{id:'port',name:'港区',immutable:{description:'港'}},{id:'volk',name:'ヴォルク'}],deals:[{id:'d',state:'sealed',terms:{title:'借入',due_day:90}}],deal_drafts:[{id:'draft',status:'draft',terms:{title:'案',payment:'銅8'}}],skills:[{domain:'会計',level:0}]};
test('server state envelope preserves cash, drafts, entities and skill levels',()=>{
 const s=normalize({state});assert.equal(s.state.cash,340);assert.equal(s.state.location,'港区');assert.equal(s.deals[0].status,'sealed');assert.equal(s.deals[1].status,'proposed');assert.equal(s.skill_map[0].level,0);assert.equal(s.entities[0].description,'港');assert.equal(s.turns,undefined);
 assert.throws(()=>normalize({state:{}}),/不正/);
});
test('missing money never masquerades as zero',()=>{assert.equal(money(null),'未取得');assert.equal(money(undefined),'未取得');assert.equal(money(340),'銀3 銅40');assert.equal(money(0),'銅0');});
test('Deal payment, explicit nulls and top-level language are displayed',()=>{
 const terms=termsOf({language:'en',drafter_id:'player',counterparty_id:'tina',terms:{consideration:null,payment:'8 copper',default:null,extra:'keep'}});
 assert.equal(terms.consideration,'8 copper');assert.equal(terms.default,null);assert.equal(terms.language,'en');assert.equal(terms.extra,'keep');assert.deepEqual(terms.parties,['player','tina']);
});
test('breach expires exactly on the server day boundary; next due includes loans',()=>{
 assert.equal(hasBreach({day:10,breach_until:11}),true);assert.equal(hasBreach({day:11,breach_until:11}),false);
 const s=normalize({state:{...state,financials:{next_due:{day:4,lender_id:'volk'}}}});assert.equal(nextDeadline(s).due,4);assert.equal(nextDeadline(s).title,'ヴォルク 返済');
 s.financials.next_due={day:3,deal_id:'unknown'};assert.equal(nextDeadline(s).title,'Deal の履行');
});
function streamResponse(text){const bytes=new TextEncoder().encode(text);return new Response(new ReadableStream({start(c){for(const b of bytes)c.enqueue(new Uint8Array([b]));c.close();}}),{headers:{'Content-Type':'text/event-stream'}});}
test('SSE handles every byte split, Japanese, CRLF and multiline JSON',async()=>{
 const events=[];await readEvents(streamResponse(': comment\r\nevent: narration\r\ndata: {\r\ndata: "delta":"港の朝"}\r\n\r\nevent: state\r\ndata: {"cash":340}\r\n\r\n'),(e,d)=>events.push([e,d]));assert.deepEqual(events,[['narration',{delta:'港の朝'}],['state',{cash:340}]]);
});
test('SSE propagates callback and malformed payload errors',async()=>{
 await assert.rejects(readEvents(streamResponse('data: broken\n\n'),()=>{}),/不正/);
 await assert.rejects(readEvents(streamResponse('data: {}\n\n'),()=>{throw new SyntaxError('callback');}),/callback/);
});
test('turn posts actual API input, preserves Mina route and server events',async()=>{
 const original=globalThis.fetch;const events=[];
 try{globalThis.fetch=async(url,options)=>{assert.equal(url,'/api/turns?stream=1');const body=JSON.parse(options.body);assert.equal(body.input,'ミナ、相談');assert.equal(body.target,'mina');return streamResponse('event: turn\ndata: {"route":"mina"}\n\nevent: narration\ndata: {"delta":"お兄ちゃん"}\n\nevent: dialogue\ndata: {"dialogue":[]}\n\nevent: state\ndata: {"state":{"day":1,"cash":340}}\n\n');};await turn({input:'ミナ、相談',target:'mina'},new AbortController().signal,(e,d)=>events.push([e,d]));assert.deepEqual(events.map(e=>e[0]),['turn','narration','dialogue','state']);}finally{globalThis.fetch=original;}
});
test('API errors never become successful results',async()=>{
 const original=globalThis.fetch;try{globalThis.fetch=async()=>new Response(JSON.stringify({error:'refused'}),{status:400});await assert.rejects(turn({input:'x'},new AbortController().signal,()=>{}),/refused/);}finally{globalThis.fetch=original;}
});
test('load rejects non-SQLite and oversized files before any request',async()=>{
 await assert.rejects(importSave(new File(['not a database'],'x.sqlite')),/SQLite/);
 await assert.rejects(importSave({size:32*1024*1024+1}),/32 MiB/);
});

test('dashboard envelope, correction aliases and automatic history preserve only supplied data',async()=>{
 const {messagesFrom,learningRows}=await import('../src/model.ts');
 const s=normalize({state:{...state,financials:{income_statement:{net_income:12}},turns:[],needs:[{id:'need',discovered:1}],learning_log:[]},deals:[{id:'sealed',state:'sealed',execution_status:'structured'}],settings:{reflection_enabled:false},learning:{reviews:[{id:'r'}],skills:[]}});
 assert.equal(s.deals[0].execution_status,'structured');assert.equal(s.financials.income_statement.net_income,12);assert.equal(s.settings.reflection_enabled,false);assert.equal(s.reviews[0].id,'r');assert.equal(s.vocabulary,undefined);
 const m=messagesFrom([{id:1,input:'Scene grading internal',response:{automatic:true,speech:'反省'}},{id:2,input:'Hello',response:{dialogue:[{speaker_id:'tina',lang:'en',text:'Hi'}],automatic:[{speech:'添削'}]}}]);
 assert.deepEqual(m.map(x=>x.text),['反省','Hello','Hi','添削']);assert.equal(m[2].lang,'en');
 const rows=learningRows([{kind:'english_correction',content_json:JSON.stringify({correction:'Correct'})},{kind:'vocabulary',id:'w'}],[{id:'w',term:'word'}]);
 assert.equal(rows[0].kind,'correction');assert.equal(rows[0].corrected,'Correct');assert.equal(rows.length,2);
});
test('dashboard fetch enriches server metrics, falls back only for absent endpoints, and reports partial failures',async()=>{
 const {getSnapshot}=await import('../src/api.ts');const original=globalThis.fetch;const calls=[];
 try{
 globalThis.fetch=async url=>{calls.push(url);if(url==='/api/dashboard?compact=1')return Response.json({state:{...state,ventures:[{id:'v'}]}});if(url.endsWith('/metrics'))return Response.json({mrr:200,ltv:null});return Response.json({period:{start:1,end:7}});};
 const s=await getSnapshot();assert.equal(s.ventures[0].metrics.mrr,200);assert.equal(s.ventures[0].metrics.ltv,null);assert.equal(s.report.period.end,7);assert(!calls.includes('/api/state'));
 globalThis.fetch=async url=>url==='/api/dashboard?compact=1'?new Response('',{status:404}):url==='/api/state'?Response.json({state}):new Response('',{status:404});
 assert((await getSnapshot()).gaps.length);
 globalThis.fetch=async()=>new Response('failed',{status:500});await assert.rejects(getSnapshot(),/500/);
 }finally{globalThis.fetch=original;}
});


test('all request types use same-origin cookies and mutation CSRF, with no Authorization',async()=>{
 const api=await import('../src/api.ts');const original=globalThis.fetch;
 const calls=[];
 try {
  globalThis.fetch=async(path,options)=>{
   calls.push([path,options]);assert.equal(options.credentials,'same-origin');assert.equal(options.cache,'no-store');
   const headers=new Headers(options.headers);assert.equal(headers.has('Authorization'),false);
   assert.equal(headers.get('X-Dealsoul-CSRF'),options.method && options.method!=='GET'?'1':null);
   if(path==='/api/session')return Response.json({authenticated:options.method!=='DELETE'});
   if(path.includes('/turns'))return Response.json({state});
   if(path==='/api/save')return new Response('SQLite format 3\0');
   return Response.json({state});
  };
  await api.login(crypto.randomUUID());await api.sessionStatus();await api.get('/state');
  await api.post('/new-game',{player_name:'Test'});await api.putSettings({reflection_enabled:false});await api.deleteWord('one');
  await api.turn({input:'test'},new AbortController().signal,()=>{});
  await api.importSave(new File(['SQLite format 3\0'],'test.sqlite'));
  const previousDocument=globalThis.document;let clicked=false;
  try {globalThis.document={createElement:()=>({click(){clicked=true;}})};await api.downloadSave();assert(clicked);}
  finally{globalThis.document=previousDocument;}
  await api.logout();
  assert.equal(calls.filter(([path,options])=>options.body && path==='/api/session').length,1);
  const upload=calls.find(([path])=>path==='/api/load')[1];assert.equal(new Headers(upload.headers).get('Content-Type'),'application/octet-stream');
 }finally{globalThis.fetch=original;}
});
test('401 on state fallback or optional enrichment rejects the whole snapshot and notifies login',async()=>{
 const api=await import('../src/api.ts');const original=globalThis.fetch;let notifications=0;const unsubscribe=api.onUnauthorized(()=>notifications++);
 try {
  globalThis.fetch=async path=>path==='/api/dashboard?compact=1'?new Response('',{status:404}):new Response('',{status:401});
  await assert.rejects(api.getSnapshot(),api.AuthError);assert.equal(notifications,1);
  globalThis.fetch=async path=>path==='/api/dashboard?compact=1'?Response.json({state}):new Response('',{status:401});
  await assert.rejects(api.getSnapshot(),api.AuthError);assert.equal(notifications,2);
  await assert.rejects(api.login('invalid test input'),api.AuthError);assert.equal(notifications,2);
  globalThis.fetch=async()=>Response.json({error:'CSRF check failed'},{status:403});
  await assert.rejects(api.post('/new-game',{}),/CSRF/);assert.equal(notifications,2);
 }finally{unsubscribe();globalThis.fetch=original;}
});
test('no-auth servers without session endpoints retain normal state access',async()=>{
 const api=await import('../src/api.ts');const original=globalThis.fetch;
 try{globalThis.fetch=async path=>path==='/api/session'?new Response('',{status:404}):Response.json({state});assert.equal(await api.sessionStatus(),undefined);assert.equal((await api.getSnapshot()).state.cash,340);}
 finally{globalThis.fetch=original;}
});

test('draft completion requires the exact submitted edit revision; retention marks deliberate resends',async()=>{
 const {completeDraft}=await import('../src/composer.ts');const sent={text:' hello ',revision:3};
 assert.equal(completeDraft(sent,sent,false).text,'');assert.equal(completeDraft(sent,sent,true).sent,' hello ');
 const edited={text:'new',revision:4};assert.equal(completeDraft(edited,sent,false),edited);
 const retyped={text:' hello ',revision:5};assert.equal(completeDraft(retyped,sent,false),retyped);
});
test('session drafts restore separately by game and recipient, and storage exceptions are harmless',async()=>{
 const {blankDrafts,gameScope,readDrafts,writeDrafts,clearDraftStorage}=await import('../src/composer.ts');
 const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k),key:i=>[...data.keys()][i],get length(){return data.size;}};
 const drafts=blankDrafts();drafts.gm.text='world';drafts.mina.text='private question';
 const scope=gameScope({state:{game_id:'one',player_name:'A'}});assert(writeDrafts(storage,scope,drafts));
 assert.equal(readDrafts(storage,scope).mina.text,'private question');assert.equal(readDrafts(storage,'other').gm.text,'');
 assert.notEqual(scope,gameScope({state:{game_id:'two',player_name:'A'}}));
 const broken={getItem(){throw Error('SecurityError');},setItem(){throw Error('QuotaExceededError');}};
 assert.equal(readDrafts(broken,scope).gm.text,'');assert.equal(writeDrafts(broken,scope,drafts),false);
 clearDraftStorage(storage);assert.equal(data.size,0);
});
test('adventure visuals require real structured evidence and never create ranks or milestones',async()=>{
 const {milestones,adventure}=await import('../src/model.ts');
 assert(milestones({state:{},turns:[{response:{narration:'You hired someone and paid all debt'}}]}).every(m=>!m.unlocked));
 assert.deepEqual(adventure({state:{}}),{slot:-1,skills:[]});
 assert.equal(adventure({state:{slot_name:'夕'},skill_map:[{domain:'会計',level:0},{domain:'unknown'}]}).slot,2);
 const s={state:{},deals:[{status:'proposed',language:'en'}],ventures:[]};assert(milestones(s).every(m=>!m.unlocked));
 s.deals=[{status:'sealed',language:'en'}];assert(milestones(s).find(m=>m.id==='english').unlocked);
 assert(!milestones(s).find(m=>m.id==='debt').unlocked);
 s.deals=[{status:'completed',kind:'loan'}];assert(milestones(s).find(m=>m.id==='debt').unlocked);
});
test('scroll follows only a reader already near the bottom',async()=>{
 const {nearBottom}=await import('../src/composer.ts');assert(nearBottom({scrollHeight:1000,clientHeight:400,scrollTop:599}));assert(!nearBottom({scrollHeight:1000,clientHeight:400,scrollTop:100}));
});

test('reconciled snapshot is fetched once and preserves included report, metrics, milestones and history',async()=>{
 const {getSnapshot}=await import('../src/api.ts');const original=globalThis.fetch;let calls=0;
 try{
  globalThis.fetch=async(url,opts)=>{calls++;assert.equal(url,'/api/dashboard?compact=1');assert.equal(opts.cache,'no-store');return Response.json({reconciled:true,state:{...state,turns:[{id:1,input:'fixture',response:{narration:'saved'}}],ventures:[{id:'v',metrics:{mrr:42}}],report:{period:{end:7}}},milestones:[{id:'m'}],settings:{}});};
  const s=await getSnapshot();assert.equal(calls,1);assert.equal(s.report.period.end,7);assert.equal(s.ventures[0].metrics.mrr,42);assert.equal(s.turns[0].id,1);assert.equal(s.milestones[0].id,'m');
 }finally{globalThis.fetch=original;}
});

test('history exposes replay controls only on direct GM turns with checkpoints',async()=>{
 const {messagesFrom}=await import('../src/model.ts');
 const rows=[{id:1,route:'gm',can_rollback:true,input:'入力',response:{narration:'検証失敗',warnings:['gm_output_rejected']}},{id:2,route:'gm',input:'旧入力',response:{narration:'旧応答'}},{id:3,route:'mina',can_rollback:true,input:'ミナ',response:{speech:'相談'}},{id:4,route:'gm',can_rollback:true,input:'automatic',response:{automatic:true,narration:'自動'}}];
 const messages=messagesFrom(rows);assert.equal(messages.find(m=>m.id==='1-p').canRollback,true);assert.equal(messages.find(m=>m.id==='1-retry').failed,true);assert.equal(messages.find(m=>m.id==='2-p').canRollback,false);assert.equal(messages.find(m=>m.id==='3-p').turnId,undefined);assert(!messages.some(m=>m.id==='4-p'));
});
test('legacy failed turns expose retry without duplicating an existing failure narration',async()=>{
 const {messagesFrom}=await import('../src/model.ts');const base={id:9,route:'gm',input:'再試行したい',can_rollback:true};
 const rows=[{...base,response:{narration:'検証で応答を確定できませんでした。',warnings:['gm_output_rejected']}},{...base,response:{narration:'',warnings:['gm_output_rejected']}}];
 for(const row of rows){const messages=messagesFrom([row]);assert.equal(messages.filter(m=>m.failed).length,1);assert.equal(messages.filter(m=>m.kind==='player').length,1);}
});

test('failed turns are replaced by one compact failure card',async()=>{
 const {messagesFrom}=await import('../src/model.ts');
 for(const narration of ['検証で応答を確定できませんでした。','AIの応答を取得できなかった。','']){
  const messages=messagesFrom([{id:9,route:'gm',input:'再試行',can_rollback:true,response:{narration,warnings:['gm_output_rejected']}}]);
  assert.equal(messages.filter(m=>m.failed).length,1);assert.equal(messages.filter(m=>m.kind==='player').length,1);assert.equal(messages.length,2);
 }
});
