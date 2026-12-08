import type { Snapshot, Row } from './types.ts';
import { object } from './types.ts';
import { readEvents } from './stream.ts';
import { apiBase } from './urls.ts';
// Native Node tests have no Vite env; their root API contract stays /api.
const BASE = apiBase(import.meta.env?.BASE_URL);
export class AuthError extends Error {
 constructor() { super('ログインが必要です。アクセストークンを入力してください。'); this.name='AuthError'; }
}
const authListeners=new Set<()=>void>();
export function onUnauthorized(listener:()=>void) { authListeners.add(listener); return ()=>{authListeners.delete(listener);}; }
async function checked(response: Response, notify=true) {
 if(response.status===401) { if(notify)authListeners.forEach(listener=>listener()); throw new AuthError(); }
 if (!response.ok) { let detail = ''; try { const data = await response.json(); detail = data.error?.message || data.error || data.message || ''; } catch {} throw new Error(typeof detail === 'string' && detail ? detail : `API ${response.status}: ${response.statusText}`); }
 return response;
}
// Every API path, including streaming and binary saves, uses the same cookie/CSRF policy.
async function request(path:string, options:RequestInit={}) {
 const headers=new Headers(options.headers);
 if(!['GET','HEAD','OPTIONS'].includes((options.method || 'GET').toUpperCase()))headers.set('X-Dealsoul-CSRF','1');
 return fetch(`${BASE}${path}`,{...options,headers,credentials:'same-origin',cache:'no-store'});
}
export async function login(token:string) {
 // The token goes only to this exchange; normal requests use the HttpOnly cookie.
 const response=await checked(await request('/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})}),false);
 const result=await response.json();
 if(result.authenticated!==true)throw new Error('ログインを確認できませんでした。');
}
export async function logout() { try { await checked(await request('/session',{method:'DELETE'})); } catch(e) { if(!(e instanceof AuthError))throw e; } }
export async function sessionStatus() { return optional('/session'); }
export async function get(path: string): Promise<Row> { return (await checked(await request(path))).json(); }
async function optional(path: string): Promise<Row | undefined> {
 const response=await request(path);
 if(response.status===404 || response.status===405)return undefined;
 return (await checked(response)).json();
}
export async function getSnapshot(): Promise<Snapshot> {
 const dashboard=await optional('/dashboard?compact=1');
 const result=dashboard ?? await get('/state');
 const snapshot=normalize(result);
 if(result.reconciled){snapshot.gaps=[];return snapshot;}
 const extras=await Promise.allSettled([
  optional('/learning/report'),
  ...((snapshot.ventures || []).map(v=>optional(`/ventures/${encodeURIComponent(v.id)}/metrics`)))
 ]);
 const unauthorized=extras.find(r=>r.status==='rejected' && r.reason instanceof AuthError);
 if(unauthorized?.status==='rejected')throw unauthorized.reason;
 snapshot.gaps=dashboard ? [] : ['拡張ダッシュボードは未対応です。取得できた状態を表示しています。'];
 extras.forEach((r,i)=>{if(r.status==='rejected')snapshot.gaps!.push(i===0?'成長レポートを取得できませんでした。':'一部の事業指標を取得できませんでした。');
 else if(i===0)snapshot.report=r.value;
 else if(r.value)snapshot.ventures![i-1]={...snapshot.ventures![i-1],metrics:r.value};});
 return snapshot;
}
export async function putSettings(body: Row) { return (await checked(await request('/settings',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}))).json(); }
export async function deleteWord(id: string) { return (await checked(await request(`/vocabulary/${encodeURIComponent(id)}`,{method:'DELETE'}))).json(); }
export async function post(path: string, body: Row) { return (await checked(await request(path, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) }))).json(); }
export async function turn(body: Row, signal: AbortSignal, receive: (event:string, data:any)=>void) { const response = await checked(await request('/turns?stream=1', {method:'POST', headers:{'Content-Type':'application/json', Accept:'text/event-stream'}, body:JSON.stringify({...body,input:body.input ?? body.message,stream:true}), signal})); if (response.headers.get('content-type')?.includes('application/json')) receive('result', await response.json()); else await readEvents(response, receive); }
export async function downloadSave() { const response = await checked(await request('/save')); const blob = await response.blob(); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href=url; anchor.download=`dealsoul-${new Date().toISOString().slice(0,10)}.sqlite`; anchor.click(); setTimeout(()=>URL.revokeObjectURL(url),1000); }
export async function importSave(file: File) { if(file.size > 32*1024*1024) throw new Error('セーブの上限は32 MiBです。'); const magic = new TextDecoder().decode(await file.slice(0,16).arrayBuffer()); if (magic !== 'SQLite format 3\0') throw new Error('SQLite セーブファイルを選んでください。'); return (await checked(await request('/load', {method:'POST', headers:{'Content-Type':'application/octet-stream'}, body:file}))).json(); }

export function normalize(result: Row): Snapshot {
 const s=result.state || result;
 if(!s || !Number.isInteger(s.day) || !Number.isFinite(s.cash)) throw new Error('サーバーの状態データが不正です。');
 const data={...s,...result};
 const learning=data.learning;
 return {...data,state:{...s,time_slot:s.slot_name ?? s.time_slot ?? s.slot,location:s.entities?.find((e:Row)=>e.id===s.location_id)?.name || s.location_id || s.location},
 deals:[...(result.deals ?? s.deals ?? []).map((d:Row)=>({...d,status:d.status || d.state,title:d.title || d.terms?.title})),...(result.drafts ?? s.deal_drafts ?? []).filter((d:Row)=>!d.status || d.status==='draft').map((d:Row)=>({...d,status:'proposed',terms:d.terms ?? object(d.terms_json),title:d.terms?.title ?? object(d.terms_json).title}))],
 skill_map:learning?.skills ?? s.skills ?? s.skill_map ?? [],thinking_holes:learning?.holes ?? s.thinking_holes,
 learning_log:s.learning_log ?? learning?.learning_log,
 vocabulary:data.vocabulary ?? learning?.vocabulary,
 reviews:learning?.reviews,
 needs:result.discovered_needs ?? s.needs,
 entities:(s.entities || []).map((e:Row)=>({...e,...object(e.immutable_json),...e.immutable,...object(e.mutable_json),...e.mutable})),financials:data.financials};
}
