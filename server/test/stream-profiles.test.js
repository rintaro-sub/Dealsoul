import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { IncomingMessage,ServerResponse } from 'node:http';
import { PassThrough } from 'node:stream';
import { once } from 'node:events';
import { GameStore } from '../src/db.js';
import { Game } from '../src/game.js';
import { Services } from '../src/services.js';
import { createServer } from '../src/http.js';
import { saveSnapshot,loadSnapshot } from '../src/persistence.js';
import { stringExtractor,readCompletionStream } from '../src/llm-stream.js';
import { chat,callGm,callMina,LlmUnavailable } from '../src/llm.js';
import { config } from '../src/config.js';
import { ensureEntity } from '../src/schema.js';
import { validateWorldSchema } from '../src/world-schema.js';
const base=()=>({narration:'港に着いた。',dialogue:[],actions:[],new_entities:[],new_facts:[],new_memories:[],checks:[],time_cost:0,mode_change:null});
const profile={species:'人間',apparent_age:'中年ほど',appearance:'短い髪。',attire:'白い前掛け。',first_impression:'忙しそう。',goal:'SHOULD NOT LEAK'};
const generated=()=>({district_id:'port',shop_type:'eatery',name:'石の台所',owner:{id:'cook',name:'料理人カイ',species:'人間',age:40,role:'店主',address:'港',voice:'短く話す',goal:'PRIVATE_GOAL',values:['PRIVATE_VALUE'],avoided:'PRIVATE_AVOID',knowledge_scope:'厨房',catchphrase:'どうぞ',language:'ja',personality:{pride:3,greed:4,loyalty:5,envy:1,risk:2,warmth:6},public_profile:profile},prices:{tavern_meal:8},hours:'昼',customers:'船乗り',needs:[{pain:'行列',alternative:'札',people:20,frequency:1,max_price:8}],relationships:[{to_id:'tina',type:'friend',strength:10}]});
function fixture(t){const dir=mkdtempSync('/tmp/dealsoul-stream-profile-'),store=new GameStore(dir+'/game.sqlite');t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});return store;}
const frame=(delta,finish=null)=>`data: ${JSON.stringify({choices:[{index:0,delta:{content:delta},finish_reason:finish}]})}\r\n\r\n`;
function sse(text,step=1){const bytes=new TextEncoder().encode(text);return new Response(new ReadableStream({start(c){for(let i=0;i<bytes.length;i+=step)c.enqueue(bytes.slice(i,i+step));c.close();}}),{headers:{'content-type':'text/event-stream'}});}
const complete=text=>frame(text)+frame('', 'stop')+'data: [DONE]\r\n\r\n';

test('incremental root string lexer handles escaped keys, quotes, slash, control and split surrogate escapes',()=>{
 for(const field of ['narration','speech']){
  const expected='港 "hello"\\\n\t\b\f\r/😀',raw='{"nested":{"'+field+'":"SECRET"},"other":"'+field+'","'+field.replace('a','\\u0061')+'":'+JSON.stringify(expected).replace('😀','\\ud83d\\ude00')+',"tail":123}';
  const parts=[];const push=stringExtractor(field,s=>parts.push(s));for(const c of raw)push(c);
  assert.equal(parts.join(''),expected);assert(parts.length>5);assert(!parts.includes('SECRET'));
 }
 const unicode=[];stringExtractor('narration',s=>unicode.push(s))('{"narration":"港😀"}');assert.equal(unicode.join(''),'港😀');
 assert.throws(()=>stringExtractor('narration',()=>{})('{"narration":"\\q'),SyntaxError);
 const run=stringExtractor('narration',()=>{});assert.throws(()=>run('{"narration":"\\ud800x'),SyntaxError);
});
test('upstream byte-chunked SSE decodes UTF-8, CRLF, DONE; rejects errors, truncation and non-stream answers',async()=>{
 const parts=[];const raw='{"narration":"港😀"}';assert.equal(await readCompletionStream(sse(': ping\r\n\r\n'+complete(raw)),x=>parts.push(x)),raw);assert.equal(parts.join(''),raw);
 for(const bad of [frame(raw),frame(raw)+frame('','length')+'data: [DONE]\n\n',frame(raw)+'data: [DONE]\n\n','event: error\ndata: {"message":"private provider text"}\n\n','data: {"error":{"message":"private"}}\n\n','data: broken\n\n',complete('')])await assert.rejects(readCompletionStream(sse(bad),()=>{}));
 await assert.rejects(readCompletionStream(Response.json({choices:[]}),()=>{}),/unsupported/);
});
test('chat stream:true emits decoded narration before upstream completes and validates final JSON; nonstream remains compatible',async t=>{
 const old=globalThis.fetch,disabled=config.disableLlm;config.disableLlm=false;t.after(()=>{globalThis.fetch=old;config.disableLlm=disabled;});
 let controller,body;globalThis.fetch=async(_url,o)=>{body=JSON.parse(o.body);return new Response(new ReadableStream({start(c){controller=c;}}),{headers:{'content-type':'text/event-stream'}});};
 const deltas=[],pending=chat({provider:config.gm,messages:[],onNarration:s=>deltas.push(s)});await new Promise(r=>setTimeout(r,0));
 assert.equal(body.stream,true);controller.enqueue(new TextEncoder().encode(frame('{"narration":"早い')));await new Promise(r=>setTimeout(r,0));assert.equal(deltas.join(''),'早い');
 controller.enqueue(new TextEncoder().encode(frame('返答"}')+frame('','stop')+'data: [DONE]\n\n'));controller.close();assert.equal((await pending).narration,'早い返答');
 globalThis.fetch=async()=>sse(complete('{"narration":"partial"'));await assert.rejects(chat({provider:config.gm,messages:[],onNarration:()=>{}}));
 globalThis.fetch=async()=>Response.json({choices:[{message:{content:'{}'}}]});await assert.rejects(chat({provider:config.gm,messages:[],onNarration:()=>{}}),LlmUnavailable);
 globalThis.fetch=async(_url,o)=>{assert.equal(JSON.parse(o.body).stream,false);return Response.json({choices:[{message:{content:'{"ok":true}'}}]});};assert.deepEqual(await chat({provider:config.gm,messages:[]}),{ok:true});
});
test('GM and Mina streaming prompts route field extraction, keep schema and concrete conversational style',async t=>{
 const store=fixture(t),game=new Game(store),old=globalThis.fetch,disabled=config.disableLlm,sent=[];config.disableLlm=false;t.after(()=>{globalThis.fetch=old;config.disableLlm=disabled;});
 globalThis.fetch=async(_url,o)=>{const body=JSON.parse(o.body);sent.push(body);return sse(complete(sent.length===1?' {"narration":"港だ。"}':'{"speech":"お兄ちゃん。"}'));};
 const out=[];await callGm({state:game.context(),recentTurns:[],input:'見る',onNarration:d=>out.push(d)});await callMina({state:game.context(true),recentTurns:[],input:'相談',onNarration:d=>out.push(d)});
 assert.equal(out.join(''),'港だ。お兄ちゃん。');assert.match(sent[0].messages[0].content,/感情や内心を決めつけない/);assert.match(sent[0].messages[1].content,/narration/);
});

function request(server,route,body,headers={}){
 const req=new IncomingMessage(Object.assign(new PassThrough(),{remoteAddress:'127.0.0.1'}));req.method=body===undefined?'GET':'POST';req.url='/api'+route;req.headers={host:'localhost','content-type':'application/json',...headers};
 const socket=new PassThrough();socket.resume();const res=new ServerResponse(req);res.assignSocket(socket);
 const chunks=[],write=res.write.bind(res),end=res.end.bind(res);res.write=(chunk,...rest)=>{chunks.push(String(chunk));return write(chunk,...rest);};res.end=(chunk,...rest)=>{if(chunk)chunks.push(String(chunk));return end(chunk,...rest);};
 const done=once(res,'finish').then(()=>({status:res.statusCode,text:chunks.join('')}));server.emit('request',req,res);if(body!==undefined)req.push(Buffer.from(JSON.stringify(body)));req.push(null);return {done,chunks,res};
}
const tick=()=>new Promise(r=>setTimeout(r,0));
test('SSE headers/queued arrive while serialized; provisional deltas precede commit; state is last and failures never persist',async t=>{
 const store=fixture(t);let release,started;const startedP=new Promise(r=>started=r),gate=new Promise(r=>release=r);
 const server=createServer(store,{auth:{accessToken:''},diagnostic:()=>{},llm:{gm:async({onNarration})=>{onNarration('港に');started();await gate;onNarration('着いた。');return {...base(),actions:[{type:'receive',sender_id:'tina',amount:10,reason:'仕事'}]};}}});
 const first=request(server,'/turns?stream=1',{input:'見る'});await startedP;assert(first.res.headersSent);assert(first.chunks.join('').includes('event: narration'));assert.equal(store.cash(),340);assert.equal(store.db.prepare('SELECT COUNT(*) n FROM turns').get().n,0);
 const second=request(server,'/turns?stream=1',{input:''});await tick();assert(second.res.headersSent);assert.match(second.chunks.join(''),/event: queued/);release();
 const result=await first.done;assert.equal(store.cash(),350);assert.match(result.text,/event: committed/);assert.equal(result.text.trim().split('event: ').at(-1).startsWith('state\n'),true);assert.equal(store.db.prepare('SELECT COUNT(*) n FROM turns').get().n,1);
 assert.match((await second.done).text,/event: error/);
 const failing=createServer(store,{auth:{accessToken:''},diagnostic:()=>{},llm:{gm:async({onNarration})=>{onNarration('未保存');return {...base(),narration:'',actions:[{type:'receive',amount:999,sender_id:'tina',reason:'bad'}]};}}});
 const fail=await request(failing,'/turns?stream=1',{input:'失敗'}).done;assert.match(fail.text,/event: committed/);assert.match(fail.text,/gm_output_rejected/);assert.match(fail.text,/event: state/);assert.equal(store.cash(),350);assert.equal(store.db.prepare('SELECT COUNT(*) n FROM turns').get().n,2);
});

test('public profile fixed migration, generated validation/atomicity, private boundaries, notes and snapshot round trip',async t=>{
 const store=fixture(t);let services=new Services(store);const original=store.db.prepare("SELECT immutable_json FROM entities WHERE id='tina'").get().immutable_json;
 assert.equal(services.people.profile('bordeaux').public_profile.species,'ドワーフ');assert.equal(services.people.profile('mina').public_profile.species,'精霊');assert.notEqual(services.people.profile('tina').public_profile.apparent_age,'未確認');
 assert.throws(()=>services.world.generateLocation({...generated(),owner:{...generated().owner,public_profile:null}}),/public_profile/);
 const bad=generated();bad.owner.id='badcook';bad.owner.name='別の料理人';bad.needs[0].pain='';assert.throws(()=>services.world.generateLocation(bad));assert(!store.db.prepare("SELECT 1 FROM npc_public_profiles WHERE npc_id='badcook'").get());
 store.db.exec("CREATE TRIGGER reject_test_need BEFORE INSERT ON needs BEGIN SELECT RAISE(ABORT,'test need failure'); END");
 assert.throws(()=>services.world.generateLocation(generated()),/test need failure/);assert(!store.db.prepare("SELECT 1 FROM entities WHERE id='cook'").get());assert(!store.db.prepare("SELECT 1 FROM npc_public_profiles WHERE npc_id='cook'").get());
 store.db.exec('DROP TRIGGER reject_test_need');
 services.world.generateLocation(generated());assert.deepEqual(services.people.profile('cook').public_profile,{species:profile.species,apparent_age:profile.apparent_age,appearance:profile.appearance,attire:profile.attire,first_impression:profile.first_impression});
 const dashboard=JSON.stringify(services.dashboard());for(const secret of ['PRIVATE_GOAL','PRIVATE_VALUE','PRIVATE_AVOID','knowledge_scope','withdraw_conditions','personality'])assert(!dashboard.includes(secret),secret);
 assert.throws(()=>services.people.saveNote('port','no'));assert.throws(()=>services.people.saveNote('missing','no'));for(const invalid of [null,123,'x'.repeat(2001)])assert.throws(()=>services.people.saveNote('tina',invalid));
 services.people.saveNote('tina','秘密メモ');services.people.saveNote('mina','先生へのメモ');assert.equal(services.people.profile('tina').note,'秘密メモ');assert(!JSON.stringify(new Game(store).context()).includes('秘密メモ'));
 const saved=await saveSnapshot(store);services.people.saveNote('tina','変更');await loadSnapshot(store,saved);services=new Services(store);assert.equal(services.people.profile('tina').note,'秘密メモ');assert.equal(services.people.profile('cook').public_profile.attire,'白い前掛け。');
 services.people.saveNote('tina','  ');assert.equal(services.people.profile('tina').note,'');
 const legacy={...generated().owner};delete legacy.public_profile;ensureEntity(store,{entityId:'legacy',kind:'npc',name:'古い生成人物',immutable:legacy},'world');
 store.db.exec('DROP TABLE npc_public_profiles; DROP TABLE npc_notes');store.close();store.open();services=new Services(store);
 assert.equal(services.people.profile('tina').public_profile.species,'人間');assert.equal(services.people.profile('legacy').public_profile.species,'未確認');assert.equal(store.db.prepare("SELECT immutable_json FROM entities WHERE id='tina'").get().immutable_json,original);
 assert.throws(()=>store.db.prepare("UPDATE entities SET immutable_json='{}' WHERE id='tina'").run(),/immutable/);
 store.reset('テスト専用');services=new Services(store);assert.equal(services.people.profile('tina').note,'');assert.equal(services.people.profile('tina').public_profile.species,'人間');
});
test('note HTTP authentication, CSRF, queue and storage failures preserve existing data',async t=>{
 const store=fixture(t),server=createServer(store,{auth:{accessToken:'test-only',allowHttpLocal:true,trustProxy:false}});
 assert.equal((await request(server,'/people/tina/note',{note:'x'},{'x-dealsoul-csrf':'1'}).done).status,401);
 assert.equal((await request(server,'/people/tina/note',{note:'x'},{authorization:'Bearer test-only'}).done).status,403);
 const headers={authorization:'Bearer test-only','x-dealsoul-csrf':'1'};
 assert.equal((await request(server,'/people/tina/note',{note:'成功'},headers).done).status,200);
 assert.equal((await request(server,'/people/tina/note',{note:'x'.repeat(2001)},headers).done).status,400);
 store.db.exec("CREATE TRIGGER fail_note BEFORE UPDATE ON npc_notes BEGIN SELECT RAISE(ABORT,'test storage failure'); END");
 assert.equal((await request(server,'/people/tina/note',{note:'失敗'},headers).done).status,400);assert.equal(store.db.prepare("SELECT note FROM npc_notes WHERE npc_id='tina'").get().note,'成功');
 assert.equal((await request(server,'/people/nope/note',{note:'x'},headers).done).status,404);
});

test('streamed world_request resets provisional text, persists profile then GM; automatic Mina keeps its normal nonstream path',async t=>{
 const store=fixture(t),events=[];let calls=0,auto=0;
 const game=new Game(store,{diagnostic:()=>{},llm:{
  gm:async({state,onNarration})=>{calls++;onNarration(calls===1?'仮の文章':'保存された店を見る。');if(calls===1)return {...base(),world_request:{district_id:'port',shop_type:'eatery'}};assert(state.entities.some(e=>e.id==='cook'));return {...base(),narration:'保存された店を見る。',actions:[{type:'end_scene'}]};},
  world:async()=>generated(),mina:async args=>{auto++;assert.equal(args.onNarration,undefined);return {speech:'振り返ろう。',learning_items:[],skill_updates:[],hole_updates:[]};}
 }});
 const result=await game.turn('周りを見る',null,(event,data)=>events.push({event,data}));
 assert.equal(calls,2);assert.equal(auto,1);assert.equal(result.automatic[0].speech,'振り返ろう。');assert.equal(events.filter(e=>e.event==='reset').length,2);assert.equal(game.services.people.profile('cook').public_profile.species,'人間');
 assert.equal(store.db.prepare("SELECT COUNT(*) n FROM turns WHERE route='gm'").get().n,1);assert(!JSON.stringify(game.recentTurns()).includes('仮の文章'));
});
test('direct Mina retries malformed output then returns an explicit isolated fallback',async t=>{
 const store=fixture(t),parts=[];
 const game=new Game(store,{llm:{mina:async({onNarration})=>{onNarration('お兄ちゃん。');return {speech:'お兄ちゃん。',learning_items:[],skill_updates:[],hole_updates:[]};}}});
 const result=await game.turn('相談','mina',(_event,data)=>parts.push(data.delta));assert.equal(parts.join(''),'お兄ちゃん。');assert.equal(result.speech,'お兄ちゃん。');
 game.llm.mina=async({onNarration})=>{onNarration('未確定');return {speech:'未確定',learning_items:'invalid',skill_updates:[],hole_updates:[]};};
 const rejected=await game.turn('もう一度','mina',()=>{});assert.deepEqual(rejected.warnings,['mina_output_rejected']);assert.equal(store.db.prepare("SELECT COUNT(*) n FROM turns").get().n,2);
});
test('NPC note mutations wait for the game queue before writing',async t=>{
 const store=fixture(t);let started,release;const began=new Promise(r=>started=r),gate=new Promise(r=>release=r);
 const server=createServer(store,{auth:{accessToken:''},llm:{gm:async()=>{started();await gate;return base();}}});
 const turn=request(server,'/turns',{input:'待つ'});await began;const note=request(server,'/people/tina/note',{note:'順番の後'});await tick();assert.equal(note.res.headersSent,false);assert.equal(store.db.prepare("SELECT note FROM npc_notes WHERE npc_id='tina'").get(),undefined);release();await turn.done;assert.equal((await note.done).status,200);assert.equal(store.db.prepare("SELECT note FROM npc_notes WHERE npc_id='tina'").get().note,'順番の後');
});

test('streaming GM retries invalid knowledge claims with reset and corrected output',async t=>{
 const store=fixture(t);let calls=0;const events=[];
 const game=new Game(store,{diagnostic:()=>{},llm:{gm:async({validationError,onNarration})=>{calls++;onNarration(calls===1?'知らない場所の話。':'今いる港の話をしよう。');if(calls===1)return {...base(),dialogue:[{speaker_id:'tina',lang:'ja',text:'秘密の店だよ。',claim_subject_ids:['not-known']}],checks:[]};assert.ok(validationError);return {...base(),narration:'今いる港の話をしよう。',dialogue:[{speaker_id:'tina',lang:'ja',text:'ここならゆっくり話せるよ。'}],checks:[]};}}});
 const result=await game.turn('ティナに話しかける',null,(event,data)=>events.push({event,data}));
 assert.equal(calls,2);assert.equal(result.dialogue[0].text,'ここならゆっくり話せるよ。');assert.equal(events.filter(e=>e.event==='reset').length,2);
});
