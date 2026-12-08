import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { GameStore } from '../src/db.js';
import { Game, validateGmOutput } from '../src/game.js';
import { LlmUnavailable } from '../src/llm.js';
import { validateWorldSchema } from '../src/world-schema.js';

const base=()=>({narration:'港の風が吹く。',dialogue:[],actions:[],new_entities:[],new_facts:[],new_memories:[],checks:[],time_cost:0,mode_change:null});
const request={district_id:'port',shop_type:'eatery',keyword:'錨の台所'};
function generated(){return {...request,name:request.keyword,owner:{public_profile:{species:'人間',apparent_age:'中年ほど',appearance:'短い髪。',attire:'前掛け。',first_impression:'忙しそう。'},id:'anchor_cook',name:'カイ',species:'人間',age:40,role:'料理人',address:'港',voice:'気さく',catchphrase:'いらっしゃい',goal:'船乗りに食事',language:'ja',personality:{pride:5,greed:5,loyalty:5,envy:2,risk:3,warmth:6},values:['鮮度'],avoided:'無駄',knowledge_scope:'港の厨房'},prices:{tavern_meal:8},hours:'朝から晩',customers:'船乗り',needs:[{pain:'昼の行列',alternative:'紙の札',people:100,frequency:1,max_price:30}],relationships:[{to_id:'tina',type:'friend',strength:30}]};}
function fixture(t,llm={}){
 const dir=mkdtempSync('/tmp/dealsoul-world-safety-'),store=new GameStore(dir+'/test.sqlite'),warnings=[];
 const game=new Game(store,{llm,diagnostic:e=>warnings.push(e)});
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});return {store,game,warnings};
}

test('normal GM dialogue inventing a recommendation with new_entities:[] cannot become canon',async t=>{
 let attempts=0;
 const {game,store,warnings}=fixture(t,{gm:async({validationError})=>{if(attempts++)assert.match(validationError,/world_request/);return {...base(),dialogue:[{speaker_id:'tina',lang:'ja',text:'飯屋なら「錨の台所」がおすすめだよ。昼の魚料理がおいしいんだ。'}],new_facts:[{subject_id:'tina',fact:'Lunch recommendation'}],time_cost:1};}});
 const before=store.state(),r=await game.turn('ティナ、おいしい飯屋を教えて');
 assert.deepEqual(r.warnings,['gm_output_rejected']);assert.equal(attempts,2);
 assert.equal(store.state().entities.length,before.entities.length);assert.equal(store.state().slot,before.slot);
 assert.equal(store.db.prepare('SELECT COUNT(*) n FROM facts WHERE source=\'gm\'').get().n,0);
 assert.ok(!JSON.stringify(game.recentTurns()).includes('錨の台所'));
 assert.equal(warnings.length,2);assert.ok(!JSON.stringify(warnings).includes('錨の台所'));
});

test('text guard covers narrative, facts, memories and named NPCs, without banning arbitrary quotes or food',t=>{
 const {store}=fixture(t);
 for(const field of ['narration','dialogue','new_facts','new_memories']){
  const o=base(),v='おすすめは「月影の食卓」。';
  if(field==='dialogue')o.dialogue=[{speaker_id:'tina',lang:'ja',text:v}];
  else if(field==='new_facts')o.new_facts=[{subject_id:'tina',fact:v}];
  else if(field==='new_memories')o.new_memories=[{npc_id:'tina',text:v}];else o.narration=v;
  assert.throws(()=>validateGmOutput(o,store),/Unpersisted/);
 }
 assert.throws(()=>validateGmOutput({...base(),narration:'港の商人「ザルバ」さんが手を振る。'},store),/Unpersisted/);
 assert.throws(()=>validateGmOutput({...base(),narration:'ザルバさんが手を振る。'},store),/Unpersisted/);
 assert.throws(()=>validateGmOutput({...base(),narration:'錨の台所という店がおすすめだ。'},store),/Unpersisted/);
 const o={...base(),dialogue:[{speaker_id:'tina',lang:'ja',text:'「今日はいい天気だね」って言ってたよ。焼き魚やスープも好きだな。まだ店のことは知らないよ。'}]};
 assert.doesNotThrow(()=>validateGmOutput(o,store));
});

test('rejected recommendation can be repaired through persisted world generation and later visited',async t=>{
 let gmCalls=0,worldCalls=0;
 const {game,store}=fixture(t,{world:async()=>{worldCalls++;return generated();},gm:async({state,validationError})=>{
  gmCalls++;const shop=state.entities.find(e=>e.name===request.keyword);
  if(shop)return {...base(),dialogue:[{speaker_id:'tina',lang:'ja',text:'飯屋なら「錨の台所」がおすすめ。',claim_subject_ids:[shop.id]}],actions:[{type:'move',location_id:shop.id}]};
  if(validationError){assert.match(validationError,/world_request/);return {...base(),world_request:request};}
  return {...base(),dialogue:[{speaker_id:'tina',lang:'ja',text:'飯屋なら「錨の台所」がおすすめ。'}]};
 }});
 const r=await game.turn('ティナ、おすすめの飯屋は？');assert.equal(r.warnings,undefined);assert.equal(worldCalls,1);assert.equal(gmCalls,3);
 const shop=store.state().entities.find(e=>e.name===request.keyword);assert.equal(r.state.location_id,shop.id);assert.equal(shop.source,'world');
 const result=await game.discoverWorld(request);assert.equal(result.id,shop.id);assert.equal(worldCalls,1);
});

test('unknown move ID requests generation on retry before any action is committed',async t=>{
 let calls=0;
 const {game,store}=fixture(t,{world:async()=>generated(),gm:async({validationError,state})=>{
  const shop=state.entities.find(e=>e.name===request.keyword);
  if(shop)return {...base(),actions:[{type:'move',location_id:shop.id}]};
  if(calls++){assert.match(validationError,/Unknown move location.*world_request/);return {...base(),world_request:request};}
  return {...base(),actions:[{type:'move',location_id:'anchor_kitchen'}]};
 }});
 const r=await game.turn('錨の台所という飯屋へ行く');assert.equal(r.warnings,undefined);
 assert.ok(store.state().entities.some(e=>e.id===r.state.location_id&&e.name===request.keyword));
});

test('Qwen Japanese descriptive values pass; translated keys/enums and wrong types return precise errors',t=>{
 const {game}=fixture(t);
 assert.doesNotThrow(()=>validateWorldSchema(generated()));
 for(const [mutate,error] of [
  [o=>{o.owner.language='日本語';},/world.owner.language: expected "ja" or "en"/],
  [o=>{o.owner.personality={誇り:5,強欲:5};},/world.owner.personality.pride: expected integer 0..10/],
  [o=>{o.owner.knowledge_scope=['港'];},/world.owner.knowledge_scope: expected nonempty string/],
  [o=>{o.hours={開店:8,閉店:20};},/world.hours: expected nonempty string/],
  [o=>{o.customers=['船乗り'];},/world.customers: expected nonempty string/],
  [o=>{o.needs[0].people='100';},/world.needs\[0\].people: expected integer/],
  [o=>{o.店名=o.name;delete o.name;},/world.name: expected nonempty string/]
 ]){const o=generated();mutate(o);assert.throws(()=>game.services.world.generateLocation(o),error);}
 assert.equal(game.store.state().entities.filter(e=>e.source==='world').length,0);
});

test('world schema errors retry world generator with precise correction, only persist the valid result',async t=>{
 let calls=0;
 const {game,store,warnings}=fixture(t,{world:async({validationError})=>{
  const o=generated();if(calls++===0){o.owner.language='日本語';o.hours={開店:8};}else{assert.match(validationError,/world.owner.language/);assert.match(validationError,/world.hours/);assert.equal(store.state().entities.filter(e=>e.source==='world').length,0);}return o;
 }});
 const r=await game.discoverWorld(request);assert.ok(r.location_id);assert.equal(calls,2);assert.equal(warnings.length,1);
 assert.equal(store.state().entities.filter(e=>e.source==='world').length,2);
});

test('world generation retries are bounded, unavailable providers are not retried, diagnostics contain only fixed metadata',async t=>{
 let calls=0;
 const {game,store,warnings}=fixture(t,{world:async()=>{calls++;const o=generated();o.owner.goal='';return o;}});
 await assert.rejects(game.discoverWorld(request),/world.owner.goal/);assert.equal(calls,2);assert.equal(warnings.length,2);
 assert.equal(store.state().entities.filter(e=>e.source==='world').length,0);
 for(const w of warnings)assert.deepEqual(Object.keys(w),['reason','event','stage','attempt','code']);
 game.llm.world=async()=>{calls++;throw new LlmUnavailable('secret URL or key must never be logged');};
 await assert.rejects(game.discoverWorld(request),LlmUnavailable);assert.equal(calls,3);
 assert.ok(!JSON.stringify(warnings).includes('secret'));
});

test('invalid JSON and request mismatch get bounded generator corrections',async t=>{
 const {game,store}=fixture(t);let calls=0;
 game.llm.world=async({validationError})=>{if(calls++===0)throw new SyntaxError('secret model content');assert.match(validationError,/valid JSON with English schema keys/);assert.ok(!validationError.includes('secret'));return generated();};
 await game.discoverWorld(request);assert.equal(calls,2);
 const other={...request,keyword:'別の食堂'};calls=0;
 game.llm.world=async({validationError})=>{if(calls++)assert.match(validationError,/world.district_id must equal request.district_id/);return {...generated(),district_id:'港区'};};
 await assert.rejects(game.discoverWorld(other),/world.district_id/);assert.equal(calls,2);
 assert.equal(store.state().entities.filter(e=>e.source==='world').length,2);
});

test('failed generation cannot start another generation loop or leak provisional names into turn history',async t=>{
 let worldCalls=0,gmCalls=0;
 const {game,store,warnings}=fixture(t,{gm:async()=>{gmCalls++;return {...base(),world_request:request};},world:async()=>{worldCalls++;return {...generated(),hours:{open:8}};}});
 const r=await game.turn('ティナ、おすすめの店を教えて');assert.deepEqual(r.warnings,['gm_output_rejected']);
 assert.equal(worldCalls,2);assert.equal(gmCalls,2);assert.equal(warnings.length,4);
 assert.equal(store.state().entities.filter(e=>e.source==='world').length,0);
 assert.ok(!JSON.stringify(game.recentTurns()).includes('錨の台所'));
 assert.ok(warnings.some(w=>w.code==='world_schema_invalid'));
});
