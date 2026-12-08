import { DomainError, invariant } from './engine.js';

export async function routeApi(req,res,url,ctx){
  const {store,game,services,readJson,readBody,sendJson,saveSnapshot,loadSnapshot}=ctx;const p=url.pathname,m=req.method;
  const result=async fn=>sendJson(res,200,await fn());
  const created=async fn=>sendJson(res,201,await fn());
  const json=()=>readJson(req);
  if(p==='/api/health'&&m==='GET')return sendJson(res,200,{ok:true,schema_version:2});
  if(p==='/api/state'&&m==='GET')return sendJson(res,200,{state:services.dashboard().state});
  if(p==='/api/new-game'&&m==='POST'){const b=await json();invariant(typeof b.player_name==='string'&&b.player_name.trim()&&b.player_name.length<=80,'player_name required');store.reset(b.player_name.trim());Object.assign(services,new (services.constructor)(store));return sendJson(res,200,{state:game.clientState()});}
  if(p==='/api/turns'&&m==='POST'){const b=await json();const r=b.turn_id===undefined?await game.turn(b.input,b.target||null):await game.replaceTurn(b);return sendJson(res,200,{...r,reconciliation:services.reconcile()});}
  if(p==='/api/advance'&&m==='POST'){const b=await json();return result(async()=>{const before=store.state().day;const r=services.advance(b.time_cost??1);for(let d=before+1;d<=r.state.day;d++)await game.dailyNarrative(d);return r;});}
  if(p==='/api/daily-close'&&m==='POST')return result(async()=>{const day=store.state().day+1;const r=services.dailyClose(day);await game.dailyNarrative(day);return r;});
  if(p==='/api/dashboard'&&m==='GET')return result(()=>url.searchParams.get('compact')==='1'?services.reconcile():services.dashboard());
  if(p==='/api/ledger'&&m==='GET')return result(()=>({financials:services.economy.financials(),entries:store.db.prepare('SELECT l.*,j.kind,j.created_at FROM ledger l JOIN journal_transactions j ON j.id=l.tx_id ORDER BY l.id DESC LIMIT 500').all().reverse()}));
  if(p==='/api/deals'&&m==='GET')return result(()=>({deals:store.db.prepare('SELECT id FROM deals ORDER BY sealed_day').all().map(x=>services.contracts.getDeal(x.id)),drafts:store.db.prepare("SELECT * FROM deal_drafts WHERE status='draft'").all().map(x=>({...x,terms:JSON.parse(x.terms_json)}))}));
  if(p==='/api/deals/propose'&&m==='POST')return created(async()=>({draft:services.contracts.propose(await json())}));
  let match=p.match(/^\/api\/deals\/([0-9a-f-]+)\/seal$/);
  if(match&&m==='POST'){const b=await json();return created(async()=>{const deal=services.contracts.seal(match[1],b.confirmation,{amends_deal_id:b.amends_deal_id});const reflection=await game.gradeScene('Sealed Deal: '+deal.terms.title,{reflection:services.settings().reflection_enabled,english:deal.language==='en'&&services.settings().english_correction});return {deal,reflection,state:game.clientState()};});}
  if(p==='/api/seal'&&m==='POST'){const b=await json();return created(async()=>{const deal=services.contracts.seal(b.draft_id,b.confirmation,{amends_deal_id:b.amends_deal_id});const reflection=await game.gradeScene('Sealed Deal: '+deal.terms.title,{reflection:services.settings().reflection_enabled,english:deal.language==='en'&&services.settings().english_correction});return {deal,reflection,state:game.clientState()};});}
  if(p==='/api/deals/clear-breach'&&m==='POST')return result(async()=>({state:services.contracts.clearBreach(await json())}));
  if(p==='/api/people'&&m==='GET')return result(()=>({people:store.state().entities.filter(e=>e.kind==='npc').map(e=>services.people.profile(e.id))}));
  match=p.match(/^\/api\/people\/([^/]+)\/note$/);
  if(match&&m==='POST'){const b=await json();return result(()=>services.people.saveNote(decodeURIComponent(match[1]),b.note));}
  match=p.match(/^\/api\/people\/([^/]+)$/);
  if(match&&m==='GET')return result(()=>services.people.profile(decodeURIComponent(match[1])));
  if(p==='/api/people/relation'&&m==='POST'){const b=await json();return result(()=>services.people.updatePlayer(b.npc_id,b.delta,b.reason));}
  if(p==='/api/people/link'&&m==='POST'){const b=await json();return result(()=>services.people.link(b.from_id,b.to_id,b.type,b.strength));}
  if(p==='/api/staff'&&m==='GET')return result(()=>({staff:store.db.prepare('SELECT * FROM staff').all()}));
  if(p==='/api/staff/hire'&&m==='POST')return created(async()=>({staff:services.people.hire(await json())}));
  match=p.match(/^\/api\/staff\/([0-9a-f-]+)\/fire$/);if(match&&m==='POST')return result(async()=>services.people.fire(match[1],(await json()).reason));
  if(p==='/api/map'&&m==='GET')return result(()=>({places:store.state().entities.filter(e=>e.kind==='place'),districts:['port','old_town','hill','downtown']}));
  if(p==='/api/world/generate'&&m==='POST')return created(async()=>game.discoverWorld(await json()));
  if(p==='/api/world/events'&&m==='GET')return result(()=>({events:store.db.prepare('SELECT * FROM world_events WHERE discovered=1 ORDER BY day DESC LIMIT 100').all().map(x=>({...x,detail:JSON.parse(x.detail_json)})),rumors:store.db.prepare("SELECT * FROM rumors WHERE to_id='player' ORDER BY day").all()}));
  if(p==='/api/needs'&&m==='GET')return result(()=>({needs:services.world.discovered()}));
  if(p==='/api/needs'&&m==='POST')return created(async()=>({need:services.ventures.createNeed(await json())}));
  match=p.match(/^\/api\/needs\/([0-9a-f-]+)\/discover$/);if(match&&m==='POST')return result(async()=>services.ventures.discover(match[1],(await json()).evidence));
  if(p==='/api/ventures'&&m==='GET')return result(()=>({ventures:store.db.prepare('SELECT id FROM ventures').all().map(x=>services.ventures.get(x.id))}));
  if(p==='/api/ventures'&&m==='POST')return created(async()=>({venture:services.ventures.create(await json())}));
  match=p.match(/^\/api\/ventures\/([0-9a-f-]+)(?:\/(prototype|launch|advertise|fit|needs|metrics))?$/);
  if(match&&m==='GET')return result(()=>match[2]==='metrics'?services.ventures.metrics(match[1]):services.ventures.get(match[1]));
  if(match&&m==='POST'){const b=await json();if(match[2]==='prototype')return result(()=>services.ventures.prototype(match[1],b));if(match[2]==='launch')return result(()=>services.ventures.launch(match[1],b));if(match[2]==='advertise')return result(()=>services.ventures.advertise(match[1],b.amount));if(match[2]==='fit')return result(()=>services.ventures.assessFit(match[1],b));if(match[2]==='needs')return result(()=>services.ventures.attachNeed(match[1],b.need_id));}
  if(p==='/api/market/trade'&&m==='POST'){const b=await json();return result(()=>({state:services.economy.trade(b)}));}
  if(p==='/api/market'&&m==='GET')return result(()=>({market:store.db.prepare('SELECT * FROM market').all()}));
  if(p==='/api/learning'&&m==='GET')return result(()=>services.learning.status());
  if(p==='/api/learning/practice'&&m==='POST'){const b=await json();return result(()=>services.learning.practice(b.domain,b.evidence,b.score??1));}
  if(p==='/api/learning/hole'&&m==='POST'){const b=await json();return result(()=>services.learning.hole(b.key,b.evidence));}
  if(p==='/api/learning/hole-practice'&&m==='POST'){const b=await json();return result(()=>services.learning.closePractice(b.key,b.demonstrated));}
  if(p==='/api/learning/review'&&m==='POST')return created(async()=>({review:services.learning.review(await json())}));
  if(p==='/api/learning/report'&&m==='GET')return result(()=>services.learning.weeklyReport(store.state().day));
  match=p.match(/^\/api\/learning\/review\/([0-9a-f-]+)\/answer$/);if(match&&m==='POST')return result(async()=>services.learning.answerReview(match[1],(await json()).answer));
  if(p==='/api/pitches'&&m==='POST'){const b=await json();return created(async()=>{const p=services.pitches.start(b.tiger_id,b.plan);return {pitch:p,opening:await game.pitchExchange(p.id,null)};});}
  match=p.match(/^\/api\/pitches\/([0-9a-f-]+)(?:\/(exchange|timeout|score))?$/);
  if(match&&m==='GET')return result(()=>services.pitches.get(match[1]));
  if(match&&m==='POST'){const b=await json();if(match[2]==='exchange')return result(()=>game.pitchExchange(match[1],b.input));if(match[2]==='timeout')return result(()=>game.minaTurn('タイム'));if(match[2]==='score')throw new DomainError('Tiger scores are generated from the persisted interview; use exchange');}
  if(p==='/api/conversations'&&m==='GET')return result(()=>({turns:game.recentTurns()}));
  if(p==='/api/discoveries'&&m==='POST'){const b=await json();return result(()=>services.world.investigate(b));}
  if(p==='/api/discoveries'&&m==='GET')return result(()=>({needs:services.world.discovered(),facts:store.db.prepare("SELECT * FROM facts WHERE source!='city' OR subject_id=?").all(store.state().location_id),events:store.db.prepare('SELECT * FROM world_events WHERE discovered=1').all()}));
  if(p==='/api/vocabulary'&&m==='GET')return result(()=>({vocabulary:services.learning.vocabulary()}));
  if(p==='/api/vocabulary'&&m==='POST')return created(async()=>({word:services.learning.saveWord(await json())}));
  match=p.match(/^\/api\/vocabulary\/([0-9a-f-]+)$/);if(match&&m==='DELETE')return result(()=>({deleted:store.db.prepare('DELETE FROM vocabulary WHERE id=?').run(match[1]).changes>0}));
  if(p==='/api/settings'&&m==='GET')return result(()=>services.settings());
  if(p==='/api/settings'&&m==='PUT')return result(async()=>services.updateSettings(await json()));
  if(p==='/api/save'&&m==='GET')return saveSnapshot(store);
  if(p==='/api/load'&&m==='POST'){await loadSnapshot(store,await readBody(req));Object.assign(services,new (services.constructor)(store));return sendJson(res,200,{state:game.clientState()});}
  return null;
}
export { DomainError };
