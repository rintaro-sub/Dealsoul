import type { Snapshot } from './types.ts';
export interface Draft { text:string; revision:number; sent?:string }
export type Drafts = Record<string,Draft>;
export const blankDrafts=():Drafts=>({gm:{text:'',revision:0},mina:{text:'',revision:0}});
const prefix='dealsoul-draft:';
export function gameScope(s:Snapshot) {
 const state=s.state;
 return encodeURIComponent(JSON.stringify([state.game_id ?? state.id ?? 'game',state.created_at ?? '',state.player_name ?? '']));
}
export function readDrafts(storage:Storage,scope:string):Drafts {
 try { const data=JSON.parse(storage.getItem(prefix+scope)||'{}');const drafts=blankDrafts();
 for(const key of ['gm','mina'])if(typeof data[key]?.text==='string')drafts[key]={text:data[key].text.slice(0,4000),revision:0,sent:typeof data[key].sent==='string'?data[key].sent:undefined};return drafts;
 }catch{return blankDrafts();}
}
export function writeDrafts(storage:Storage,scope:string,drafts:Drafts) {try{if(Object.values(drafts).some(d=>d.text))storage.setItem(prefix+scope,JSON.stringify(drafts));else storage.removeItem(prefix+scope);return true;}catch{return false;}}
export function clearDraftStorage(storage:Storage) {try{for(let i=storage.length-1;i>=0;i--){const key=storage.key(i);if(key?.startsWith(prefix) || key?.startsWith('dealsoul-pending:') || key?.startsWith('dealsoul-edit:'))storage.removeItem(key);}}catch{}}
export function completeDraft(draft:Draft,submitted:Draft,retain:boolean):Draft {
 if(draft.revision!==submitted.revision || draft.text!==submitted.text)return draft;
 return {...draft,text:retain?draft.text:'',sent:submitted.text};
}
export interface Preferences { retain:boolean; feedback:boolean; reduced:boolean }
export function readPreferences():Preferences {try{const p=JSON.parse(localStorage.getItem('dealsoul-preferences')||'{}');return {retain:p?.retain===true,feedback:p?.feedback===true,reduced:p?.reduced===true};}catch{return {retain:false,feedback:false,reduced:false};}}
export function savePreferences(preferences:Preferences) {try{localStorage.setItem('dealsoul-preferences',JSON.stringify(preferences));}catch{}}
export function nearBottom(el:Pick<HTMLElement,'scrollHeight'|'scrollTop'|'clientHeight'>){return el.scrollHeight-el.scrollTop-el.clientHeight<80;}
export function pendingRequest(storage:Storage,scope:string):string {try{return storage.getItem('dealsoul-pending:'+scope) || '';}catch{return '';}}
export function savePendingRequest(storage:Storage,scope:string,text:string) {try{if(text)storage.setItem('dealsoul-pending:'+scope,text);else storage.removeItem('dealsoul-pending:'+scope);return true;}catch{return false;}}
