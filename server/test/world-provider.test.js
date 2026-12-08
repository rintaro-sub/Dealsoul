import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {GameStore} from '../src/db.js';
import {Game} from '../src/game.js';
import {config} from '../src/config.js';
import {callWorld,worldContext} from '../src/llm.js';

test('world transport includes persisted recap, summaries, facts, memories and current shop without notes/secrets; failure never calls Qwen',async()=>{
 const dir=mkdtempSync('/tmp/dealsoul-world-provider-'),store=new GameStore(dir+'/fixture.sqlite'),game=new Game(store);
 const original=globalThis.fetch,disabled=config.disableLlm;
 try {
  config.disableLlm=false;
  game.recordTurn('gm','前に約束した魚の値段は？',{narration:'店主は魚の相場を確認した。',dialogue:[{speaker_id:'tina',text:'明日は銅8で。'}]});
  store.db.prepare("INSERT INTO summaries(day,kind,text) VALUES(1,'recap','港の仕入れを約束')").run();
  store.db.prepare("INSERT INTO facts(id,subject_id,fact,source,created_day) VALUES('f','tina','朝の仕入れ','gm',1)").run();
  store.db.prepare("INSERT INTO memories(id,npc_id,day,text) VALUES('m','tina',1,'配達の約束')").run();
  const state=game.context();state.npc_notes=[{note:'PRIVATE_NOTE_SENTINEL'}];
  state.entities.push({id:'shop',kind:'place',name:'fixture shop',immutable:{owner_id:'tina',prices:{fish:8},secret:'SECRET_SENTINEL'}});state.location_id='shop';
  let count=0;
  globalThis.fetch=async(url,opts)=>{
   count++;assert.equal(url,config.world.baseUrl.replace(/\/$/,'')+'/chat/completions');
   const body=JSON.parse(opts.body),context=JSON.parse(body.messages[1].content);
   assert.equal(body.model,config.world.model);assert.equal(body.reasoning_effort,'low');
   assert.match(JSON.stringify(context.recap),/明日は銅8/);assert.match(JSON.stringify(context.summaries),/港の仕入れ/);
   assert.match(JSON.stringify(context.facts),/朝の仕入れ/);assert.match(JSON.stringify(context.memories),/配達の約束/);
   assert.equal(context.current_shop.id,'shop');assert.equal(context.current_owner.id,'tina');
   assert(!JSON.stringify(body).includes('PRIVATE_NOTE_SENTINEL'));assert(!JSON.stringify(body).includes('SECRET_SENTINEL'));
   assert(Buffer.byteLength(JSON.stringify(body.messages))<180000);
   return {ok:false,status:503,body:{cancel:async()=>{}}};
  };
  await assert.rejects(callWorld({state,recentTurns:game.recentTurns(),request:{district_id:'port',shop_type:'eatery'}}),e=>e.code==='world_unavailable');assert.equal(count,1);
  let history;
  game.llm.world=async args=>{history=args.recentTurns;throw Object.assign(new Error('fixture failed'),{code:'world_unavailable'});};
  await assert.rejects(game.discoverWorld({district_id:'port',shop_type:'eatery',keyword:'fixture-new'}));assert.match(JSON.stringify(history),/明日は銅8/);
 }finally{globalThis.fetch=original;config.disableLlm=disabled;store.close();rmSync(dir,{recursive:true,force:true});}
});
test('world selection stays bounded with thousands of histories and multibyte rows',()=>{
 const rows=Array.from({length:5000},(_,id)=>({id,text:'履歴'.repeat(1000)}));
 const c=worldContext({entities:[],summaries:rows,facts:rows,memories:rows,discovered_needs:rows},rows.map(r=>({input:r.text,response:{narration:r.text}})));
 assert(c.recap.length>0 && c.recap.length<=16);const large=worldContext({entities:[]},[{input:'入力'.repeat(2000),response:{narration:'情景'.repeat(2000),dialogue:Array.from({length:6},()=>({speaker_id:'tina',text:'発言'.repeat(2000)}))}}]);assert.equal(large.recap.length,1);assert(c.summaries.length<=8);assert(Buffer.byteLength(JSON.stringify(c))<100000);
});

test('world environment supports dedicated overrides and safe Mina key default without exposing key values',async()=>{
 const names=['MINA_API_KEY','WORLD_API_KEY','WORLD_BASE_URL','WORLD_MODEL','WORLD_REASONING_EFFORT'];
 const previous=Object.fromEntries(names.map(k=>[k,process.env[k]]));
 try{
  for(const dedicated of [false,true]){
   Object.assign(process.env,{MINA_API_KEY:'fixture-mina',WORLD_API_KEY:dedicated?'fixture-world':'',WORLD_BASE_URL:dedicated?'https://fixture.test/world':'',WORLD_MODEL:dedicated?'fixture-model':'',WORLD_REASONING_EFFORT:dedicated?'medium':''});
   const {config:isolated}=await import('../src/config.js?world-env-test='+dedicated);
   assert.ok(isolated.world.apiKey===(dedicated?'fixture-world':'fixture-mina'),'key reference matches the selected provider');
   assert.equal(isolated.world.baseUrl,dedicated?'https://fixture.test/world':'https://api.kimi.ai/coding/v1');
   assert.equal(isolated.world.model,dedicated?'fixture-model':'kimi-for-coding');assert.equal(isolated.world.reasoningEffort,dedicated?'medium':'low');
  }
 }finally{for(const name of names)if(previous[name]===undefined)delete process.env[name];else process.env[name]=previous[name];}
});

test('a real world_request orchestration hits only world transport and records a retryable no-change failure without repeating unavailable world calls',async()=>{
 const dir=mkdtempSync('/tmp/dealsoul-world-route-'),store=new GameStore(dir+'/fixture.sqlite');
 const original=globalThis.fetch,disabled=config.disableLlm;
 let gmCalls=0,worldCalls=0;
 try{
  config.disableLlm=false;
  const game=new Game(store,{llm:{gm:async()=>{gmCalls++;return {world_request:{district_id:'port',shop_type:'eatery',keyword:'fixture-new'},actions:[]};}}});
  game.recordTurn('gm','昨日の配達',{narration:'配達の約束は保存されている。'});
  globalThis.fetch=async(url,options)=>{
   worldCalls++;assert.equal(url,config.world.baseUrl.replace(/\/$/,'')+'/chat/completions');
   assert.match(JSON.parse(options.body).messages[1].content,/昨日の配達/);
   return {ok:false,status:503,body:{cancel:async()=>{}}};
  };
  const result=await game.turn('食堂を探す');assert.deepEqual(result.warnings,['gm_unavailable']);assert.equal(result.state.turns.at(-1).can_rollback,true);assert.equal(result.state.cash,340);
  assert.equal(gmCalls,1);assert.equal(worldCalls,1);assert.equal(game.recentTurns().length,2);
 }finally{globalThis.fetch=original;config.disableLlm=disabled;store.close();rmSync(dir,{recursive:true,force:true});}
});
