import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {GameStore} from '../src/db.js';
import {Game,sanitizeChoices,validateGmOutput} from '../src/game.js';
import {Services} from '../src/services.js';
import {objectives} from '../src/objectives.js';

function fixture(){
 const dir=mkdtempSync('/tmp/dealsoul-objectives-'),store=new GameStore(dir+'/t.sqlite'),services=new Services(store),game=new Game(store,{services});
 return {store,services,game,close:()=>{store.close();rmSync(dir,{recursive:true,force:true});}};
}
const gm=(over={})=>({narration:'港を歩いた。',dialogue:[],actions:[],new_entities:[],new_facts:[],new_memories:[],checks:[],time_cost:0,mode_change:null,...over});

test('objectives start at the first step and only advance on persisted evidence',()=>{
 const f=fixture();try{
  let o=objectives(f.store);
  assert.equal(o.current.id,'look');assert.equal(o.goal.amount,11500);assert.equal(o.goal.due_day,90);assert.equal(o.goal.days_left,89);assert.equal(o.goal.cash,340);
  assert.equal(o.cleared,0);assert(o.total>10);
  // Narration alone completes "look" but not "talk"; a spoken line completes "talk".
  f.game.recordTurn('gm','港を見る',gm());
  o=objectives(f.store);assert.equal(o.current.id,'talk');
  f.game.recordTurn('gm','ティナと話す',gm({dialogue:[{speaker_id:'tina',lang:'ja',text:'いらっしゃい'}]}));
  f.game.recordTurn('gm','宿へ',gm({actions:[{type:'move',location_id:'harbor_lamp'}]}));
  o=objectives(f.store);assert.equal(o.current.chapter_id,'first_coin');assert.equal(o.chapters[0].done,true);
  // Mina routes never count as evidence for world steps.
  const fresh=fixture();try{fresh.game.recordTurn('mina','ミナ',{speech:'やあ',dialogue:[{speaker_id:'tina',lang:'ja',text:'x'}]});assert.equal(objectives(fresh.store).current.id,'look');}finally{fresh.close();}
  // The dashboard and compact reconcile both carry objectives.
  assert.equal(f.services.dashboard().state.objectives.current.chapter_id,'first_coin');
  assert.equal(f.services.reconcile().state.objectives.current.chapter_id,'first_coin');
 }finally{f.close();}
});

test('suggested choices are sanitized and never make a GM turn fail',()=>{
 assert.deepEqual(sanitizeChoices(undefined),[]);
 assert.deepEqual(sanitizeChoices('x'),[]);
 const out=sanitizeChoices([{label:'聞く',input:'ティナに聞く'},{label:'',input:'空'},{label:'重複',input:'ティナに聞く'},{label:'ミナ',input:'ミナ、助けて'},null,{label:'a',input:'b'},{label:'c',input:'d'},{label:'e',input:'f'}]);
 assert.deepEqual(out.map(c=>c.input),['ティナに聞く','b','d','f']);
 const f=fixture();try{
  const o=validateGmOutput(gm({choices:[{label:'x'.repeat(100),input:'港を歩く'},{label:'市場へ',input:'市場の値段を聞く'}]}),f.store,'港を見る');
  assert.deepEqual(o.choices,[{label:'市場へ',input:'市場の値段を聞く'}]);
  assert.deepEqual(validateGmOutput(gm(),f.store,'港を見る').choices,[]);
 }finally{f.close();}
});
