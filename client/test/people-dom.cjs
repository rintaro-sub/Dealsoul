const {JSDOM}=require(process.env.DEALSOUL_JSDOM_MODULE||'jsdom');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const dist=process.env.DEALSOUL_TEST_DIST||path.resolve(__dirname,'../dist');
const code=fs.readFileSync(dist+'/assets/'+fs.readdirSync(dist+'/assets').find(n=>n.endsWith('.js')),'utf8');
const css=fs.readFileSync(dist+'/assets/'+fs.readdirSync(dist+'/assets').find(n=>n.endsWith('.css')),'utf8');
const tick=()=>new Promise(r=>setTimeout(r,25));
async function run(width){
 const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test/dealsoul/',runScripts:'outside-only',pretendToBeVisual:true}),w=dom.window;
 Object.defineProperty(w,'innerWidth',{value:width,writable:true});
 w.TextDecoder=TextDecoder;w.TextEncoder=TextEncoder;w.AbortController=AbortController;w.Response=Response;w.Headers=Headers;
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 const profile={species:'ドワーフ',apparent_age:'中年ほど',appearance:'短いひげ。',attire:'革の前掛け。',first_impression:'作業に慣れていそう。'};
 const state={day:1,cash:340,slot_name:'朝',location_id:'port',player_name:'QA',entities:[{id:'port',kind:'place',name:'港',discovered:true},{id:'mina',kind:'npc',name:'ミナ',public_profile:{species:'精霊',apparent_age:'少女の姿'}},{id:'npc',kind:'npc',name:'カイ',met:true,public_profile:profile,note:'保存済み'}],turns:[{id:1,input:'話そう',response:{narration:'店に入る。',speech:'ミナだよ。',dialogue:[{speaker_id:'npc',text:'Hello there.',lang:'en'}]}}],skills:[]};
 let fail=true,release,posts=0,body,stream;
 w.fetch=async(url,o={})=>{
  assert(url.startsWith('/dealsoul/api/'));
  if(url.endsWith('/dashboard?compact=1'))return Response.json({state,settings:{}});
  if(url.endsWith('/session'))return Response.json({authenticated:true});
  if(url.endsWith('/learning/report'))return new Response('',{status:404});
  if(url.endsWith('/people/npc/note')){
   assert.equal(new Headers(o.headers).get('X-Dealsoul-CSRF'),'1');posts++;body=JSON.parse(o.body);if(fail)return Response.json({error:'保存失敗のテスト'},{status:500});
   await new Promise(r=>release=r);state.entities[2].note=body.note;return Response.json({note:body.note});
  }
  if(url.includes('/turns?'))return new Response(new ReadableStream({start(c){stream=c;}}),{headers:{'content-type':'text/event-stream'}});
  return new Response('',{status:404});
 };
 const query=s=>w.document.querySelector(s),click=t=>{const b=[...w.document.querySelectorAll('button')].find(b=>b.textContent===t);assert(b,t);b.click();};
 const input=(el,value)=>{Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype,'value').set.call(el,value);el.dispatchEvent(new w.Event('input',{bubbles:true}));};
 function cancel(){const e=new w.Event('cancel',{bubbles:true,cancelable:true});query('dialog').dispatchEvent(e);return e;}
 try{
  w.eval(code);await tick();await tick();
  const speaker=query('.speaker-button');assert(speaker);assert.equal(speaker.tagName,'BUTTON');assert.equal(speaker.tabIndex,0);assert.equal(speaker.getAttribute('aria-haspopup'),'dialog');assert(speaker.querySelector('.avatar.dwarf'));assert.equal(w.document.querySelectorAll('.speaker-button').length,1,'Mina/narrator/player are not NPC buttons');
  speaker.focus();speaker.click();await tick();assert(query('dialog').open);assert.equal(query('dialog').getAttribute('aria-labelledby'),'person-card-title');assert.equal(w.document.activeElement,query('.dialog-close'));assert(query('.person-card').textContent.includes('会ったときに分かる範囲'));assert(query('.person-card').textContent.includes('短いひげ。'));assert(!query('.person-card').textContent.includes('personality'));
  assert.equal(query('#npc-note').maxLength,2000);input(query('#npc-note'),'失敗でも保持するメモ');await tick();click('メモを保存');await tick();assert.equal(posts,1);assert.equal(query('#npc-note').value,'失敗でも保持するメモ');assert(query('.person-card [role=alert]').textContent.includes('保存失敗'));
  query('.dialog-close').click();await tick();speaker.click();await tick();assert.equal(query('#npc-note').value,'失敗でも保持するメモ','failed note survives reopening');
  fail=false;click('メモを保存');click('メモを保存');await tick();assert.equal(posts,2);assert(query('#npc-note').disabled);assert(cancel().defaultPrevented);assert(query('dialog').open);query('.dialog-close').click();await tick();assert(query('dialog').open);release();await tick();assert(query('.person-card [role=status]').textContent.includes('保存しました'));assert.equal(body.note,'失敗でも保持するメモ');
  cancel();await tick();assert(!query('dialog').open);assert.equal(w.document.activeElement,speaker,'focus returns to speaker');
  const word=query('.word');word.click();await tick();assert(query('dialog').textContent.includes('語彙に保存する'));assert(!query('.person-card'),'word action does not open NPC card');query('.dialog-close').click();await tick();
  [...w.document.querySelectorAll('nav button')].find(b=>b.textContent.includes('人物')).click();await tick();const entry=[...w.document.querySelectorAll('.people-list button')].find(b=>b.textContent.includes('カイ'));entry.focus();assert.equal(entry.tagName,'BUTTON');entry.click();await tick();assert.equal(query('#npc-note').value,'失敗でも保持するメモ');assert(query('.person-card').textContent.includes(profile.first_impression));
  query('.dialog-close').click();await tick();[...w.document.querySelectorAll('.people-list button')].find(b=>b.textContent.includes('ミナ')).click();await tick();assert(query('.person-card').textContent.includes('MINA'));assert(!query('.person-card').textContent.includes('金虎会'));query('.dialog-close').click();await tick();
  [...w.document.querySelectorAll('nav button')].find(b=>b.textContent.includes('物語')).click();await tick();input(query('#message'),'途中表示');await tick();query('.composer').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await tick();const event=(event,data)=>stream.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
  event('turn',{route:'gm'});event('narration',{delta:'早い文章'});await tick();assert(query('.provisional').textContent.includes('未確定'));assert(query('.messages').textContent.includes('早い文章'));
  event('reset',{});event('narration',{delta:'再生成'});await tick();assert(!query('.messages').textContent.includes('早い文章'));event('committed',{narration:'確定した文章',route:'gm'});event('state',{state});stream.close();await tick();await tick();assert(!query('.provisional'));assert(query('.messages').textContent.includes('確定した文章'));
  assert(css.includes('600px'));assert(css.includes('grid-template-columns:1fr'));assert(css.includes('focus-visible'));
 }finally{dom.window.close();}
}
(async()=>{for(const width of [360,1280])await run(width);console.log('PEOPLE DOM PASS: 360/1280 viewport DOM, native keyboard-focusable speaker/list buttons, shared accessible card, focus return and cancel, Mina separation, word action isolation, note failure retention/success/double-submit/close guard, provisional/reset/committed streaming. Layout pixels are not measured by JSDOM.');})().catch(e=>{console.error(e);process.exitCode=1;});
