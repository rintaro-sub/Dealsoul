const {JSDOM}=require(process.env.DEALSOUL_JSDOM_MODULE || 'jsdom');
const fs=require('node:fs'),assert=require('node:assert/strict');
const root=require('node:path').resolve(__dirname,'..'),dist=process.env.DEALSOUL_TEST_DIST || root+'/dist';
const code=fs.readFileSync(dist+'/assets/'+fs.readdirSync(dist+'/assets').find(n=>n.endsWith('.js')),'utf8');
const css=fs.readFileSync(dist+'/assets/'+fs.readdirSync(dist+'/assets').find(n=>n.endsWith('.css')),'utf8');
const tick=()=>new Promise(r=>setTimeout(r,35));
async function harness(saved={},options={}){
 const dom=new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>',{url:'https://qa.invalid/dealsoul/',runScripts:'outside-only',pretendToBeVisual:true}),w=dom.window;
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 Object.assign(w,{TextDecoder,TextEncoder,AbortController,Response,Headers});
 let copied='',vibrations=0;Object.defineProperty(w.navigator,'clipboard',{value:{writeText:async text=>{copied=text;}}});w.navigator.vibrate=()=>{vibrations++;};w.confirm=()=>true;
 for(const [key,value] of Object.entries(saved))w.sessionStorage.setItem(key,value);
 if(options.preferences)w.localStorage.setItem('dealsoul-preferences',JSON.stringify(options.preferences));
 if(options.storageBlocked){w.Storage.prototype.setItem=function(){throw new Error('QuotaExceededError');};}
 const state={game_id:'qa-game',day:2,cash:340,slot_name:'昼',player_name:'QA',location_id:'port',entities:[{id:'port',kind:'place',name:'港',discovered:true}],skills:[],deals:[],turns:[],ventures:[]};
 const control={mode:'hold',calls:[],stream:null,authenticated:true,failRefresh:false,failImport:false,failNew:false};
 w.fetch=async(path,options={})=>{
  assert(path.startsWith('/dealsoul/api/'));assert.equal(options.credentials,'same-origin');control.calls.push([path,options.method]);
  const body=typeof options.body==='string'?JSON.parse(options.body):{};
  if(path.endsWith('/session')){if(options.method==='DELETE'){control.authenticated=false;return Response.json({});}if(options.method==='POST')control.authenticated=true;return Response.json({authenticated:control.authenticated});}
  if(!control.authenticated)return Response.json({error:'expired'},{status:401});
  if(path.endsWith('/dashboard?compact=1')){if(options.delayState){await new Promise(resolve=>control.resolveState=resolve);options.delayState=false;}if(control.failRefresh)throw new TypeError('offline refresh');return Response.json({state,settings:{action_suggestions:true},learning:{skills:state.skills}});}
  if(path.endsWith('/learning/report'))return new Response('',{status:404});
  if(path.endsWith('/new-game')){if(control.failNew)return Response.json({error:'new game failed'},{status:500});return Response.json({state:{...state,player_name:body.player_name}});}
  if(path.endsWith('/load')){if(control.failImport)return Response.json({error:'import failed'},{status:500});return Response.json({state});}
  if(path.includes('/turns')){
   if(control.mode==='network')throw new TypeError('offline');
   if(control.mode==='401'){control.authenticated=false;return Response.json({error:'expired'},{status:401});}
   if(control.mode==='http')return Response.json({error:'refused'},{status:400});
   const bytes=text=>new TextEncoder().encode(text);
   return new Response(new ReadableStream({start(c){control.stream=c;options.signal.addEventListener('abort',()=>c.error(new DOMException('stopped','AbortError')));if(control.mode==='malformed'){c.enqueue(bytes('data: broken\n\n'));c.close();}else if(control.mode==='missing'){c.enqueue(bytes('event: narration\ndata: {"delta":"partial"}\n\n'));c.close();}else if(control.mode==='state-malformed'){c.enqueue(bytes('event: state\ndata: '+JSON.stringify({state})+'\n\ndata: broken\n\n'));c.close();}}}),{headers:{'content-type':'text/event-stream'}});
  }
  return new Response('',{status:404});
 };
 w.eval(code);await tick();await tick();
 const query=s=>w.document.querySelector(s);
 const put=(text,el=query('#message'))=>{const proto=el.tagName==='TEXTAREA'?w.HTMLTextAreaElement.prototype:w.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,text);el.dispatchEvent(new w.Event('input',{bubbles:true}));};
 const click=(text,selector='button')=>{const el=[...w.document.querySelectorAll(selector)].find(e=>e.textContent===text);assert(el,'missing '+text);el.click();return el;};
 const tab=text=>{const el=[...w.document.querySelectorAll('.sidebar nav button')].find(e=>e.textContent.includes(text));assert(el);el.click();};
 const submit=()=>query('.composer').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 const event=(name,data)=>control.stream.enqueue(new TextEncoder().encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`));
 const finish=()=>{event('state',{state});control.stream.close();};
 const turns=()=>control.calls.filter(c=>c[0].includes('/turns')).length;
 return {w,dom,state,control,query,put,click,tab,submit,event,finish,turns,get copied(){return copied;},get vibrations(){return vibrations;},close:()=>dom.window.close()};
}
(async()=>{
 let h=await harness();
 try{
  assert.equal(h.query('.rank-records').textContent.includes('未取得'),true);assert.equal(h.query('.milestones .unlocked'),null);assert.equal(h.query('.milestones').textContent.includes('記録済み'),false);
  h.put('待っている本文');await tick();h.submit();h.submit();await tick();assert.equal(h.turns(),1);assert.equal(h.query('#message').value,'待っている本文');assert(!h.query('#message').disabled);assert(h.query('.message.player').textContent.includes('送信中…'));
  const interrupted=await harness({...h.w.sessionStorage});try{assert.equal(interrupted.query('#message').value,'待っている本文');assert(interrupted.query('[role=alert]').textContent.includes('前回の送信中'));interrupted.submit();await tick();assert.equal(interrupted.turns(),0);interrupted.click('状態を確認');await tick();assert.equal(interrupted.query('#message').value,'待っている本文');}finally{interrupted.close();}
  const card=h.query('.message.player');h.event('turn',{route:'gm'});h.event('narration',{delta:'港の風'});await tick();assert.equal(h.query('.message.player'),card);assert(h.query('#composer-status').textContent.includes('応答を生成中'));
  h.put('次の行動');await tick();h.finish();await tick();assert.equal(h.query('#message').value,'次の行動');assert(h.query('#composer-status').textContent.includes('送信済み'));assert.equal(h.vibrations,0);
  h.submit();await tick();h.finish();await tick();assert.equal(h.query('#message').value,'');assert(h.query('#composer-status').textContent.includes('送信済み'));
  h.put('same');await tick();h.submit();await tick();h.put('');h.put('same');await tick();h.finish();await tick();assert.equal(h.query('#message').value,'same','retyped text must survive');
  h.put('GM draft');await tick();h.click('✧ ミナに相談');await tick();assert.equal(h.query('#message').value,'');h.put('Mina draft');await tick();h.tab('帳簿');await tick();h.tab('物語');await tick();assert.equal(h.query('#message').value,'Mina draft');h.click('世界に話す');await tick();assert.equal(h.query('#message').value,'GM draft');
  const saved={...h.w.sessionStorage};const reloaded=await harness(saved);try{assert.equal(reloaded.query('#message').value,'GM draft');reloaded.click('✧ ミナに相談');await tick();assert.equal(reloaded.query('#message').value,'Mina draft');}finally{reloaded.close();}
  // Explicit Mina action keeps both drafts and shares the synchronous operation guard.
  h.tab('学習');await tick();h.click('ミナと復習する');h.click('ミナと復習する');await tick();const count=h.turns();assert(h.query('.mina-button').disabled);h.finish();await tick();assert.equal(h.turns(),count);assert.equal(h.query('#message').value,'GM draft');h.click('✧ ミナに相談');await tick();assert.equal(h.query('#message').value,'Mina draft');
  // Switching recipient during a pending normal send clears only its unchanged submitted draft.
  h.click('世界に話す');await tick();h.submit();await tick();h.click('✧ ミナに相談');await tick();assert.equal(h.query('#message').value,'Mina draft');h.finish();await tick();assert.equal(h.query('#message').value,'Mina draft');h.click('世界に話す');await tick();assert.equal(h.query('#message').value,'');h.click('✧ ミナに相談');await tick();
  const imeCount=h.turns();
  // IME and plain Enter never mutate; Ctrl+Enter submits once.
  const field=h.query('#message');field.dispatchEvent(new h.w.CompositionEvent('compositionstart',{bubbles:true}));field.dispatchEvent(new h.w.KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,bubbles:true}));h.submit();await tick();assert.equal(h.turns(),imeCount);field.dispatchEvent(new h.w.CompositionEvent('compositionend',{bubbles:true}));field.dispatchEvent(new h.w.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));await tick();assert.equal(h.turns(),imeCount);field.dispatchEvent(new h.w.KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,bubbles:true}));h.submit();await tick();assert.equal(h.turns(),imeCount+1);h.finish();await tick();
  // Retained success blocks ordinary submission, including reload; deliberate resend confirms.
  h.tab('設定');await tick();const checks=h.w.document.querySelectorAll('.client-setting input');checks[0].click();checks[1].click();checks[2].click();await tick();assert(h.query('.reduced-effects'));assert.deepEqual(JSON.parse(h.w.localStorage.getItem('dealsoul-preferences')),{retain:true,feedback:true,reduced:true});
  h.tab('物語');await tick();h.put('retain me');await tick();h.submit();await tick();h.finish();await tick();assert.equal(h.query('#message').value,'retain me');const beforeRepeat=h.turns();h.submit();await tick();assert.equal(h.turns(),beforeRepeat);assert(h.query('.repeat-send'));h.w.confirm=()=>false;h.click('同じ内容をもう一度送る');await tick();assert.equal(h.turns(),beforeRepeat);h.w.confirm=()=>true;h.click('同じ内容をもう一度送る');await tick();assert.equal(h.turns(),beforeRepeat+1);h.finish();await tick();assert(h.vibrations>0);
  const retainedReload=await harness({...h.w.sessionStorage},{preferences:JSON.parse(h.w.localStorage.getItem('dealsoul-preferences'))});try{retainedReload.click('✧ ミナに相談');await tick();assert.equal(retainedReload.query('#message').value,'retain me');assert(retainedReload.query('.repeat-send'));retainedReload.submit();await tick();assert.equal(retainedReload.turns(),0);assert(retainedReload.query('.reduced-effects'));}finally{retainedReload.close();}
  // Reader position is stable across chunks until the jump action.
  const log=h.query('.messages');Object.defineProperties(log,{scrollHeight:{configurable:true,value:2000},clientHeight:{configurable:true,value:300}});log.scrollTop=125;log.dispatchEvent(new h.w.Event('scroll'));h.put('scroll');await tick();h.submit();await tick();h.event('narration',{delta:'new response'});await tick();assert.equal(log.scrollTop,125);assert(h.query('.jump-response'));h.click('↓ 新しい応答');await tick();assert.equal(log.scrollTop,2000);assert(!h.query('.jump-response'));h.finish();await tick();
  // Filling never sends and never overwrites without an explicit confirmation.
  h.state.suggestions=['候補'];h.w.document.querySelector('[aria-label="状態を再読込"]').click();await tick();h.w.confirm=()=>false;const prior=h.query('#message').value;h.click('候補');await tick();assert.equal(h.query('#message').value,prior);const countFill=h.turns();h.w.confirm=()=>true;h.click('候補');await tick();assert.equal(h.query('#message').value,'候補');assert.equal(h.turns(),countFill);assert.equal(h.w.document.activeElement,h.query('#message'));
 }finally{h.close();}
 // Input typed before the initial state resolves, or with unavailable storage, stays editable.
 for(const options of [{delayState:true},{storageBlocked:true}]){
  h=await harness({},options);try{h.put('early or unsaved');await tick();if(h.control.resolveState){h.control.resolveState();await tick();await tick();}assert.equal(h.query('#message').value,'early or unsaved');if(options.storageBlocked)assert(h.query('#composer-status').textContent.includes('保存できません'));}finally{h.close();}
 }
 const staged=await harness({'dealsoul-draft:awaiting-state':JSON.stringify({gm:{text:'startup recovery'},mina:{text:'other recovery'}})});try{assert.equal(staged.query('#message').value,'startup recovery');staged.click('✧ ミナに相談');await tick();assert.equal(staged.query('#message').value,'other recovery');}finally{staged.close();}
 for(const mode of ['http','network','malformed','missing','state-malformed','abort','refresh-network','401']){
  h=await harness();try{
   h.put('失いたくない本文');await tick();h.control.mode=mode==='abort'||mode==='refresh-network'?'hold':mode;h.submit();await tick();
   if(mode==='abort'){h.click('表示を停止');await tick();}
   if(mode==='refresh-network'){h.control.failRefresh=true;h.finish();await tick();}
   assert(Object.values({...h.w.sessionStorage}).some(value=>value.includes('失いたくない本文')),mode+' stored draft');
   if(mode==='401'){
    assert(h.query('.login-page'));h.click('内容をコピー');await tick();assert.equal(h.copied,'失いたくない本文');h.put('test',h.query('#access-token'));h.query('form').dispatchEvent(new h.w.Event('submit',{bubbles:true,cancelable:true}));await tick();await tick();assert.equal(h.query('#message').value,'失いたくない本文');
   }else{
    assert.equal(h.query('#message').value,'失いたくない本文',mode);assert(h.query('[role=alert]'));h.click('内容をコピー');await tick();assert.equal(h.copied,'失いたくない本文');
    const count=h.turns();h.control.failRefresh=false;h.click('状態を確認');await tick();assert.equal(h.turns(),count,'read-only recovery');assert.equal(h.query('#message').value,'失いたくない本文');
   }
  }finally{h.close();}
 }
 // Successful new game/import/logout are the only explicit destructive draft boundaries.
 for(const action of ['new','import','logout']){
  h=await harness();try{
   h.put('GM unsent');await tick();h.click('✧ ミナに相談');await tick();h.put('Mina unsent');await tick();
   if(action==='new'){
    h.click('新しい物語');await tick();h.put('New QA',h.query('dialog input:not([type=checkbox])'));h.query('dialog input[type=checkbox]').click();await tick();h.control.failNew=true;h.click('物語を始める','dialog button');await tick();assert(Object.values({...h.w.sessionStorage}).some(v=>v.includes('GM unsent')));h.control.failNew=false;h.query('dialog input[type=checkbox]').click();await tick();h.click('物語を始める','dialog button');await tick();
   }else{
    h.tab('設定');await tick();if(action==='logout'){h.click('ログアウト');await tick();assert(h.query('.login-page'));}
    else{const field=h.query('input[type=file]');Object.defineProperty(field,'files',{value:[new File(['SQLite format 3\0'],'test.sqlite')]});field.dispatchEvent(new h.w.Event('change',{bubbles:true}));await tick();h.query('dialog input[type=checkbox]').click();await tick();h.control.failImport=true;h.click('読み込んで再開');await tick();assert(Object.values({...h.w.sessionStorage}).some(v=>v.includes('GM unsent')));h.control.failImport=false;h.query('dialog input[type=checkbox]').click();await tick();h.click('読み込んで再開');await tick();}
   }
   assert.equal(h.w.sessionStorage.length,0,action+' clears drafts');if(action!=='logout')assert.equal(h.query('#message').value,'');
  }finally{h.close();}
 }
 assert(css.includes('prefers-reduced-motion:reduce'));assert(css.includes('.reduced-effects'));assert(!css.includes('fonts.googleapis'));
 console.log('UX DOM PASS: pending/stable card/edit retention/success/retain/repeat confirmation, game-session reload and GM/Mina separation, tabs and explicit Mina guard, IME and double submit, all failure modes + expiry, copy/read-only recovery, reader scroll and jump, preference persistence/reduced effects, honest locked goals/ranks, fill confirmation, new/import failure and success, logout cleanup.');
})().catch(error=>{console.error(error);process.exitCode=1;});
