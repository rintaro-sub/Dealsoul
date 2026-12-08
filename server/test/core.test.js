import test from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, mkdtempSync } from 'node:fs';
import path from 'node:path';
import { GameStore } from '../src/db.js';
import { Game, validateGmOutput } from '../src/game.js';
import { saveSnapshot, loadSnapshot } from '../src/persistence.js';

const testDir=mkdtempSync('/tmp/dealsoul-core-');
const dbPath=path.join(testDir,'test.sqlite');
const cleanup=()=>{ for(const ext of ['', '-wal','-shm']) rmSync(dbPath+ext,{force:true}); };
const store=new GameStore(dbPath);
const game=new Game(store);
const valid=()=>({narration:'テスト',dialogue:[],actions:[],new_entities:[],new_facts:[],new_memories:[],checks:[],time_cost:0,mode_change:null});

test('initial state, fixed NPCs, debt and opening ledger',()=>{
  const s=store.state();
  assert.equal(s.cash,340); assert.equal(s.loans[0].amount_due,11500); assert.equal(s.loans[0].due_day,90);
  assert.equal(s.entities.filter(e=>e.kind==='npc').length,14);
  assert.equal(s.financials.assets,4340); assert.equal(s.financials.liabilities,10000);
  assert.equal(s.inventory.find(i=>i.item_id==='old_cart').quantity,1);
});

test('rejects purchases above cash and Japanese from English-only NPC',()=>{
  const over=valid(); over.actions=[{type:'buy',item_id:'magic_board',item_name:'魔導盤',quantity:1,unit_price:2000,counterparty_id:'glad_ironheart'}];
  assert.throws(()=>validateGmOutput(over,store),/exceeds available cash/);
  const japanese=valid(); japanese.dialogue=[{speaker_id:'mary_stone',lang:'en',text:'分からない'}];
  assert.throws(()=>validateGmOutput(japanese,store),/used Japanese/);
  const mina=valid(); mina.dialogue=[{speaker_id:'mina',lang:'ja',text:'だめ'}];
  assert.throws(()=>validateGmOutput(mina,store),/cannot write Mina/);
});

test('valid buy updates inventory and double-entry cash atomically',()=>{
  const out=valid(); out.actions=[{type:'buy',item_id:'black_bread',item_name:'黒パン',quantity:2,unit_price:2,counterparty_id:'tina'}];
  validateGmOutput(out,store); store.transaction(()=>game.applyOutput(out,'test'));
  assert.equal(store.cash(),336); assert.equal(store.db.prepare("SELECT quantity FROM inventory WHERE item_id='black_bread'").get().quantity,2);
  assert.equal(store.db.prepare('SELECT COUNT(*) n FROM (SELECT tx_id,SUM(debit) d,SUM(credit) c FROM ledger GROUP BY tx_id HAVING d<>c)').get().n,0);
});

test('draft requires explicit Deal confirmation and sealed terms are immutable',()=>{
  const draft=game.proposeDeal({counterparty_id:'tina',drafter_id:'player',language:'ja',terms:{title:'食事の支払い',obligations:{player:'銅8を支払う',tina:'食事を出す'},payment:'銅8',duration:'即時',due_day:2}});
  assert.throws(()=>game.sealDeal(draft.id,'同意'),/explicit confirmation/);
  const deal=game.sealDeal(draft.id,'Deal');
  assert.equal(deal.terms.title,'食事の支払い');
  assert.throws(()=>store.db.prepare('UPDATE deals SET terms_json=? WHERE id=?').run('{}',deal.id),/immutable/);
  assert.throws(()=>store.db.prepare('DELETE FROM deals WHERE id=?').run(deal.id),/cannot be deleted/);
});

test('LLM-disabled turns preserve numbers and Mina failure stays isolated',async()=>{
  const before=store.cash(); const gm=await game.turn('ティナと雑談する');
  assert.equal(gm.warnings[0],'gm_unavailable'); assert.equal(gm.state.cash,before); assert.equal(gm.state.day,1);
  const mina=await game.turn('ミナ、帳簿を見て');
  assert.equal(mina.route,'mina'); assert.equal(mina.warnings[0],'mina_unavailable'); assert.equal(mina.state.cash,before);
});

test('SQLite snapshot round trip',async()=>{
  const snapshot=await saveSnapshot(store);
  assert.equal(snapshot.subarray(0,16).toString(),'SQLite format 3\0');
  store.reset('別の名前'); assert.equal(store.state().player_name,'別の名前');
  await loadSnapshot(store,snapshot);
  assert.equal(store.state().player_name,'名無し'); assert.equal(store.cash(),336);
});

test.after(()=>{store.close();cleanup();rmSync(testDir,{recursive:true,force:true});});
