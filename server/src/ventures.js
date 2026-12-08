import { id, integer, invariant, object, text, rng, clamp } from './engine.js';

const NEED_KEYS=['holder_id','location_id','pain','alternative','people','frequency','max_price','user_id','payer_id'];
export class Ventures{
  constructor(store,economy){this.store=store;this.db=store.db;this.economy=economy;}
  createNeed(input){
    for(const k of ['holder_id','location_id'])invariant(this.db.prepare('SELECT 1 FROM entities WHERE id=?').get(input[k]),`unknown ${k}`);
    invariant(text(input.pain,2000)&&text(input.alternative,1000)&&integer(input.people,1,10000000)&&typeof input.frequency==='number'&&input.frequency>0&&input.frequency<=1000&&integer(input.max_price,0,1_000_000_000),'invalid need');
    const needId=id();this.db.prepare('INSERT INTO needs(id,holder_id,location_id,pain,alternative,people,frequency,max_price,user_id,payer_id,discovered,created_day) VALUES(?,?,?,?,?,?,?,?,?,?,0,?)').run(needId,input.holder_id,input.location_id,input.pain,input.alternative,input.people,input.frequency,input.max_price,input.user_id??null,input.payer_id??null,this.store.state().day);
    return this.getNeed(needId,false);
  }
  getNeed(needId,reveal=true){const n=this.db.prepare('SELECT * FROM needs WHERE id=?').get(needId);invariant(n,'need not found','not_found',404);if(!reveal&&!n.discovered)delete n.pain,delete n.alternative,delete n.max_price;return n;}
  discover(needId,evidence){invariant(text(evidence,1000),'observation or question evidence required');const n=this.getNeed(needId);invariant(this.store.state().location_id===n.location_id,'must investigate at the need location');this.db.prepare('UPDATE needs SET discovered=1 WHERE id=?').run(needId);this.db.prepare('INSERT INTO learning_log(day,kind,content_json) VALUES(?,\'need_discovery\',?)').run(this.store.state().day,JSON.stringify({need_id:needId,evidence}));return this.getNeed(needId);}
  create(input){
    invariant(text(input.name,200)&&object(input.spec),'venture name and specification required');
    invariant(text(input.spec.purpose,2000)&&text(input.spec.user,1000)&&text(input.spec.input,1000)&&text(input.spec.output,1000),'product purpose/user/input/output required');
    invariant(['sale','custom','subscription'].includes(input.model),'model must be sale/custom/subscription');
    invariant(integer(input.price,0,1_000_000_000)&&integer(input.monthly_price??0,0,1_000_000_000),'invalid venture price');
    invariant([input.quality??0.5,input.fit??0].every(x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1)&&integer(input.capacity??0,0,1000000),'invalid quality/fit/capacity');
    invariant(typeof(input.spec.magic_stones_per_use??0)==='number'&&Number.isFinite(input.spec.magic_stones_per_use??0)&&(input.spec.magic_stones_per_use??0)>=0&&(input.spec.magic_stones_per_use??0)<=1000000&&integer(input.spec.rent_per_day??0,0,1000000000),'invalid operating costs');
    const day=this.store.state().day,ventureId=id();
    this.store.transaction(()=>{
      this.db.prepare('INSERT INTO ventures(id,name,spec_json,status,price,monthly_price,created_day) VALUES(?,?,?,\'design\',?,?,?)').run(ventureId,input.name,JSON.stringify({...input.spec,model:input.model}),input.price,input.monthly_price??0,day);
      this.db.prepare('INSERT INTO venture_metrics(venture_id,quality,fit,fit_reason,capacity) VALUES(?,?,?,?,?)').run(ventureId,input.quality??0.5,input.fit??0,input.fit_reason||'Not validated',input.capacity??0);
      this.economy.milestone('first_venture',day,ventureId);
    });return this.get(ventureId);
  }
  get(ventureId){const v=this.db.prepare('SELECT * FROM ventures WHERE id=?').get(ventureId);invariant(v,'venture not found','not_found',404);return {...v,spec:JSON.parse(v.spec_json),metrics:this.db.prepare('SELECT * FROM venture_metrics WHERE venture_id=?').get(ventureId),need_ids:this.db.prepare('SELECT need_id FROM venture_needs WHERE venture_id=?').all(ventureId).map(x=>x.need_id),staff:this.db.prepare('SELECT s.* FROM staff s JOIN venture_staff vs ON vs.staff_id=s.id AND vs.assigned=1 WHERE vs.venture_id=?').all(ventureId),incidents:this.db.prepare('SELECT * FROM incidents WHERE venture_id=?').all(ventureId)};}
  attachNeed(ventureId,needId){this.get(ventureId);this.getNeed(needId);this.db.prepare('INSERT OR IGNORE INTO venture_needs(venture_id,need_id) VALUES(?,?)').run(ventureId,needId);return this.get(ventureId);}
  assessFit(ventureId,{fit,reason}){this.get(ventureId);invariant(typeof fit==='number'&&fit>=0&&fit<=1&&text(reason,1000),'fit must be 0..1 with evidence');this.db.prepare('UPDATE venture_metrics SET fit=?,fit_reason=? WHERE venture_id=?').run(fit,reason,ventureId);return this.get(ventureId);}
  prototype(ventureId,{material_cost=0,development_days=1,tools_quality=0.5,collaborator_quality=0.5}={}){
    const v=this.get(ventureId);invariant(v.status==='design','prototype only from design');invariant(integer(material_cost,0,this.store.cash())&&integer(development_days,1,365),'invalid prototype cost/days');
    invariant([tools_quality,collaborator_quality].every(x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1),'invalid prototype tools or collaborator quality');
    const random=rng(`${ventureId}:prototype`);const quality=clamp((tools_quality+collaborator_quality)/2*0.6+random()*0.4,0.05,1);
    this.store.transaction(()=>{if(material_cost>0)this.store.postTransaction('prototype',`${v.name} materials`,[['other_expense',material_cost,0],['cash',0,material_cost]]);this.db.prepare("UPDATE ventures SET status='prototype' WHERE id=?").run(ventureId);this.db.prepare('UPDATE venture_metrics SET quality=?,capacity=? WHERE venture_id=?').run(quality,Math.max(1,Math.floor(quality*10)),ventureId);});
    return {venture:this.get(ventureId),development_days,quality};
  }
  launch(ventureId,{awareness=0.1,capacity=null}={}){const v=this.get(ventureId);invariant(['prototype','design'].includes(v.status),'cannot relaunch');invariant(typeof awareness==='number'&&awareness>=0&&awareness<=1&&(capacity==null||integer(capacity,0,1000000)),'invalid awareness/capacity');this.db.prepare("UPDATE ventures SET status='operating' WHERE id=?").run(ventureId);this.db.prepare('UPDATE venture_metrics SET awareness=?,capacity=COALESCE(?,capacity) WHERE venture_id=?').run(awareness,capacity,ventureId);return this.get(ventureId);}
  advertise(ventureId,amount){this.get(ventureId);invariant(integer(amount,1,this.store.cash()),'invalid marketing spend');this.store.postTransaction('marketing','venture advertising',[['expense',amount,0],['cash',0,amount]]);this.db.prepare('UPDATE venture_metrics SET awareness=MIN(1,awareness+?),marketing_spend=marketing_spend+? WHERE venture_id=?').run(Math.min(0.3,amount/10000),amount,ventureId);return this.get(ventureId);}
  processDay(day){
    const results=[];
    for(const v of this.db.prepare("SELECT * FROM ventures WHERE status='operating'").all()){
      const m=this.db.prepare('SELECT * FROM venture_metrics WHERE venture_id=?').get(v.id);const spec=JSON.parse(v.spec_json);
      const links=this.db.prepare('SELECT n.*,vn.weight FROM venture_needs vn JOIN needs n ON n.id=vn.need_id WHERE vn.venture_id=?').all(v.id);
      let sales=0;
      for(const n of links){const price=spec.model==='subscription'||v.monthly_price>0?v.monthly_price:v.price;const acceptance=price<=n.max_price?Math.max(0.1,1-price/Math.max(1,n.max_price)*0.4):Math.max(0,1-(price-n.max_price)/Math.max(1,n.max_price)*4);sales+=n.people*n.frequency/30*m.awareness*m.fit*acceptance*n.weight;}
      const competitors=this.db.prepare('SELECT * FROM competitors WHERE venture_id=?').all(v.id);
      const daily=Math.max(0,Math.min(m.capacity,Math.floor(sales/(1+competitors.length))));
      const subscription=v.monthly_price>0;const revenue=subscription?(daily+(day%30===0?m.active_customers:0))*v.monthly_price:daily*v.price;
      const magicCost=Math.max(0,Math.floor(daily*(spec.magic_stones_per_use||0)*this.db.prepare("SELECT current_price FROM market WHERE item_id='magic_stone_small'").get().current_price));
      if(revenue>0)this.store.postTransaction('venture_revenue',`${v.name} day ${day}`,[['cash',revenue,0],['service_revenue',0,revenue]]);
      if(magicCost>0)this.store.postTransaction('venture_magic_cost',`${v.name} magic`,[['cost_of_goods',magicCost,0],['cash',0,magicCost]]);
      const churn=subscription?Math.floor(m.active_customers*(0.02+(1-m.quality)*0.1)):0;const active=subscription?Math.max(0,m.active_customers+daily-churn):0;
      const support=daily*(1-m.quality)*60;
      let incident=null;
      const random=rng(`${day}:${v.id}:operations`);const holes=['exception','permissions','failure_handling'].filter(k=>!spec[k]);
      if(holes.length&&random()<0.015*holes.length){incident=holes[Math.floor(random()*holes.length)];this.db.prepare('INSERT INTO incidents(id,venture_id,day,kind,detail) VALUES(?,?,?,?,?)').run(id(),v.id,day,'specification_hole',`Unspecified ${incident} caused an operational incident`);this.db.prepare('UPDATE venture_metrics SET awareness=MAX(0,awareness-0.05) WHERE venture_id=?').run(v.id);}
      this.db.prepare(`UPDATE venture_metrics SET awareness=MAX(0,MIN(1,awareness+?-0.002)),active_customers=?,churned_customers=churned_customers+?,acquired_customers=acquired_customers+?,support_minutes=support_minutes+?,magic_cost=magic_cost+?,revenue_to_date=revenue_to_date+?,expenses_to_date=expenses_to_date+?,last_sales_day=? WHERE venture_id=?`).run(daily*m.quality*0.002,active,churn,daily,support,magicCost,revenue,magicCost,day,v.id);
      if(m.revenue_to_date>m.expenses_to_date&&day-v.created_day>=5&&!competitors.length&&spec.imitation_barrier!=='high'){this.db.prepare('INSERT INTO competitors(id,venture_id,owner_id,created_day) VALUES(?,?,?,?)').run(id(),v.id,'leonard_ardel',day);this.db.prepare('INSERT INTO world_events(id,day,kind,actor_id,detail_json,public_hint) VALUES(?,?,?,?,?,?)').run(id(),day,'competitor_entry','leonard_ardel',JSON.stringify({venture_id:v.id}),'A rival is selling a similar service.');}
      for(const c of competitors){if(c.cash<0)continue;const units=Math.min(m.capacity,Math.floor(sales/(1+competitors.length)));const rivalRevenue=subscription?units*v.monthly_price:units*v.price;const rivalCost=Math.floor(units*(spec.magic_stones_per_use||0)*this.db.prepare("SELECT current_price FROM market WHERE item_id='magic_stone_small'").get().current_price);this.db.prepare('UPDATE competitors SET cash=cash+?,revenue=revenue+?,expenses=expenses+? WHERE id=?').run(rivalRevenue-rivalCost,rivalRevenue,rivalCost,c.id);for(const n of links)this.db.prepare('UPDATE needs SET people=MAX(0,people-?) WHERE id=?').run(Math.floor(units/10),n.id);}
      if(incident){for(const n of links)this.db.prepare('UPDATE player_relations SET trust=MAX(-100,trust-3) WHERE npc_id=?').run(n.holder_id);}
      results.push({reason:links.length?'Demand, fit, price and capacity determine sales':'No observed customer need matches this product',venture_id:v.id,daily_units:daily,revenue,magic_cost:magicCost,active_customers:active,churn,incident});
      if(subscription&&active>0)this.economy.milestone('first_subscription',day,v.id);
    }return results;
  }
  metrics(ventureId){const v=this.get(ventureId),m=v.metrics;return {...m,mrr:m.active_customers*v.monthly_price,churn_rate:m.active_customers+m.churned_customers?m.churned_customers/(m.active_customers+m.churned_customers):0,cac:m.acquired_customers?m.marketing_spend/m.acquired_customers:0,ltv:m.churned_customers?(m.revenue_to_date/Math.max(1,m.churned_customers)):null,support_hours:m.support_minutes/60};}
}
