import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readdirSync} from 'node:fs';
import {deserialize} from 'node:v8';
import {gunzipSync} from 'node:zlib';
import {IncomingMessage,ServerResponse} from 'node:http';
import {PassThrough} from 'node:stream';
import {once} from 'node:events';
import {GameStore} from '../src/db.js';
import {Game,validateGmOutput} from '../src/game.js';
import {createServer} from '../src/http.js';
import {capture,restore} from '../src/checkpoints.js';
import {saveSnapshot,loadSnapshot} from '../src/persistence.js';
import {LlmUnavailable} from '../src/llm.js';
const base=()=>({narration:'確定した応答',dialogue:[],actions:[],new_entities:[],new_facts:[],new_memories:[],checks:[],time_cost:0,mode_change:null});
function fixture(t){
 const dir=mkdtempSync('/tmp/dealsoul-rollback-'),store=new GameStore(dir+'/test.sqlite');
 let gm=()=>base();const options={diagnostic:()=>{},llm:{gm:async a=>gm(a),daily:async()=>{throw new LlmUnavailable('fixture');}}};
 const game=new Game(store,options),server=createServer(store,options);
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
 async function request(p,b){
  const req=new IncomingMessage(new PassThrough());req.method=b===undefined?'GET':'POST';req.url='/api'+p;req.headers={'content-type':'application/json'};
  const socket=new PassThrough(),chunks=[];socket.on('data',c=>chunks.push(c));const res=new ServerResponse(req);res.assignSocket(socket);const done=once(res,'finish');server.emit('request',req,res);if(b!==undefined)req.push(Buffer.isBuffer(b)?b:Buffer.from(JSON.stringify(b)));req.push(null);await done;
  const bytes=Buffer.concat(chunks),body=bytes.subarray(bytes.indexOf('\r\n\r\n')+4).toString();return {status:res.statusCode,body,json:()=>JSON.parse(body)};
 }
 return {store,game,dir,request,setGm:f=>gm=f};
}
const unpack=s=>deserialize(gunzipSync(s));
function logical(store){const d=unpack(capture(store));return d.tables.filter(t=>t.name!=='turns').map(t=>({...t,rows:t.rows.map(r=>{const x={...r};if(t.name==='game_state')delete x.updated_at;return x;})}));}
test('editing restores every logical table including immutable ledger/deals, world, learning, settings and automatic effects',async t=>{
 const f=fixture(t),before=logical(f.store);
 f.setGm(()=>({...base(),actions:[{type:'receive',sender_id:'tina',amount:20,reason:'work'},{type:'move',location_id:'old_town'},{type:'promise',npc_id:'tina',reason:'return'}],new_facts:[{subject_id:'tina',fact:'fixture fact'}],new_memories:[{npc_id:'tina',text:'fixture memory'}],time_cost:4}));
 const r=await f.game.turn('行動する');assert.equal(r.state.cash,360);assert.equal(r.state.location_id,'old_town');
 f.store.db.prepare("INSERT INTO vocabulary VALUES('word','word','context','note',2)").run();
 f.store.db.prepare("UPDATE skill_map SET level=2").run();f.game.services.updateSettings({reflection_enabled:false});
 f.store.db.prepare("INSERT INTO deals SELECT 'later_deal',sealed_day,drafter_id,counterparty_id,language,terms_json,due_day,state FROM deals LIMIT 1").run();
 await f.game.turn('さらに進む');
 f.setGm(()=>base());const result=await f.game.replaceTurn({turn_id:r.turn_id,edit_input:'やり直し',expected_revision:f.store.revision});
 assert.deepEqual(logical(f.store),before);assert.equal(result.state.turns.length,1);assert.equal(result.state.turns[0].input,'やり直し');assert.equal(result.state.turns[0].can_rollback,true);
 assert.throws(()=>f.store.db.exec('DELETE FROM ledger'),/append-only/);assert.throws(()=>f.store.db.exec('DELETE FROM deals'),/cannot be deleted/);
 assert(!JSON.stringify(result).includes('snapshot'));assert(!readdirSync(f.dir).some(n=>n.includes('.rollback-')));
});
test('retry replaces failure once, failures have no effects, stale/double requests cannot replay',async t=>{
 const f=fixture(t);let calls=0;f.setGm(()=>{calls++;return {...base(),time_cost:99};});const r=await f.game.turn('ありがとう。とりあえず町に向かってみる');assert.equal(calls,2);assert.equal(r.state.slot,0);
 const revision=f.store.revision;f.setGm(()=>base());const next=await f.game.replaceTurn({turn_id:r.turn_id,expected_revision:revision});assert.equal(next.state.turns.length,1);assert.equal(next.state.turns[0].response.warnings,undefined);
 await assert.rejects(f.game.replaceTurn({turn_id:r.turn_id,expected_revision:revision}),e=>e.code==='stale_state');
 await assert.rejects(f.game.replaceTurn({turn_id:next.turn_id,expected_revision:f.store.revision}),e=>e.code==='invalid_target');
});
test('replacement exception restores original state and all checkpoint history; failed replacement is a single failed card',async t=>{
 const f=fixture(t),r=await f.game.turn('元の入力');await f.game.turn('後続');const before=capture(f.store),count=f.store.db.prepare('SELECT count(*) n FROM turn_checkpoints').get().n;
 const original=f.game.runTurn;f.game.runTurn=async()=>{f.store.postTransaction('fixture','test',[['cash',2,0],['income',0,2]]);throw new Error('fixture');};
 await assert.rejects(f.game.replaceTurn({turn_id:r.turn_id,edit_input:'編集',expected_revision:f.store.revision}),/fixture/);assert.deepEqual(unpack(capture(f.store)),unpack(before));assert.equal(f.store.db.prepare('SELECT count(*) n FROM turn_checkpoints').get().n,count);
 f.game.runTurn=original;f.setGm(()=>{throw new LlmUnavailable('fixture');});const failed=await f.game.replaceTurn({turn_id:r.turn_id,edit_input:'編集',expected_revision:f.store.revision});assert.deepEqual(failed.warnings,['gm_unavailable']);assert.equal(failed.state.turns.length,1);assert.equal(failed.state.cash,340);
});
test('restore rejects corrupt snapshots before touching active database',async t=>{
 const f=fixture(t),before=capture(f.store);assert.throws(()=>restore(f.store,Buffer.from('invalid'),[]));assert.deepEqual(unpack(capture(f.store)),unpack(before));
});
test('target validation: legacy, Mina, invalid IDs, wrong route input',async t=>{
 const f=fixture(t),old=f.game.recordTurn('gm','旧入力',base()),mina=f.game.recordTurn('mina','ミナ',{speech:'test',automatic:true});
 for(const [id,code] of [[old,'checkpoint_missing'],[mina,'invalid_target'],[-1,'validation_failed'],[999,'invalid_target']])await assert.rejects(f.game.replaceTurn({turn_id:id,edit_input:'編集',expected_revision:f.store.revision}),e=>e.code===code);
 const r=await f.game.turn('入力');for(const input of ['', 'ミナ教えて','タイム','x'.repeat(4001)])await assert.rejects(f.game.replaceTurn({turn_id:r.turn_id,edit_input:input,expected_revision:f.store.revision}));
});
test('HTTP queue serializes replacement, rejects concurrent stale edit, import/new-game invalidate old screen',async t=>{
 const f=fixture(t);const r=(await f.request('/turns',{input:'入力'})).json(),revision=r.state.revision;
 const saved=await saveSnapshot(f.store);let release;const waiting=new Promise(r=>release=r);f.setGm(async()=>{await waiting;return base();});
 const one=f.request('/turns',{turn_id:r.turn_id,edit_input:'編集',expected_revision:revision});const two=f.request('/turns',{turn_id:r.turn_id,edit_input:'二重送信',expected_revision:revision});release();
 assert.equal((await one).status,200);assert.equal((await two).json().code,'stale_state');assert.equal(f.store.db.prepare('SELECT count(*) n FROM turns').get().n,1);
 const stale=f.store.revision;await f.request('/new-game',{player_name:'new'});assert.equal((await f.request('/turns',{turn_id:r.turn_id,expected_revision:stale})).json().code,'stale_state');
 await f.request('/load',saved);assert.equal((await f.request('/turns',{turn_id:r.turn_id,edit_input:'古い画面',expected_revision:stale})).json().code,'stale_state');
 const fresh=(await f.request('/dashboard?compact=1')).json();assert.equal(fresh.state.turns[0].can_rollback,true);assert(!JSON.stringify(fresh).includes('snapshot'));
});
test('persisted user topic acknowledgement differs from NPC knowledge claims; conversation plus movement works',t=>{
 const f=fixture(t),o={...base(),dialogue:[{speaker_id:'tina',lang:'ja',text:'旧市街へ行くんだね。',topic_subject_ids:['old_town']}],actions:[{type:'move',location_id:'old_town'}]};
 assert.doesNotThrow(()=>validateGmOutput(o,f.store,'雑談ありがとう。旧市街に向かう'));
 assert.throws(()=>validateGmOutput({...o,dialogue:[{...o.dialogue[0],topic_subject_ids:['hill']}]},f.store,'旧市街へ'),/topic_subject/);
 assert.throws(()=>validateGmOutput({...o,dialogue:[{...o.dialogue[0],claim_subject_ids:['hill']}]},f.store,'旧市街へ'),/knowledge claim/);
});
test('DB replacement open failure preserves the original file and immutable constraints',async t=>{
 const f=fixture(t),before=capture(f.store),open=f.store.open.bind(f.store);let calls=0;
 f.store.open=()=>{if(calls++===0)throw Error('fixture open failure');open();};
 assert.throws(()=>restore(f.store,before,[]),/fixture open failure/);f.store.open=open;
 assert.deepEqual(unpack(capture(f.store)),unpack(before));assert.throws(()=>f.store.db.exec('DELETE FROM ledger'),/append-only/);
});
test('world side effects are restored when the subsequent GM output is rejected',async t=>{
 const f=fixture(t),before=logical(f.store);let n=0;
 f.game.discoverWorld=async()=>{f.store.db.prepare("INSERT INTO facts VALUES('world_fixture','tina','temporary','world',1)").run();f.store.postTransaction('fixture','test',[['cash',3,0],['income',0,3]]);};
 f.setGm(()=>n++===0?{world_request:{district_id:'port',shop_type:'eatery'},actions:[]}:{...base(),narration:''});
 const r=await f.game.turn('探す');assert.deepEqual(r.warnings,['gm_output_rejected']);assert.deepEqual(logical(f.store),before);assert.equal(r.state.turns.length,1);
});
