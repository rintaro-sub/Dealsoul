import { publicProfile } from './public-profiles.js';
import { id, integer, invariant, object, text, rng } from './engine.js';
import { ensureEntity } from './schema.js';
import { validateWorldSchema } from './world-schema.js';
const DISTRICT_CAPS={port:{tavern:8,lodging:5,eatery:8,warehouse:12,stall:20},old_town:{workshop:20,guild:8,eatery:5,contract:5},hill:{luxury:6,bank:3,trading:10},downtown:{eatery:8,pawn:4,employment:3,retail:12}};
export class World{
  constructor(store,learning,economy){this.store=store;this.db=store.db;this.learning=learning;this.economy=economy;}
  find({district_id,shop_type,keyword=''}){
    invariant(DISTRICT_CAPS[district_id]&&DISTRICT_CAPS[district_id][shop_type],'unknown district/shop type');
    const places=this.store.state().entities.filter(e=>e.kind==='place'&&e.immutable.district_id===district_id&&e.immutable.shop_type===shop_type);
    return places.find(e=>!keyword||e.name.includes(keyword))||(places.length>=DISTRICT_CAPS[district_id][shop_type]?places[0]:null);
  }
  applyDaily(day,o){
    invariant(object(o)&&Array.isArray(o.events)&&o.events.length>=1&&o.events.length<=3,'one to three city events required');
    this.store.transaction(()=>{for(const e of o.events){for(const ref of ['actor_id','location_id'])invariant(this.db.prepare('SELECT 1 FROM entities WHERE id=?').get(e[ref]),'unknown city event reference');invariant(text(e.public_hint,1000)&&text(e.fact,2000),'event fact and hint required');const eventId=this.event(day,{...e,detail:{fact:e.fact}});this.db.prepare('INSERT INTO facts(id,subject_id,fact,source,created_day) VALUES(?,?,?,?,?)').run(id(),e.actor_id,e.fact,'city',day);if(e.need){const n=e.need;invariant(n.holder_id===e.actor_id&&n.location_id===e.location_id,'need must belong to event');this.validateNeed(n);this.createNeedFor(n);}if(e.market){const m=e.market;invariant(this.db.prepare('SELECT 1 FROM market WHERE item_id=?').get(m.item_id)&&integer(m.demand_delta??0,-50,50)&&integer(m.supply_delta??0,-50,50),'invalid market event');this.db.prepare('UPDATE market SET demand=MAX(1,demand+?),supply=MAX(1,supply+?) WHERE item_id=?').run(m.demand_delta??0,m.supply_delta??0,m.item_id);}
      if(e.relation){const r=e.relation;invariant([r.from_id,r.to_id].every(x=>this.db.prepare("SELECT 1 FROM entities WHERE id=? AND kind='npc'").get(x))&&text(r.type,100)&&integer(r.strength,-100,100),'invalid city relation');this.db.prepare('INSERT INTO relations(id,from_id,to_id,type,strength) VALUES(?,?,?,?,?) ON CONFLICT(from_id,to_id,type) DO UPDATE SET strength=excluded.strength').run(id(),r.from_id,r.to_id,r.type,r.strength);}this.db.prepare('INSERT INTO rumors(id,event_id,day,from_id,text,hops) VALUES(?,?,?,?,?,0)').run(id(),eventId,day,e.actor_id,e.public_hint);}});
  }
  validateNeed(n){invariant(text(n.pain,2000)&&text(n.alternative,1000)&&integer(n.people,1,10000000)&&typeof n.frequency==='number'&&n.frequency>0&&n.frequency<=1000&&integer(n.max_price,0,1000000000),'invalid generated need');}
  generateLocation(generated){
    validateWorldSchema(generated);
    const {district_id,shop_type,name,owner,prices,hours,customers,needs,relationships}=generated;
    const caps=DISTRICT_CAPS[district_id];invariant(caps&&integer(caps[shop_type],1,1000),'unknown district/shop type');
    const count=this.db.prepare("SELECT COUNT(*) n FROM entities WHERE kind='place' AND json_extract(immutable_json,'$.district_id')=? AND json_extract(immutable_json,'$.shop_type')=?").get(district_id,shop_type).n;
    invariant(count<caps[shop_type],'shop type at district cap');
    for(const [item,value] of Object.entries(prices)){const quote=this.db.prepare('SELECT current_price FROM market WHERE item_id=?').get(item);if(quote)invariant(value>=Math.floor(quote.current_price*0.5)&&value<=Math.ceil(quote.current_price*2),'generated price conflicts with market');}
    for(const [i,r] of relationships.entries())invariant(this.db.prepare("SELECT 1 FROM entities WHERE id=? AND kind='npc'").get(r.to_id),`world.relationships[${i}].to_id: expected existing NPC ID`);
    const entityId=`place_${id()}`;
    this.store.transaction(()=>{
      ensureEntity(this.store,{entityId:owner.id,kind:'npc',name:owner.name,immutable:owner},'world');
      this.db.prepare('INSERT INTO npc_public_profiles(npc_id,profile_json) VALUES(?,?) ON CONFLICT(npc_id) DO NOTHING').run(owner.id,JSON.stringify(publicProfile(owner.public_profile)));
      ensureEntity(this.store,{entityId,kind:'place',name,immutable:{district_id,shop_type,owner_id:owner.id,prices,hours,customers}},'world');
      for(const n of needs)this.createNeedFor({...n,holder_id:owner.id,location_id:entityId});
      for(const r of relationships||[])this.db.prepare('INSERT INTO relations(id,from_id,to_id,type,strength) VALUES(?,?,?,?,?)').run(id(),owner.id,r.to_id,r.type,r.strength);
    });return {location_id:entityId,owner_id:owner.id};
  }
  createNeedFor(n){const needId=id();this.db.prepare('INSERT INTO needs(id,holder_id,location_id,pain,alternative,people,frequency,max_price,user_id,payer_id,created_day) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(needId,n.holder_id,n.location_id,n.pain,n.alternative,n.people,n.frequency,n.max_price,n.user_id??null,n.payer_id??null,this.store.state().day);return needId;}
  event(day,{kind='daily',actor_id=null,location_id=null,detail={},public_hint='Something changed in town.'}={}){const eventId=id();this.db.prepare('INSERT INTO world_events(id,day,kind,actor_id,location_id,detail_json,public_hint) VALUES(?,?,?,?,?,?,?)').run(eventId,day,kind,actor_id,location_id,JSON.stringify(detail),public_hint);return eventId;}
  simulate(day){
    const random=rng(`${day}:world`);const events=[];
    const domains=this.learning.director(day).domains;
    for(const domain of domains.slice(0,1)){const eventId=this.event(day,{kind:'learning_opportunity',location_id:'port',detail:{domain},public_hint:`A situation involving ${domain} is unfolding near the harbor.`});const opportunityId=id();this.db.prepare('INSERT INTO opportunities(id,day,domain,title,detail_json,expires_day,public_hint) VALUES(?,?,?,?,?,?,?)').run(opportunityId,day,domain,`Opportunity: ${domain}`,JSON.stringify({event_id:eventId}),day+7,`A rumor about ${domain} reaches the harbor.`);events.push(eventId);}
    const kinds=['weather','market_shock','accident','rumor','guild_dispute'];const kind=kinds[Math.floor(random()*kinds.length)];
    const eventId=this.event(day,{kind,actor_id:'leonard_ardel',location_id:'port',detail:{seed:hashNumber(random())},public_hint:'Dockworkers discuss a development that may affect trade.'});events.push(eventId);
    if(random()<0.5){const eid=this.event(day,{kind:'rival_activity',actor_id:'leonard_ardel',location_id:'old_town',detail:{activity:'customer_research'},public_hint:'Leonard was seen interviewing shopkeepers.'});events.push(eid);}
    this.propagateRumors(day);return events;
  }
  propagateRumors(day){
    // Snapshot yesterday's frontier: a rumor can traverse only one graph edge per day.
    const frontier=this.db.prepare('SELECT * FROM rumors WHERE day<?').all(day);
    for(const r of frontier){const holder=r.to_id||r.from_id;const edges=this.db.prepare('SELECT * FROM relations WHERE from_id=? OR to_id=?').all(holder,holder);for(const edge of edges){const next=edge.from_id===holder?edge.to_id:edge.from_id;if(next==='player'||next==='mina')continue;const seen=this.db.prepare('SELECT 1 FROM rumors WHERE event_id=? AND (to_id=? OR (to_id IS NULL AND from_id=?))').get(r.event_id,next,next);if(!seen)this.db.prepare('INSERT INTO rumors(id,event_id,day,from_id,to_id,text,hops) VALUES(?,?,?,?,?,?,?)').run(id(),r.event_id,day,holder,next,r.text,r.hops+1);}}
    for(const e of this.db.prepare('SELECT * FROM world_events WHERE day=? AND actor_id IS NOT NULL').all(day))if(!this.db.prepare('SELECT 1 FROM rumors WHERE event_id=?').get(e.id))this.db.prepare('INSERT INTO rumors(id,event_id,day,from_id,text,hops) VALUES(?,?,?,?,?,0)').run(id(),e.id,day,e.actor_id,e.public_hint);
  }

  daily(day){this.simulate(day);for(const n of this.db.prepare('SELECT * FROM needs').all()){if(rng(`${day}:${n.id}:need`)()<0.03)this.db.prepare('UPDATE needs SET people=MAX(0,people-1) WHERE id=?').run(n.id);}}
  investigate({npc_id,evidence}){invariant(text(evidence,1000)&&this.db.prepare("SELECT 1 FROM entities WHERE id=? AND kind='npc' AND id!='mina'").get(npc_id),'NPC and question evidence required');const local=this.store.state().location_id;const rumors=this.db.prepare('SELECT r.*,e.location_id FROM rumors r JOIN world_events e ON e.id=r.event_id WHERE r.to_id=? OR (r.to_id IS NULL AND r.from_id=?)').all(npc_id,npc_id).filter(r=>r.location_id===local||this.db.prepare("SELECT 1 FROM entities WHERE id=? AND json_extract(immutable_json,'$.owner_id')=?").get(local,npc_id));for(const r of rumors){this.db.prepare('UPDATE world_events SET discovered=1 WHERE id=?').run(r.event_id);if(!this.db.prepare("SELECT 1 FROM rumors WHERE event_id=? AND to_id='player'").get(r.event_id))this.db.prepare('INSERT INTO rumors(id,event_id,day,from_id,to_id,text,hops) VALUES(?,?,?,?,?,?,?)').run(id(),r.event_id,this.store.state().day,npc_id,'player',r.text,r.hops+1);}return {rumors};}
  discovered(){return this.db.prepare('SELECT * FROM needs WHERE discovered=1').all();}
}
function hashNumber(n){return Math.floor(n*4294967296)>>>0;}
