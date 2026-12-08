const {JSDOM}=require(process.env.DEALSOUL_JSDOM_MODULE||'jsdom');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const dist=process.env.DEALSOUL_TEST_DIST||path.resolve(__dirname,'../dist');
const code=fs.readFileSync(dist+'/assets/'+fs.readdirSync(dist+'/assets').find(n=>n.endsWith('.js')),'utf8');
const tick=()=>new Promise(r=>setTimeout(r,35));
(async()=>{
 for(const height of [640,420]){
  const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test/dealsoul/',runScripts:'outside-only',pretendToBeVisual:true}),w=dom.window;
  Object.assign(w,{TextDecoder,TextEncoder,Response,Headers,AbortController});Object.defineProperty(w,'innerWidth',{value:360});
  const viewport=new w.EventTarget();viewport.height=height;viewport.offsetTop=0;Object.defineProperty(w,'visualViewport',{value:viewport});
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
  let dashboards=0,stream,prompted=0;
  const state={game_id:'fixture',day:2,slot_name:'昼',cash:340,location_id:'port',entities:[{id:'port',kind:'place',name:'港'},{id:'npc',kind:'npc',name:'カイ',met:true}],turns:[{id:1,input:'こんにちは',response:{dialogue:[{speaker_id:'npc',text:'Hello.',lang:'en'}]}}],skills:[],ventures:[],report:{period:{end:2}}};
  const envelope=()=>({state,reconciled:true,settings:{},learning:{skills:[],reviews:[]},milestones:[]});
  w.fetch=async(url,o={})=>{
   assert.equal(o.cache,'no-store');
   if(url.endsWith('/dashboard?compact=1')){dashboards++;return Response.json(envelope());}
   if(url.endsWith('/session'))return Response.json({authenticated:true});
   if(url.includes('/turns?'))return new Response(new ReadableStream({start(c){stream=c;}}),{headers:{'content-type':'text/event-stream'}});
   throw new Error('unexpected extra fetch '+url);
  };
  const q=s=>w.document.querySelector(s),tab=t=>[...w.document.querySelectorAll('nav button')].find(b=>b.textContent.includes(t)).click();
  try{
   w.eval(code);await tick();await tick();assert.equal(dashboards,1);
   viewport.height=280;viewport.offsetTop=12;viewport.dispatchEvent(new w.Event('resize'));await tick();
   assert.equal(w.document.documentElement.style.getPropertyValue('--viewport-height'),'280px');assert.equal(w.document.documentElement.style.getPropertyValue('--viewport-top'),'12px');
   assert(!q('.mobile-records'),'records do not cover chat');assert(q('.speaker-button .speaker-help'));assert(q('.speaker-button').getAttribute('aria-label').includes('人物カード'));
   const ready=new w.Event('beforeinstallprompt',{cancelable:true});ready.prompt=async()=>prompted++;ready.userChoice=Promise.resolve({outcome:'accepted'});w.dispatchEvent(ready);
   tab('設定');await tick();const install=[...w.document.querySelectorAll('button')].find(b=>b.textContent==='Dealsoul をインストール');assert(install,'prompt captured before entering settings');install.click();await tick();assert.equal(prompted,1);
   tab('物語');await tick();const input=q('#message');Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype,'value').set.call(input,'配達の相談');input.dispatchEvent(new w.Event('input',{bubbles:true}));await tick();
   q('.composer').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await tick();
   state.turns.push({id:2,input:'配達の相談',response:{narration:'確定した配達',dialogue:[{speaker_id:'npc',text:'Tomorrow.',lang:'en'}]}});state.cash=330;
   stream.enqueue(new TextEncoder().encode(`event: committed\ndata: {"narration":"確定した配達","route":"gm"}\n\nevent: state\ndata: ${JSON.stringify(envelope())}\n\n`));stream.close();await tick();await tick();
   assert.equal(dashboards,1,'no dashboard/report/metrics request after complete final state');assert(q('.messages').textContent.includes('確定した配達'));assert(q('.statusbar').textContent.includes('銅30'));assert.equal(q('#message').value,'');
   Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype,'value').set.call(input,'オフラインの下書き');input.dispatchEvent(new w.Event('input',{bubbles:true}));await tick();w.dispatchEvent(new w.Event('offline'));await tick();assert(q('.banner').textContent.includes('未接続'));assert(q('.composer .primary').disabled);assert.equal(input.value,'オフラインの下書き');
   assert([...Array(w.sessionStorage.length)].some((_,i)=>w.sessionStorage.getItem(w.sessionStorage.key(i)).includes('オフラインの下書き')));
   tab('学習');await tick();assert(q('.rank-records'));tab('設定');await tick();assert(q('.install-app').textContent.includes('Safari'));
  }finally{dom.window.close();}
 }
 console.log('MOBILE/RECONCILE DOM PASS: 360px, short viewport/keyboard event, speaker accessibility, early install prompt, one initial fetch, zero post-stream fetches, committed history/cash, offline blocked send and retained draft. Pixel layout and physical keyboard remain unverified.');
})().catch(e=>{console.error(e);process.exitCode=1;});
