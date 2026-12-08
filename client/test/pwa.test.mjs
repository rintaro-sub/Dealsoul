import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../public/sw.js',import.meta.url),'utf8');
function harness(base='/dealsoul/'){
 const handlers={},writes=[],deleted=[],cache=new Map();let offline=false;
 const caches={open:async name=>({add:async req=>{writes.push(req.url);cache.set(req.url,new Response('offline'));},put:async(req,res)=>{writes.push(req.url);cache.set(req.url,res);}}),keys:async()=>['dealsoul-shell-'+encodeURIComponent(base)+'-old','dealsoul-shell-other-scope-old','other-app'],delete:async k=>deleted.push(k),match:async req=>cache.get(req.url||req)};
 vm.runInNewContext(source,{URL,Request,Response,caches,self:{registration:{scope:'https://example.test'+base},clients:{claim:async()=>{}},skipWaiting:async()=>{},addEventListener:(k,v)=>handlers[k]=v},fetch:async req=>{if(offline)throw new TypeError('offline');return new Response('network',{headers:{'content-type':'application/json'}});}});
 async function lifecycle(name){let promise;handlers[name]({waitUntil:p=>promise=p});await promise;}
 async function fetchPath(path,{method='GET',navigate=false}={}){let promise;const request={url:'https://example.test'+path,method,mode:navigate?'navigate':'cors'};handlers.fetch({request,respondWith:p=>promise=p});return promise?await promise:undefined;}
 return {handlers,writes,deleted,lifecycle,fetchPath,offline:()=>offline=true};
}
test('manifest installs within mount and has real PNG 192/512 plus safe maskable icon',()=>{
 const manifest=JSON.parse(readFileSync(new URL('../public/manifest.webmanifest',import.meta.url)));
 assert.equal(manifest.id,'./');assert.equal(manifest.scope,'./');assert.equal(manifest.start_url,'./');assert.equal(manifest.display,'standalone');assert(manifest.name.includes('Dealsoul'));assert(manifest.theme_color);
 assert.equal(new URL(manifest.scope,'https://example.test/dealsoul/').href,'https://example.test/dealsoul/');
 for(const icon of manifest.icons){const data=readFileSync(new URL('../public/'+icon.src,import.meta.url));assert.equal(data.subarray(1,4).toString(),'PNG');const n=Number(icon.sizes.split('x')[0]);assert.equal(data.readUInt32BE(16),n);assert.equal(data.readUInt32BE(20),n);}
 assert(manifest.icons.some(i=>i.purpose==='maskable'));
});
test('SW never intercepts or caches API GET/POST/SSE/session/save, HTML, logout or unknown assets; static-only fallback and cache cleanup',async()=>{
 for(const base of ['/dealsoul/','/']){
  const h=harness(base);await h.lifecycle('install');await h.lifecycle('activate');assert.deepEqual(h.deleted,['dealsoul-shell-'+encodeURIComponent(base)+'-old']);
  for(const path of ['api/state','api/turns?stream=1','api/session','api/save','api/load','api/dashboard?compact=1','login.js','logout','save','private.json','assets/not-hashed.js?secret=1']){
   for(const method of ['GET','POST'])assert.equal(await h.fetchPath(base+path,{method}),undefined,path);
  }
  await h.fetchPath(base,{navigate:true});assert.deepEqual(h.writes,['https://example.test'+base+'offline.html']);
  await h.fetchPath(base+'assets/index-abc.js');assert.equal(h.writes.length,2);
  h.offline();assert.equal(await(await h.fetchPath(base,{navigate:true})).text(),'offline');
  assert.equal(await(await h.fetchPath(base+'assets/index-abc.js')).text(),'network');
  assert.equal(await h.fetchPath(base+'api/state'),undefined);assert(!h.handlers.message);
 }
});

test('login install flow registers a scoped worker, consumes prompts once and handles dismissal, failure and installation',async()=>{
 const script=readFileSync(new URL('../public/install.js',import.meta.url),'utf8');
 for(const base of ['/dealsoul/','/']){
  const handlers={},elements=Object.fromEntries(['install-app','install-help','install-status'].map(id=>[id,{hidden:id==='install-app',addEventListener:(name,fn)=>handlers[id+':'+name]=fn}]));
  const registrations=[];
  vm.runInNewContext(script,{URL,document:{baseURI:'https://example.test'+base,getElementById:id=>elements[id]},window:{isSecureContext:true,matchMedia:()=>({matches:false}),addEventListener:(name,fn)=>handlers[name]=fn},navigator:{serviceWorker:{register:async(url,options)=>registrations.push({url:String(url),options})}}});
  assert.equal(registrations[0].url,'https://example.test'+base+'sw.js');assert.equal(registrations[0].options.scope,base);
  let prompts=0,prevented=0;
  const event={preventDefault:()=>prevented++,prompt:async()=>{prompts++;},userChoice:Promise.resolve({outcome:'dismissed'})};
  handlers.beforeinstallprompt(event);assert.equal(prevented,1);assert.equal(elements['install-app'].hidden,false);
  await handlers['install-app:click']();await handlers['install-app:click']();assert.equal(prompts,1);assert.equal(elements['install-app'].hidden,true);assert.match(elements['install-status'].textContent,/見送り/);
  handlers.beforeinstallprompt({...event,prompt:async()=>{throw new Error('unavailable');}});await handlers['install-app:click']();assert.match(elements['install-status'].textContent,/メニュー/);assert.equal(elements['install-app'].disabled,false);
  handlers.beforeinstallprompt({...event,userChoice:Promise.resolve({outcome:'accepted'})});await handlers['install-app:click']();handlers.appinstalled();assert.equal(elements['install-help'].hidden,true);assert.match(elements['install-status'].textContent,/ホーム画面/);
 }
});
