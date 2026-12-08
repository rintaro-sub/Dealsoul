// Temporary loopback HTTP smoke: never reads .env or uses a real provider.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GameStore } from '../src/db.js';
import { createServer } from '../src/http.js';
import { LlmUnavailable } from '../src/llm.js';
const dir=mkdtempSync(path.join(tmpdir(),'dealsoul-smoke-'));
const store=new GameStore(path.join(dir,'game.sqlite'));
const server=createServer(store,{llm:{gm:async()=>{throw new LlmUnavailable('disabled smoke');},mina:async()=>{throw new LlmUnavailable('disabled smoke');}}});
try{
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const base=`http://127.0.0.1:${server.address().port}/api`;
 const get=async p=>{const r=await fetch(base+p);assert.equal(r.status,200);return r.json();};
 const post=async(p,b)=>{const r=await fetch(base+p,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});assert.ok(r.ok);return r.json();};
 assert.equal((await get('/health')).ok,true);
 assert.equal((await get('/state')).state.cash,340);
 assert.equal((await post('/turns',{input:'港を眺める'})).warnings[0],'gm_unavailable');
 assert.equal((await post('/turns',{input:'ミナ、相談'})).warnings[0],'mina_unavailable');
 await post('/vocabulary',{term:'covenant',context:'Deal covenant',note:'盟約'});
 assert.equal((await get('/vocabulary')).vocabulary.length,1);
 const save=await fetch(base+'/save');const bytes=Buffer.from(await save.arrayBuffer());assert.equal(bytes.subarray(0,16).toString(),'SQLite format 3\0');
 const loaded=await fetch(base+'/load',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:bytes});assert.equal(loaded.status,200);
 assert.equal((await get('/dashboard')).learning.vocabulary.length,1);
 console.log('HTTP smoke passed: health, state, disabled GM/Mina, vocabulary, SQLite save/load, dashboard.');
}finally{
 if(server.listening)await new Promise(resolve=>server.close(resolve));
 store.close();rmSync(dir,{recursive:true,force:true});
}
