const {JSDOM}=require(process.env.DEALSOUL_JSDOM_MODULE||'jsdom');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const dist=process.env.DEALSOUL_TEST_DIST||path.resolve(__dirname,'../dist');
const code=fs.readFileSync(dist+'/assets/'+fs.readdirSync(dist+'/assets').find(n=>n.endsWith('.js')),'utf8');
const tick=()=>new Promise(r=>setTimeout(r,40));
(async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test/dealsoul/',runScripts:'outside-only',pretendToBeVisual:true}),w=dom.window;
 Object.assign(w,{TextDecoder,TextEncoder,Response,Headers,AbortController});w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 let confirmations=0,approve=true;w.confirm=()=>{confirmations++;return approve;};
 let state={game_id:'retry-fixture',revision:'r1',day:1,slot:0,cash:340,entities:[],turns:[
  {id:1,route:'gm',input:'旧発言',can_rollback:false,response:{narration:'旧応答'}},
  {id:2,route:'mina',input:'ミナに相談',response:{speech:'相談の応答'}},
  {id:3,route:'mina',input:'automatic',response:{automatic:true,speech:'自動応答'}},
  {id:4,route:'gm',input:'町へ向かう',can_rollback:true,response:{narration:'検証で応答を確定できませんでした。',warnings:['gm_output_rejected']}}
 ]};
 const envelope=()=>({state,reconciled:true,settings:{},learning:{skills:[],reviews:[]},milestones:[]});
 const requests=[];let stream;
 w.fetch=async(url,o={})=>{
  if(url.endsWith('/dashboard?compact=1'))return Response.json(envelope());
  if(url.endsWith('/session'))return Response.json({authenticated:true});
  if(url.includes('/turns?')){requests.push(JSON.parse(o.body));return new Response(new ReadableStream({start(c){stream=c;}}),{headers:{'content-type':'text/event-stream'}});}
  throw Error('unexpected request');
 };
 const q=s=>w.document.querySelector(s),buttons=text=>[...w.document.querySelectorAll('button')].filter(b=>b.textContent===text),type=(el,text)=>{Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype,'value').set.call(el,text);el.dispatchEvent(new w.Event('input',{bubbles:true}));};
 async function finish(){stream.enqueue(new TextEncoder().encode(`event: committed\ndata: {"narration":"確定文","route":"gm"}\n\nevent: state\ndata: ${JSON.stringify(envelope())}\n\n`));stream.close();await tick();await tick();}
 try{
  w.eval(code);await tick();await tick();assert.equal(buttons('再実行').length,1);assert.equal(buttons('編集してやり直す').length,1);assert(q('.turn-tools').textContent.includes('記録がない'));assert(!q('.messages').textContent.includes('automatic'));
  type(q('#message'),'保持する下書き');await tick();const retry=buttons('再実行')[0];retry.click();retry.click();await tick();assert.equal(requests.length,1);assert.equal(requests[0].turn_id,4);assert.equal(requests[0].expected_revision,'r1');assert(!('edit_input'in requests[0]));assert.equal(confirmations,0);assert(buttons('再実行')[0].disabled);
  state={...state,revision:'r2',turns:state.turns.map(t=>t.id===4?{...t,response:{narration:'成功'}}:t)};await finish();assert.equal(buttons('再実行').length,0);assert.equal(q('#message').value,'保持する下書き');assert.equal(q('.messages').textContent.split('町へ向かう').length-1,1);
  buttons('編集してやり直す')[0].click();await tick();type(q('.turn-editor textarea'),'旧市街へ向かう');await tick();assert([...Array(w.sessionStorage.length)].some((_,i)=>w.sessionStorage.getItem(w.sessionStorage.key(i)).includes('旧市街へ向かう')));
  approve=false;buttons('確認してやり直す')[0].click();await tick();assert.equal(requests.length,1);assert.equal(q('.turn-editor textarea').value,'旧市街へ向かう');
  approve=true;const edit=buttons('確認してやり直す')[0];edit.click();edit.click();await tick();assert.equal(requests.length,2);assert.equal(requests[1].edit_input,'旧市街へ向かう');assert.equal(requests[1].expected_revision,'r2');
  state={...state,revision:'r3',turns:state.turns.map(t=>t.id===4?{...t,input:'旧市街へ向かう',response:{narration:'編集後の確定'}}:t)};await finish();assert(!q('.turn-editor'));assert(q('.messages').textContent.includes('編集後の確定'));assert(!q('.messages').textContent.includes('町へ向かう'));assert.equal(q('#message').value,'保持する下書き');
  buttons('編集してやり直す')[0].click();await tick();type(q('.turn-editor textarea'),'停止しても保持');await tick();buttons('確認してやり直す')[0].click();await tick();buttons('表示を停止')[0].click();stream.error(new w.DOMException('stopped','AbortError'));await tick();await tick();assert.equal(q('.turn-editor textarea').value,'停止しても保持');assert(buttons('確認してやり直す')[0].disabled);assert(q('.banner.error').textContent.includes('サーバー処理は取り消されません'));assert.equal(q('#message').value,'保持する下書き');
  buttons('状態を確認')[0].click();await tick();await tick();assert(!buttons('確認してやり直す')[0].disabled);assert.equal(requests.length,3);
 }finally{dom.window.close();}
 console.log('RETRY/ROLLBACK DOM PASS: retry, same-ID reconciliation, inline edit, confirmation cancellation, draft persistence, duplicate submit, stop/reconcile, legacy and Mina exclusions.');
})().catch(e=>{console.error(e);process.exitCode=1;});
