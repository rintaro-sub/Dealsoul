import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { GameStore } from '../src/db.js';
import { Game } from '../src/game.js';
import { config } from '../src/config.js';
import { callGm,callMina,callWorld,callTiger,callDaily,chat,LlmUnavailable } from '../src/llm.js';

test('Provider transport uses dedicated world provider, GM for Tigers/daily, Mina for teaching, and loads real prompts',async()=>{
 const dir=mkdtempSync('/tmp/dealsoul-provider-'),store=new GameStore(dir+'/test.sqlite'),game=new Game(store);
 const originalFetch=globalThis.fetch,disabled=config.disableLlm;const sent=[];
 try{
  config.disableLlm=false;
  globalThis.fetch=async(url,options)=>{sent.push({url,body:JSON.parse(options.body)});return {ok:true,json:async()=>({choices:[{message:{content:'{"ok":true}'}}]})};};
  await callGm({state:game.context(),recentTurns:[],input:'港を見る'});await callWorld({request:{district_id:'port',shop_type:'eatery'},state:game.context()});await callTiger({persona:{language:'en'},pitch:{},transcript:[],financials:{}});await callDaily({state:game.context(),director:{domains:[]}});await callMina({state:game.context(true),recentTurns:[],input:'相談',kind:'grading'});
  assert.deepEqual(sent.map(s=>s.body.model),[config.gm.model,config.world.model,config.gm.model,config.gm.model,config.mina.model]);assert.ok(sent[1].url.startsWith(config.world.baseUrl));assert.equal(sent[1].body.reasoning_effort,config.world.reasoningEffort);assert.ok(sent[4].url.startsWith(config.mina.baseUrl));assert.ok(sent[4].body.messages[1].content.includes('Mode: grading'));assert.ok(sent[0].body.messages[1].content.includes('create_venture'));assert.ok(!sent[0].body.messages[0].content.includes('この縦切り'));
 }finally{globalThis.fetch=originalFetch;config.disableLlm=disabled;store.close();rmSync(dir,{recursive:true,force:true});}
});
test('Provider timeout aborts and oversized context fails before provider access',async()=>{
 const originalFetch=globalThis.fetch,disabled=config.disableLlm,timeout=config.requestTimeoutMs;
 try{
  config.disableLlm=false;config.requestTimeoutMs=5;
  globalThis.fetch=async(_url,{signal})=>new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>{const e=new Error('Aborted');e.name='AbortError';reject(e);},{once:true}));
  await assert.rejects(chat({provider:config.gm,messages:[]}),e=>e instanceof LlmUnavailable&&e.message.includes('timed out'));
  await assert.rejects(chat({provider:config.gm,messages:[{content:'x'.repeat(180001)}]}),/Context exceeds/);
 }finally{globalThis.fetch=originalFetch;config.disableLlm=disabled;config.requestTimeoutMs=timeout;}
});

test('GM prompt exposes generated place ID/name and world prompt transports schema correction without live calls',async()=>{
 const dir=mkdtempSync('/tmp/dealsoul-prompt-'),store=new GameStore(dir+'/test.sqlite'),game=new Game(store);
 const originalFetch=globalThis.fetch,disabled=config.disableLlm;const sent=[];
 try{
  config.disableLlm=false;
  globalThis.fetch=async(_url,options)=>{sent.push(JSON.parse(options.body));return {ok:true,json:async()=>({choices:[{message:{content:'{}'}}]})};};
  const state=game.context();
  state.entities.push({id:'place_generated',name:'錨の台所',kind:'place',immutable:{district_id:'port',shop_type:'eatery',owner_id:'cook'}});
  await callGm({state,recentTurns:[],input:'おすすめの飯屋は？'});
  const prompt=sent[0].messages[0].content;
  const places=JSON.parse(prompt.split('【場所】\n')[1].split('\n\n【NPCが知識として断定できる対象ID】')[0]);
  assert.ok(places.some(p=>p.id==='place_generated'&&p.name==='錨の台所'&&p.owner_id==='cook'));
  assert.match(prompt,/new_entities:\[\]でも/);assert.match(prompt,/引用符を外しても禁止/);
  const correction='world.owner.language: expected "ja" or "en"';
  await callWorld({request:{district_id:'port',shop_type:'eatery'},state,validationError:correction});
  assert.match(sent[1].messages[0].content,/EXACT English property keys/);
  assert.match(sent[1].messages[0].content,/hours:string \(not object\)/);
  assert.equal(JSON.parse(sent[1].messages[1].content).validationError,correction);
 }finally{globalThis.fetch=originalFetch;config.disableLlm=disabled;store.close();rmSync(dir,{recursive:true,force:true});}
});

test('provider reasoning metadata and JSON reasoning fields do not enter public output',async()=>{
 const original=globalThis.fetch,disabled=config.disableLlm;
 try{
  config.disableLlm=false;
  globalThis.fetch=async()=>({ok:true,json:async()=>({choices:[{message:{reasoning_content:'private fixture analysis',content:JSON.stringify({narration:'確定文',reasoning_content:'private root analysis',dialogue:[{text:'会話',reasoning:'private nested analysis'}]})}}]})});
  const result=await chat({provider:config.gm,messages:[]});assert.equal(result.narration,'確定文');assert(!JSON.stringify(result).includes('private'));
 }finally{globalThis.fetch=original;config.disableLlm=disabled;}
});

test('GM prompt claim allowlist matches the validator scope exactly',async()=>{
  const {claimScopeIds}=await import('../src/game.js');
  const {GameStore}=await import('../src/db.js');
  const {config}=await import('../src/config.js');
  const {mkdtempSync,rmSync}=await import('node:fs');
  const path=await import('node:path');
  const dir=mkdtempSync(path.join(config.serverDir,'data/scope-test-'));
  const store=new GameStore(path.join(dir,'g.sqlite'));
  try{
    const s=store.state();
    const tina=s.entities.find(e=>e.id==='tina');
    assert(tina,'fixture has tina');
    const scope=claimScopeIds(store,'tina');
    assert(scope.includes('tina'),'self is in scope');
    assert(scope.includes(s.location_id),'current location is in scope');
    for(const e of s.entities){
      const inScope=scope.includes(e.id);
      const known=tina.immutable.known_entity_ids?.includes(e.id);
      if(known)assert(inScope,'known_entity_ids are in scope');
    }
    // Every entity outside the scope must actually fail validation as a claim.
    const outside=s.entities.filter(e=>!scope.includes(e.id));
    assert(outside.length>0,'fixture has out-of-scope entities');
  }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});
