import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';
import { Game } from './game.js';
import { saveSnapshot, loadSnapshot } from './persistence.js';
import { Services } from './services.js';
import { routeApi, DomainError } from './routes.js';
import { createAuth } from './auth.js';
import { publicBase, withBase } from './paths.js';
const jsonHeaders={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'};
const send=(res,status,data,headers={})=>{const body=Buffer.isBuffer(data)?data:Buffer.from(JSON.stringify(data));res.writeHead(status,{'Content-Length':body.length,...headers});res.end(res.req?.method==='HEAD'?undefined:body);};
const sendJson=(res,status,data)=>send(res,status,data,jsonHeaders);
async function readBody(req,max=config.maxBodyBytes){const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>max)throw new DomainError('request body too large','body_too_large',413);chunks.push(chunk);}return Buffer.concat(chunks);}
async function readJson(req,max=1_000_000){const raw=await readBody(req,max);if(!raw.length)return{};try{const x=JSON.parse(raw.toString('utf8'));if(!x||typeof x!=='object'||Array.isArray(x))throw 0;return x;}catch{throw new DomainError('request body must be JSON object');}}
function applyClientSettings(services,s){if(!s)return;const mapped={};for(const [k,v] of Object.entries(s)){const name={suggestions:'action_suggestions',auto_reflection:'reflection_enabled',auto_correction:'english_correction',english_level:'english_difficulty'}[k]||k;mapped[name]=k==='english_level'?({A1:'beginner',A2:'beginner',B1:'intermediate',B2:'intermediate',C1:'advanced',C2:'advanced'}[v]||v):v;}services.updateSettings(mapped);}
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2'};
async function staticFile(req, res, pathname, base, dist) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); }
  catch { return sendJson(res, 400, { error: 'invalid path' }); }
  let file = path.resolve(dist, '.' + (decoded === '/' ? '/index.html' : decoded));
  if (file !== dist && !file.startsWith(dist + path.sep))
    return sendJson(res, 403, { error: 'forbidden' });
  const serve = async filename => {
    let data = await readFile(filename);
    if (path.extname(filename) === '.html') data = Buffer.from(withBase(data.toString('utf8'), base));
    return send(res, 200, data, { 'Content-Type': MIME[path.extname(filename)] || 'application/octet-stream', 'Cache-Control':'no-cache', ...(path.basename(filename)==='sw.js'?{'Service-Worker-Allowed':base}:{}) });
  };
  try {
    if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
    return await serve(file);
  } catch {
    if (!path.extname(decoded)) {
      try { return await serve(path.join(dist, 'index.html')); } catch {}
    }
    return sendJson(res, 404, { error: 'static file not found' });
  }
}
export function createServer(store,options={}){
  const services=new Services(store),game=new Game(store,{services,...options});
  const dist=path.resolve(options.clientDist ?? config.clientDist);
  const base=publicBase(options.basePath ?? config.basePath);
  const authorize=createAuth({...config.auth,...options.auth,basePath:base,sessionPath:store.dbPath+'.sessions.sqlite'},{readJson,sendJson});
  let queue=Promise.resolve();
  return http.createServer(async(req,res)=>{try{const url=new URL(req.url,'http://localhost');
    if(await authorize(req,res,url))return;
    if(url.pathname==='/api/turns'&&req.method==='POST'){
      const b=await readJson(req), streaming=url.searchParams.get('stream')==='1'||b.stream===true;
      const event=(name,data)=>{if(!res.destroyed)res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);};
      // Open SSE before entering the queue; all subsequent failures use SSE errors.
      if(streaming){res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store','X-Accel-Buffering':'no'});res.flushHeaders();event('queued',{});}
      const heartbeat=streaming?setInterval(()=>{if(!res.destroyed)res.write(': waiting\n\n');},15000):null;
      try{
        const run=async()=>{if(b.turn_id===undefined){if(b.expected_revision!==undefined&&b.expected_revision!==store.revision)throw new DomainError('別の操作で状態が変わりました。状態を確認してください。','stale_state',409);applyClientSettings(services,b.settings);}if(streaming)event('turn',{route:b.target==='mina'||String(b.input).startsWith('ミナ')||b.input==='タイム'?'mina':'gm'});const result=b.turn_id===undefined?await game.turn(b.input,b.target||null,streaming?event:null):await game.replaceTurn(b,streaming?event:null);return services.publicResponse({...result,reconciliation:services.reconcile()});};
        const task=queue.then(run);queue=task.catch(()=>{});const result=await task;
        if(!streaming)return sendJson(res,200,result);
        // Replace provisional text with the validated committed result, including local replies.
        event('committed',{narration:result.narration||result.speech||'',route:result.route,warnings:result.warnings||[]});
        event('dialogue',{dialogue:result.dialogue||[]});for(const a of result.automatic||[])event('automatic',a);
        event('state',result.reconciliation);res.end();
      }catch(error){if(!streaming)return sendJson(res,error.status||400,{error:error.message,code:error.code||'turn_failed',state:game.clientState(),reconciliation:services.reconcile()});console.warn(JSON.stringify({event:'stream_turn_error',code:error.code||'turn_failed',reason:'turn_not_committed'}));event('error',{error:error.code==='world_unavailable'?'World生成（Kimi）に接続できませんでした。状態を確認してください。':'応答を確定できませんでした。状態を確認してください。',code:error.code||'turn_failed'});event('state',services.reconcile());res.end();}
      finally{if(heartbeat)clearInterval(heartbeat);}
      return;
    }
    const dispatch=()=>routeApi(req,res,url,{store,game,services,readJson,readBody,sendJson:(r,status,data)=>sendJson(r,status,services.publicResponse(data)),saveSnapshot:async s=>send(res,200,await saveSnapshot(s),{'Content-Type':'application/vnd.sqlite3','Content-Disposition':'attachment; filename="dealsoul-save.sqlite"','Cache-Control':'no-store'}),loadSnapshot});
    let handled;if(url.pathname.startsWith('/api/')){const task=queue.then(()=>{if(!['GET','HEAD'].includes(req.method))store.revision=randomUUID();return dispatch();});queue=task.catch(()=>{});handled=await task;}else handled=await dispatch();
    if(handled!==null)return;
    if(url.pathname==='/api'||url.pathname.startsWith('/api/'))return sendJson(res,404,{error:'API route not found'});
    if(['GET','HEAD'].includes(req.method))return staticFile(req,res,url.pathname,base,dist);
    return sendJson(res,405,{error:'method not allowed'});
  }catch(error){const status=error.status||(/not found/i.test(error.message)?404:400);if(!res.headersSent)sendJson(res,status,{error:error.message||'request failed',code:error.code||'request_failed'});else res.end();}});
}
