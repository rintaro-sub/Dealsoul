import test from 'node:test';
import {randomBytes} from 'node:crypto';
import {createAuth} from '../../server/src/auth.js';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {GameStore} from '../../server/src/db.js';
import {Game} from '../../server/src/game.js';
import {saveSnapshot,loadSnapshot} from '../../server/src/persistence.js';
import {routeApi} from '../../server/src/routes.js';
import * as api from '../src/api.ts';
import {messagesFrom,hasBreach} from '../src/model.ts';
const directory=mkdtempSync(path.join(tmpdir(),'dealsoul-expanded-client-'));
const store=new GameStore(path.join(directory,'game.sqlite'));
const game=new Game(store,{llm:{mina:async()=>({speech:'ヒント',learning_items:[],skill_updates:[],hole_updates:[]}),tiger:async()=>({text:'How will you earn 100 copper?'})}}),services=game.services;
const original=globalThis.fetch;
const testToken=randomBytes(32).toString('hex');
let cookie='';
const authorize=createAuth({accessToken:testToken,sessionPath:path.join(directory,'sessions.sqlite')},{readJson:async req=>JSON.parse(req.body || '{}'),sendJson:(res,status,data)=>{res.response=Response.json(data,{status});}});
// Real route dispatch and SQLite; no socket listeners, providers or production database.
globalThis.fetch=async(url,options={})=>{
 let response;
 try{
 const headers={host:'localhost',origin:'https://localhost',...Object.fromEntries(new Headers(options.headers))};
 if(options.credentials==='same-origin' && cookie)headers.cookie=cookie;
 const req={method:options.method || 'GET',headers,body:options.body,socket:{remoteAddress:'127.0.0.1',encrypted:true}};
 const res={setHeader(name,value){if(name==='Set-Cookie'){assert.match(value,/HttpOnly/);assert.match(value,/Secure/);assert.match(value,/SameSite=Strict/);cookie=value.split(';')[0];}}};
 if(await authorize(req,res,new URL(url,'https://localhost')))return res.response;
 await routeApi({method:options.method || 'GET'},{},new URL(url,'http://localhost'),{store,game,services,readJson:async()=>JSON.parse(options.body || '{}'),readBody:async()=>Buffer.from(await options.body.arrayBuffer()),saveSnapshot:async s=>{response=new Response(await saveSnapshot(s));},loadSnapshot,sendJson:(_res,status,data)=>{response=Response.json(data,{status});}});return response || new Response('',{status:404});}
 catch(e){return Response.json({error:e.message},{status:e.status || 400});}
};
test('actual auth requires login and exchanges a temporary test credential for an HttpOnly cookie',async()=>{
 await assert.rejects(api.getSnapshot(),api.AuthError);
 await assert.rejects(api.login(randomBytes(24).toString('hex')),api.AuthError);
 await api.login(testToken);assert(cookie.startsWith('__Host-dealsoul-session='));assert.equal((await api.sessionStatus()).authenticated,true);
});
test('actual expanded dashboard restores histories, financials, discoveries and learning',async()=>{
 services.people.updatePlayer('tina',{trust:3},'Remember the promise');
 game.recordTurn('gm','Hello',{dialogue:[{speaker_id:'tina',lang:'ja',text:'ようこそ'}]});
 game.recordTurn('mina','internal grading',{automatic:true,speech:'振り返り'});
 const snapshot=await api.getSnapshot();
 assert.equal(snapshot.financials.assets.cash,340);assert.equal(snapshot.financials.income_statement.net_income,0);
 assert.equal(snapshot.entities.find(e=>e.id==='tina').met,true);assert(snapshot.memories.some(m=>m.text==='Remember the promise'));
 assert.deepEqual(messagesFrom(snapshot.turns).map(m=>m.text),['Hello','ようこそ','振り返り']);assert(snapshot.ledger.length);assert(snapshot.report.period);
});
test('vocabulary, enforced settings, reviews and correction log use actual routes',async()=>{
 const {word}=await api.post('/vocabulary',{term:'payment',context:'Payment is due.',note:'支払い'});
 await api.putSettings({reflection_enabled:false,english_correction:false,english_difficulty:'advanced'});
 const domain=store.state().skills[0].domain;
 const {review}=await api.post('/learning/review',{domain,prompt:'2 + 2?',answer:'4'});
 assert.equal((await api.post(`/learning/review/${review.id}/answer`,{answer:'3'})).correct,false);
 assert.equal((await api.post(`/learning/review/${review.id}/answer`,{answer:'4'})).correct,true);
 services.learning.applyMina({skill_updates:[],hole_updates:[],learning_items:[{kind:'english_correction',original:'Pay yesterday',correction:'Paid yesterday',reason:'past tense'}]});
 const snapshot=await api.getSnapshot();assert(snapshot.vocabulary.some(w=>w.id===word.id));assert.equal(snapshot.settings.english_difficulty,'advanced');assert.equal(snapshot.settings.reflection_enabled,false);assert(!snapshot.reviews.some(r=>r.id===review.id));assert(snapshot.learning_log.some(r=>r.kind==='correction'));
 await api.deleteWord(word.id);assert(!(await api.getSnapshot()).vocabulary.some(w=>w.id===word.id));
});
test('server-derived SaaS metrics keep unresolved LTV null',async()=>{
 const {venture}=await api.post('/ventures',{name:'月額帳簿',spec:{purpose:'Bookkeeping',user:'Merchant',input:'Sales',output:'Ledger'},model:'subscription',price:0,monthly_price:100});
 const snapshot=await api.getSnapshot(),metrics=snapshot.ventures.find(v=>v.id===venture.id).metrics;
 assert.equal(metrics.mrr,0);assert.equal(metrics.ltv,null);assert.equal(metrics.support_hours,0);
});
test('explicit Deal confirmation, immutable terms and breach remain enforced',async()=>{
 const {draft}=await api.post('/deals/propose',{counterparty_id:'tina',language:'en',terms:{title:'食事',obligations:{player:'pay 8 copper',tina:'provide meal'},payment:'8 copper',due_day:2}});
 await assert.rejects(api.post(`/deals/${draft.id}/seal`,{confirmation:''}),/confirmation/);
 const {deal}=await api.post(`/deals/${draft.id}/seal`,{confirmation:'Deal'});assert.equal(deal.state,'sealed');
 assert.throws(()=>store.db.prepare('UPDATE deals SET due_day=3 WHERE id=?').run(deal.id),/immutable/);
 const {draft:blocked}=await api.post('/deals/propose',{counterparty_id:'tina',terms:{title:'blocked',obligations:{player:'pay'}}});
 store.db.prepare('UPDATE game_state SET breach_until=2 WHERE id=1').run();assert(hasBreach(store.state()));await assert.rejects(api.post(`/deals/${blocked.id}/seal`,{confirmation:'Deal'}),/breach/);store.db.prepare('UPDATE game_state SET breach_until=0 WHERE id=1').run();
});
test('interview opening and timeout allowance survive snapshot reload',async()=>{
 const result=await api.post('/pitches',{tiger_id:'edward_hargrave',plan:'Request 100 copper for bookkeeping.'});assert.equal(result.opening.dialogue[0].lang,'en');
 await api.post(`/pitches/${result.pitch.id}/timeout`,{});await api.post(`/pitches/${result.pitch.id}/timeout`,{});
 const snapshot=await api.getSnapshot();assert.equal(snapshot.pitch_sessions[0].timeouts_used,2);assert.equal(snapshot.pitch_sessions[0].status,'active');
 const before=store.db.prepare('SELECT timeouts_used FROM pitch_sessions WHERE id=?').get(result.pitch.id).timeouts_used;
 await api.post(`/pitches/${result.pitch.id}/timeout`,{});assert.equal(store.db.prepare('SELECT timeouts_used FROM pitch_sessions WHERE id=?').get(result.pitch.id).timeouts_used,before);
});
test('SQLite export/import restores vocabulary, settings, history and pitch usage',async()=>{
 await api.post('/vocabulary',{term:'persisted',context:'Included in SQLite',note:'saved'});
 const bytes=await (await fetch('/api/save',{credentials:'same-origin'})).arrayBuffer();
 await api.post('/vocabulary',{term:'discarded'});await api.putSettings({english_difficulty:'beginner'});
 await api.importSave(new File([bytes],'game.sqlite'));
 const snapshot=await api.getSnapshot();assert(snapshot.vocabulary.some(w=>w.term==='persisted'));assert(!snapshot.vocabulary.some(w=>w.term==='discarded'));assert.equal(snapshot.settings.english_difficulty,'advanced');assert(snapshot.turns.length);assert.equal(snapshot.pitch_sessions[0].timeouts_used,2);
});
test('actual session DELETE revokes access without replaying any mutation',async()=>{
 await api.logout();await assert.rejects(api.get('/state'),api.AuthError);
 await api.logout(); // expired-session logout is idempotent in the client
});
test.after(()=>{globalThis.fetch=original;store.close();rmSync(directory,{recursive:true,force:true});});
