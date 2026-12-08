import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {IncomingMessage,ServerResponse} from 'node:http';
import {PassThrough} from 'node:stream';
import {once} from 'node:events';
import path from 'node:path';
import {GameStore} from '../src/db.js';
import {createServer} from '../src/http.js';

test('HTTPS stripping proxy serves public manifest/SW with correct MIME, base and scope while auth/API remain no-store',async()=>{
 const dir=mkdtempSync('/tmp/dealsoul-pwa-http-'),store=new GameStore(dir+'/fixture.sqlite');
 try{
  for(const basePath of ['/dealsoul','']){
   const server=createServer(store,{basePath,clientDist:path.resolve('../client/dist'),auth:{accessToken:'fixture-only-token',allowHttpLocal:false}});
   async function request(url){
    const input=new PassThrough();input.encrypted=true;input.remoteAddress='127.0.0.1';
    const req=new IncomingMessage(input);req.url=url;req.method='GET';req.headers={host:'example.test'};
    const socket=new PassThrough(),chunks=[];socket.on('data',c=>chunks.push(c));const res=new ServerResponse(req);res.assignSocket(socket);const done=once(res,'finish');server.emit('request',req,res);req.push(null);await done;
    const bytes=Buffer.concat(chunks);return {status:res.statusCode,headers:res.getHeaders(),body:bytes.subarray(bytes.indexOf('\r\n\r\n')+4).toString()};
   }
   const manifest=await request('/manifest.webmanifest');assert.equal(manifest.status,200);assert.match(manifest.headers['content-type'],/^application\/manifest\+json/);assert.equal(JSON.parse(manifest.body).scope,'./');
   const sw=await request('/sw.js');assert.equal(sw.status,200);assert.match(sw.headers['content-type'],/^text\/javascript/);assert.equal(sw.headers['service-worker-allowed'],(basePath||'')+'/');assert.equal(sw.headers['cache-control'],'no-cache');assert(!sw.body.includes('__BUILD_VERSION__'));
   const offline=await request('/offline.html');assert.equal(offline.status,200);assert.match(offline.body,/未接続/);
   for(const icon of ['icon-192','icon-512','maskable-512'])assert.equal((await request('/icons/'+icon+'.png')).headers['content-type'],'image/png');
   const html=await request('/');assert.equal(html.headers['cache-control'],'no-store');assert(html.body.includes(`<base href="${(basePath||'')+'/'}">`));
   assert.match(html.body, /rel="manifest" href="manifest.webmanifest"/);
   assert.match(html.headers['content-security-policy'], /manifest-src 'self'/);assert.match(html.headers['content-security-policy'], /worker-src 'self'/);
   assert.match(html.body, /src="install.js"/);assert.match(html.body, /id="install-app"/);
   const install=await request('/install.js');assert.equal(install.status,200);assert.match(install.headers['content-type'],/^text\/javascript/);assert.match(install.body,/beforeinstallprompt/);
   for(const route of ['/api/state','/api/dashboard?compact=1','/api/save','/api/session']){const r=await request(route);assert.equal(r.status,401);assert.equal(r.headers['cache-control'],'no-store');}
  }
 }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});
