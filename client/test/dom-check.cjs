const {JSDOM}=require(process.env.DEALSOUL_JSDOM_MODULE || 'jsdom');
const fs=require('node:fs');const assert=require('node:assert/strict');
const root=require('node:path').resolve(__dirname,'..');
const dist=process.env.DEALSOUL_TEST_DIST || root+'/dist';
const html=fs.readFileSync(dist+'/index.html','utf8');
const appBase=process.env.DEALSOUL_TEST_BASE || '/dealsoul/';
const apiPrefix=appBase+'api';
const assetPaths=[...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m=>m[1]).filter(p=>p.includes('/assets/'));
assert(assetPaths.length>=2,'built HTML must reference JS and CSS');
for(const asset of assetPaths){assert(asset.startsWith(appBase+'assets/'),asset);assert(fs.existsSync(dist+'/'+asset.slice(appBase.length)),asset);}
const code=fs.readFileSync(dist+'/assets/'+fs.readdirSync(dist+'/assets').find(n=>n.endsWith('.js')),'utf8');
const clone=x=>JSON.parse(JSON.stringify(x));
const base={day:7,cash:340,slot_name:'朝',location_id:'port',breach_until:0,player_name:'QA',mode:'free',entities:[{id:'port',kind:'place',name:'港区',discovered:true,immutable:{description:'港'}},{id:'secret',kind:'place',name:'未発見の部屋'},{id:'mina',kind:'npc',name:'ミナ'},{id:'tina',kind:'npc',name:'ティナ',met:true,immutable:{role:'宿の娘'}},{id:'edward_hargrave',kind:'npc',name:'エドワード',met:true,immutable:{tiger:{max_investment:400000},language:'en'}},{id:'unknown',kind:'npc',name:'隠れた人物'}],deals:[],deal_drafts:[{id:'1234',status:'draft',drafter_id:'player',counterparty_id:'tina',language:'en',terms:{title:'食事',payment:'銅8',obligations:{player:'銅8',tina:'食事'},due_day:8,custom_clause:'追加条項'}}],skills:[{domain:'会計',level:1}],turns:[{id:1,input:'前の会話',response:{narration:'保存された物語'}},{id:2,input:'Scene grading internal',response:{automatic:true,speech:'保存された振り返り'}}],memories:[{id:'m',npc_id:'tina',day:1,text:'覚えている約束'}],needs:[{id:'need',discovered:1,pain:'帳簿の転記ミス'}],financials:{income_statement:{net_income:120},balance_sheet:{assets:{cash:340},equity:340},cash_flow:{periods:[{inflow:100,outflow:20}]}},ledger:[{id:1,happened_day:7,account:'cash',debit:100,credit:0,memo:'試用の売上'}],ventures:[{id:'v',name:'月額帳簿',metrics:{active_customers:2}}],learning_log:[{id:1,kind:'correction',content_json:JSON.stringify({kind:'correction',original:'Pay yesterday',corrected:'Paid yesterday',reason:'過去形'})}],vocabulary:[],pitch_sessions:[]};
let state=clone(base),calls=[],settings={action_suggestions:false,reflection_enabled:true,english_correction:true,english_difficulty:'adaptive'},reviews=[{id:'r',domain:'会計',prompt:'2 + 2?',due_day:7}],failWord=false,failSetting=false;
const dom=new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>',{url:'https://deployment.example'+appBase,runScripts:'outside-only',pretendToBeVisual:true});
const w=dom.window;
w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false};
w.TextDecoder=TextDecoder;w.TextEncoder=TextEncoder;w.AbortController=AbortController;w.Response=Response;w.Headers=Headers;
let downloaded=false,uploaded=false;
w.URL.createObjectURL=()=> 'blob:https://deployment.example/save';w.URL.revokeObjectURL=()=>{};
w.HTMLAnchorElement.prototype.click=function(){assert(this.download.endsWith('.sqlite'));downloaded=true;};
w.localStorage.setItem('dealsoul-vocabulary',JSON.stringify([{id:'old',term:'legacy',context:'old browser note',note:'以前のメモ'}]));
let authenticated=false,failLogout=false;
const testToken=require('node:crypto').randomBytes(32).toString('hex');
w.fetch=async(path,opts={})=>{
 assert(path.startsWith(apiPrefix+'/'),'API request escaped the configured app base: '+path);
 path='/api'+path.slice(apiPrefix.length); // emulate the deployment proxy stripping the app prefix
 assert.equal(opts.credentials,'same-origin');
 assert.equal(opts.cache,'no-store');
 if(!['GET','HEAD','OPTIONS'].includes(opts.method || 'GET'))assert.equal(new Headers(opts.headers).get('X-Dealsoul-CSRF'),'1');
 calls.push([path,path==='/api/session'?undefined:opts.body]);const body=typeof opts.body==='string'?JSON.parse(opts.body):{};
 if(path==='/api/session' && opts.method==='POST'){authenticated=body.token===testToken;return Response.json({authenticated},{status:authenticated?200:401});}
 if(!authenticated)return Response.json({error:'Unauthorized'},{status:401});
 if(path==='/api/session' && opts.method==='DELETE'){if(failLogout)return Response.json({error:'logout unavailable'},{status:503});authenticated=false;return Response.json({authenticated:false});}
 if(path==='/api/session')return Response.json({authenticated:true});
 if(path==='/api/save')return new Response('SQLite format 3\0');
 if(path==='/api/load'){
  assert.equal(new Headers(opts.headers).get('Content-Type'),'application/octet-stream');
  assert.equal(await opts.body.text(),'SQLite format 3\0');uploaded=true;return Response.json({state});
 }
 if(path==='/api/dashboard?compact=1')return Response.json({state,settings,learning:{reviews}});
 if(path==='/api/learning/report')return Response.json({period:{start:1,end:7},practiced:['会計'],neglected:[],holes:[]});
 if(path==='/api/ventures/v/metrics')return Response.json({mrr:600,cac:30,ltv:null,support_hours:1.5});
 if(path==='/api/vocabulary'&&opts.method==='POST'){if(failWord)return Response.json({error:'語彙保存拒否'},{status:400});const word={...body,id:'word-'+state.vocabulary.length,day:7};state.vocabulary.push(word);return Response.json({word});}
 if(path.startsWith('/api/vocabulary/')&&opts.method==='DELETE'){state.vocabulary=state.vocabulary.filter(x=>x.id!==path.split('/').at(-1));return Response.json({deleted:true});}
 if(path==='/api/settings'){if(failSetting)return Response.json({error:'設定保存拒否'},{status:400});settings={...settings,...body};return Response.json(settings);}
 if(path==='/api/learning/review/r/answer'){if(body.answer==='4')reviews=[];return Response.json({correct:body.answer==='4',explanation:body.answer==='4'?'Correct.':'Expected: 4'});}
 if(path==='/api/pitches'){state.mode='pitch';state.pitch_sessions=[{id:'pitch',status:'active',tiger_id:body.tiger_id,plan:body.plan,exchanges:0,timeouts_used:0}];return Response.json({pitch:state.pitch_sessions[0],opening:{dialogue:[{speaker_id:'edward_hargrave',lang:'en',text:'What is your evidence?'}]}});}
 if(path==='/api/turns?stream=1'){
  const timeout=body.input==='タイム';if(timeout)state.pitch_sessions[0].timeouts_used++;
  const automatic={automatic:true,speech:'自動で振り返るミナ'};
  return new Response('event: turn\ndata: '+JSON.stringify({route:'mina'})+'\n\nevent: narration\ndata: '+JSON.stringify({delta:timeout?'タイムのヒント':'お兄ちゃん、考えてみよう。'})+'\n\nevent: dialogue\ndata: {"dialogue":[{"speaker_id":"tina","lang":"en","text":"Payment is due tomorrow."}]}\n\nevent: automatic\ndata: '+JSON.stringify(automatic)+'\n\nevent: state\ndata: '+JSON.stringify({state})+'\n\n',{headers:{'content-type':'text/event-stream'}});
 }
 if(path.endsWith('/seal')){state.deal_drafts=[];state.deals=[{id:'sealed',state:'sealed',...base.deal_drafts[0],status:undefined}];return Response.json({deal:{state:'sealed'},state,reflection:{speech:'Deal の振り返り'}});}
 if(path==='/api/new-game'){state={...clone(base),turns:[],learning_log:[],vocabulary:[]};return Response.json({state});}
 return new Response('',{status:404});
};
w.eval(code);
const tick=()=>new Promise(r=>setTimeout(r,50));
const clickText=(text,selector='button')=>{const el=[...w.document.querySelectorAll(selector)].find(e=>e.textContent===text);assert(el,'missing '+text);el.click();return el};
const tab=id=>{const el=[...w.document.querySelectorAll('.sidebar nav button')].find(e=>e.textContent.includes(id));assert(el,id);el.click();};
function input(el,value){const proto=el.tagName==='TEXTAREA'?w.HTMLTextAreaElement.prototype:w.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value);el.dispatchEvent(new w.Event('input',{bubbles:true}));}
(async()=>{
 await new Promise(r=>setTimeout(r,250));
 assert(w.document.querySelector('.login-page'));assert(!w.document.querySelector('.sidebar'));
 const submitLogin=async value=>{const field=w.document.querySelector('#access-token');input(field,value);field.form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.equal(field.value,'');await tick();};
 await submitLogin('invalid test input');assert(w.document.querySelector('[role=alert]'));assert(!w.document.querySelector('.sidebar'));
 await submitLogin(testToken);assert(!w.document.querySelector('.login-page'));
 assert(!JSON.stringify({...w.localStorage}).includes(testToken));assert.equal(w.sessionStorage.length,0);
 assert(w.document.querySelector('.gold').textContent.includes('銀3'));assert(w.document.body.textContent.includes('保存された物語'));assert(!w.document.body.textContent.includes('Scene grading internal'));
 input(w.document.querySelector('#message'),'ミナ、相談');await tick();clickText('送信');await tick();
 assert.equal(JSON.parse(calls.find(c=>c[0].includes('/turns'))[1]).input,'ミナ、相談');assert(w.document.querySelector('.message.mina').textContent.includes('保存された振り返り'));assert(w.document.body.textContent.includes('自動で振り返るミナ'));assert.equal(w.document.querySelectorAll('.message.mina .word').length,0);
 clickText('Payment');await tick();failWord=true;clickText('語彙に保存する');await tick();assert(w.document.querySelector('dialog').open);assert(w.document.querySelector('dialog').textContent.includes('語彙保存拒否'));failWord=false;clickText('語彙に保存する');await tick();assert.equal(state.vocabulary[0].term,'Payment');assert.equal(JSON.parse(w.localStorage.getItem('dealsoul-vocabulary'))[0].term,'legacy');
 tab('帳簿');await tick();assert(w.document.body.textContent.includes('600'));assert(w.document.body.textContent.includes('1.5'));assert(w.document.body.textContent.includes('試用の売上'));assert(!w.document.body.textContent.includes('NaN'));
 tab('人物');await tick();assert(!w.document.body.textContent.includes('隠れた人物'));[...w.document.querySelectorAll('.people-list button')].find(e=>e.textContent.includes('ティナ')).click();await tick();assert(w.document.body.textContent.includes('覚えている約束'));
 tab('地図');await tick();assert(!w.document.body.textContent.includes('未発見の部屋'));
 tab('学習');await tick();assert(w.document.body.textContent.includes('帳簿の転記ミス'));assert(w.document.body.textContent.includes('Paid yesterday'));assert(w.document.body.textContent.includes('直近7日間'));
 clickText('この語彙を SQLite に保存');await tick();assert(state.vocabulary.some(x=>x.term==='legacy'));assert.equal(JSON.parse(w.localStorage.getItem('dealsoul-vocabulary')).length,0);
 clickText('語彙「legacy」を削除');await tick();assert(!state.vocabulary.some(x=>x.term==='legacy'));
 const answer=w.document.querySelector('.review-form input');input(answer,'3');await tick();clickText('回答を確認');await tick();assert(w.document.body.textContent.includes('Expected: 4'));input(w.document.querySelector('.review-form input'),'4');await tick();clickText('回答を確認');await tick();assert(w.document.body.textContent.includes('Correct.'));assert.equal(w.document.querySelectorAll('.review-form').length,0);
 tab('設定');await tick();failSetting=true;w.document.querySelector('.setting input').click();await tick();assert.equal(settings.action_suggestions,false);assert(w.document.body.textContent.includes('設定保存拒否'));failSetting=false;w.document.querySelector('.setting input').click();await tick();assert.equal(settings.action_suggestions,true);
 const select=w.document.querySelector('select');select.value='advanced';select.dispatchEvent(new w.Event('change',{bubbles:true}));await tick();assert.equal(settings.english_difficulty,'advanced');
 clickText('SQLite をダウンロード');await tick();assert(downloaded);
 const fileInput=w.document.querySelector('input[type=file]');
 Object.defineProperty(fileInput,'files',{value:[new File(['SQLite format 3\0'],'saved.sqlite')]});
 fileInput.dispatchEvent(new w.Event('change',{bubbles:true}));await tick();
 w.document.querySelector('dialog input[type=checkbox]').click();await tick();clickText('読み込んで再開');await tick();assert(uploaded);
 tab('Deal');await tick();clickText('Deal · 条項を確認して誓印へ');await tick();assert(w.document.querySelector('dialog').textContent.includes('追加条項'));
 const seal=w.document.querySelector('.seal-button');assert(seal.disabled);w.document.querySelector('dialog input[type=checkbox]').click();input(w.document.querySelector('dialog input:not([type=checkbox])'),'Deal');await tick();assert(!seal.disabled);seal.click();await tick();assert(w.document.querySelector('.stamp-overlay'));assert.equal(calls.filter(c=>c[0].endsWith('/seal')).length,1);
 clickText('新しい物語');await tick();const dialog=w.document.querySelector('dialog');assert(!dialog.querySelector('input[type=checkbox]').checked);assert([...dialog.querySelectorAll('button')].find(e=>e.textContent==='物語を始める').disabled);dialog.querySelector('.dialog-close').click();await tick();
 tab('人物');await tick();[...w.document.querySelectorAll('.people-list button')].find(e=>e.textContent.includes('エドワード')).click();await tick();clickText('この虎に面談を申し込む');await tick();assert([...w.document.querySelectorAll('dialog button')].find(e=>e.textContent==='この計画で面談を申し込む').disabled);input(w.document.querySelector('dialog textarea'),'100 copper bookkeeping');await tick();clickText('この計画で面談を申し込む');await tick();assert(w.document.body.textContent.includes('What is your evidence?'));assert(w.document.querySelector('.mina-button').textContent.includes('残り 2'));
 w.document.querySelector('.mina-button').click();await tick();assert(w.document.querySelector('.mina-button').textContent.includes('残り 1'));w.document.querySelector('.mina-button').click();await tick();assert(w.document.querySelector('.mina-button').disabled);assert.equal(state.pitch_sessions[0].timeouts_used,2);
 tab('帳簿');await tick();tab('物語');await tick();assert(w.document.body.textContent.includes('タイムのヒント'));
 // Expiry on a mutation closes private dialogs and drops the prior game view.
 tab('Deal');await tick();
 authenticated=false;tab('設定');await tick();w.document.querySelector('.setting input').click();await tick();
 assert(w.document.querySelector('.login-page'));assert(!w.document.body.textContent.includes('保存された物語'));assert(!w.document.querySelector('dialog'));
 await submitLogin(testToken);tab('設定');await tick();
 failLogout=true;clickText('ログアウト');await tick();assert(w.document.querySelector('.sidebar'));assert(w.document.body.textContent.includes('logout unavailable'));
 failLogout=false;clickText('ログアウト');await tick();assert(w.document.querySelector('.login-page'));assert(!authenticated);assert(!w.document.querySelector('.sidebar'));
 await submitLogin(testToken);assert(w.document.querySelector('.sidebar'));
 // An optional enrichment 401 must also lock the screen rather than expose partial state.
 const beforeExpiry=w.fetch;w.fetch=async(path,opts)=>path===apiPrefix+'/learning/report'?Response.json({error:'Unauthorized'},{status:401}):beforeExpiry(path,opts);
 w.document.querySelector('[aria-label="状態を再読込"]').click();await tick();assert(w.document.querySelector('.login-page'));assert(!w.document.querySelector('.gold'));
 console.log('DOM PASS: login failure/success, immediate password clearing, no credential storage, session expiry, failed/successful logout, enrichment 401; restored history, SSE automatic responses, SQLite vocabulary save/failure/migration/delete, statements/SaaS, discovered people/memories/map/needs, corrections/report/review answers, settings save/failure/difficulty, Deal confirmation, pitch opening and two timeouts, tab continuity.');
 dom.window.close();
})().catch(e=>{console.error(e);dom.window.close();process.exitCode=1});
