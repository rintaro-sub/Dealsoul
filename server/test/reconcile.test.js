import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {GameStore} from '../src/db.js';
import {Game} from '../src/game.js';
import {Services} from '../src/services.js';
import {gzipSync} from 'node:zlib';
// Reproducible synthetic history; no live database, network or credentials.
export function payloadFixture(){
 const dir=mkdtempSync('/tmp/dealsoul-payload-'),store=new GameStore(dir+'/fixture.sqlite'),services=new Services(store),game=new Game(store,{services});
 for(let i=0;i<40;i++)game.recordTurn('gm','港で配達の予定を確認する '+i,{narration:'港では店主が帳簿を開き、次の配達を待っている。'.repeat(5),dialogue:[{speaker_id:'tina',lang:'en',text:'Please deliver the order tomorrow morning. '.repeat(4)}],actions:[],new_facts:[],new_memories:[],checks:[],time_cost:0});
 const before=services.publicResponse(services.dashboard()),after=services.reconcile(),report=services.learning.weeklyReport(1);
 const bytes=x=>Buffer.byteLength(JSON.stringify(x)),gzip=x=>gzipSync(JSON.stringify(x)).length;
 const measurements={fixture:'40 synthetic bilingual turns; initial fixed world; no ventures',before:{initialRequests:2,initialBytes:bytes(before)+bytes(report),postTurnRequests:2,postTurnBytes:bytes({state:before.state})+bytes(before)+bytes(report)},after:{initialRequests:1,initialBytes:bytes(after),postTurnRequests:0,postTurnBytes:bytes(after),gzipSnapshotBytes:gzip(after)}};
 return {store,services,before,after,measurements,close:()=>{store.close();rmSync(dir,{recursive:true,force:true});}};
}
test('compact reconcile keeps history, achievements, drafts, learning and finances while eliminating duplicate payload',()=>{
 const f=payloadFixture();try{
  assert.equal(f.after.reconciled,true);assert.equal(f.after.state.turns.length,40);
  assert(!JSON.stringify(f.after).includes('response_json'));assert(f.after.state.report.period);
  for(const key of ['milestones','settings','learning','opportunities'])assert.deepEqual(f.after[key],f.before[key]);
  for(const key of ['ledger','financials','memories','facts','summaries','needs','deal_drafts','inventory','skills','thinking_holes'])assert.deepEqual(f.after.state[key],f.before.state[key]);
  assert.deepEqual(f.after.state.turns.map(t=>t.response),f.before.state.turns.map(t=>t.response));
  assert(f.measurements.after.initialBytes<f.measurements.before.initialBytes);
  assert(f.measurements.after.postTurnBytes<f.measurements.before.postTurnBytes*.6);
  console.log('PAYLOAD_FIXTURE '+JSON.stringify(f.measurements));
 }finally{f.close();}
});
