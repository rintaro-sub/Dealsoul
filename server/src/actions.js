import { id, invariant, integer, text, object } from './engine.js';

export const ACTION_TYPES = ['buy','sell','pay','receive','borrow','repay','hire','fire','rent','move','inventory_adjust','craft','gift','promise','relation_delta','reveal_need','create_venture','update_venture','propose_deal','seal_deal','start_pitch','end_scene'];
export function applyAction(s,a,{confirmed=false}={}) {
  const {store,economy,contracts,ventures,people,pitches}=s, db=store.db;
  invariant(object(a)&&ACTION_TYPES.includes(a.type),'unsupported action');
  const npc = n => invariant(n!=='mina'&&db.prepare("SELECT 1 FROM entities WHERE id=? AND kind='npc'").get(n),'unknown NPC');
  const amount = n => invariant(integer(n,1,1_000_000_000),'positive copper integer required');
  const memo = () => {invariant(text(a.reason||a.memo,1000),'reason required');return a.reason||a.memo;};
  const pay = (n,account,why) => {amount(n);invariant(n<=store.cash(),'payment exceeds available cash');store.postTransaction(a.type,why,[[account,n,0],['cash',0,n]]);};
  const adjust = (item,delta,name,unitCost=0) => {
    invariant(text(item,100)&&integer(delta,-100000,100000)&&delta!==0&&integer(unitCost,0,1_000_000_000),'invalid inventory adjustment');
    const old=db.prepare('SELECT * FROM inventory WHERE item_id=?').get(item);
    invariant((old?.quantity||0)+delta>=0,'insufficient inventory');
    const cost=old?.unit_cost??unitCost, value=Math.abs(delta)*cost;
    db.prepare(`INSERT INTO inventory(item_id,name,quantity,unit_cost,metadata_json) VALUES(?,?,?,?, '{}') ON CONFLICT(item_id) DO UPDATE SET quantity=excluded.quantity`).run(item,name||old?.name||item,(old?.quantity||0)+delta,cost);
    if(value)store.postTransaction(a.type,memo(),delta>0?[['inventory',value,0],['other_income',0,value]]:[['other_expense',value,0],[item==='old_cart'?'cart':'inventory',0,value]]);
  };
  switch(a.type){
    case 'buy':case 'sell':economy.trade({...a,direction:a.type});return {item_id:a.item_id,quantity:a.quantity,cash:store.cash()};
    case 'pay':npc(a.recipient_id);invariant(['expense','wages','rent','other_expense'].includes(a.account),'invalid account');return pay(a.amount,a.account,memo());
    case 'receive':npc(a.sender_id);amount(a.amount);return store.postTransaction('receive',memo(),[['cash',a.amount,0],['service_revenue',0,a.amount]]);
    case 'borrow': {
      // Borrowing is proposed as a Deal. Funds arrive only after explicit sealing.
      npc(a.lender_id);amount(a.principal);invariant(integer(a.due_day,store.state().day+1,100000)&&typeof a.rate_per_30_days==='number'&&a.rate_per_30_days>=0&&a.rate_per_30_days<=1,'invalid loan terms');
      const collateral=a.collateral||[];invariant(Array.isArray(collateral)&&collateral.every(x=>db.prepare('SELECT 1 FROM inventory WHERE item_id=? AND quantity>0').get(x)),'invalid collateral');
      const repayment=a.principal+Math.ceil(a.principal*a.rate_per_30_days*(a.due_day-store.state().day)/30);
      return contracts.propose({counterparty_id:a.lender_id,terms:{title:'Loan',obligations:{player:`Repay ${repayment} copper by day ${a.due_day}`, [a.lender_id]:`Advance ${a.principal} copper on sealing`},due_day:a.due_day,loan:{principal:a.principal,rate:a.rate_per_30_days,amount_due:repayment,collateral},default:{penalty_amount:a.penalty_amount??0}}});
    }
    case 'repay':{const l=db.prepare("SELECT * FROM loans WHERE id=? AND status='active'").get(a.loan_id);invariant(l,'active loan missing');const terms=contracts.getDeal(l.deal_id).terms;invariant(terms.early_repayment!==false,'early repayment prohibited');invariant(store.cash()>=l.amount_due,'repayment exceeds available cash');return economy.settleLoan(l,store.state().day);}
    case 'hire':return people.hire(a);
    case 'fire':return people.fire(a.staff_id,a.reason);
    case 'rent':npc(a.landlord_id);invariant(integer(a.daily_rent,1,1000000)&&db.prepare("SELECT 1 FROM entities WHERE id=? AND kind='place'").get(a.location_id),'invalid rent');return contracts.propose({counterparty_id:a.landlord_id,terms:{title:'Rent',obligations:{player:`Pay ${a.daily_rent} copper daily`,[a.landlord_id]:'Provide occupancy'},obligation_schedule:[{kind:'pay',obligor_id:'player',obligee_id:a.landlord_id,amount:a.daily_rent,due_day:store.state().day+1,recurring_days:1,description:'Daily rent'}],occupancy:a.location_id}});
    case 'move':invariant(db.prepare("SELECT 1 FROM entities WHERE id=? AND kind='place'").get(a.location_id),'unknown move location');if(a.travel_cost)pay(a.travel_cost,'other_expense','Travel fare');invariant(integer(a.travel_days??0,0,365),'invalid travel days');for(let d=0;d<(a.travel_days||0);d++)s.advance(4);db.prepare('UPDATE game_state SET location_id=? WHERE id=1').run(a.location_id);return;
    case 'inventory_adjust':{const result=adjust(a.item_id,a.quantity_delta,a.item_name,a.unit_cost);if(a.metadata){invariant(object(a.metadata)&&(a.metadata.expires_day==null||integer(a.metadata.expires_day,store.state().day,100000))&&(a.metadata.spoilage_rate==null||typeof a.metadata.spoilage_rate==='number'&&a.metadata.spoilage_rate>=0&&a.metadata.spoilage_rate<=1),'invalid inventory metadata');db.prepare('UPDATE inventory SET metadata_json=? WHERE item_id=?').run(JSON.stringify(a.metadata),a.item_id);}return result;}
    case 'craft':invariant(Array.isArray(a.materials)&&a.materials.length>0,'craft materials required');for(const m of a.materials){invariant(integer(m.quantity,1,100000),'invalid material quantity');adjust(m.item_id,-m.quantity);}if(a.cost)pay(a.cost,'other_expense',memo());invariant(integer(a.quantity,1,100000),'invalid crafted quantity');return adjust(a.item_id,a.quantity,a.item_name,a.unit_cost??0);
    case 'gift':npc(a.npc_id);if(a.amount)pay(a.amount,'other_expense',memo());else {invariant(integer(a.quantity,1,100000),'invalid gift quantity');adjust(a.item_id,-a.quantity);}return people.updatePlayer(a.npc_id,{obligation:1},memo());
    case 'promise':npc(a.npc_id);return db.prepare('INSERT INTO memories(id,npc_id,day,text) VALUES(?,?,?,?)').run(id(),a.npc_id,store.state().day,`Promise (nonbinding): ${memo()}`);
    case 'relation_delta':npc(a.npc_id);for(const k of ['trust','affection','respect','obligation','grudge'])invariant(a[k]==null||integer(a[k],-5,5),'relation delta must be -5..5');return people.updatePlayer(a.npc_id,a,a.reason);
    case 'reveal_need':return ventures.discover(a.need_id,a.evidence);
    case 'create_venture':return ventures.create(a);
    case 'update_venture':{
      invariant(text(a.venture_id,120),'venture id required');
      if(a.operation==='attach_need')return ventures.attachNeed(a.venture_id,a.need_id);
      if(a.operation==='fit')return ventures.assessFit(a.venture_id,a);
      if(a.operation==='prototype')return ventures.prototype(a.venture_id,a);
      if(a.operation==='launch')return ventures.launch(a.venture_id,a);
      if(a.operation==='advertise')return ventures.advertise(a.venture_id,a.amount);
      invariant(a.operation==='design','unknown venture operation');const v=ventures.get(a.venture_id);invariant(v.status==='design'&&object(a.spec),'design can only change before prototype');db.prepare('UPDATE ventures SET spec_json=? WHERE id=?').run(JSON.stringify({...v.spec,...a.spec}),v.id);return ventures.get(v.id);
    }
    case 'propose_deal':return contracts.propose(a);
    case 'seal_deal':invariant(confirmed,'seal_deal requires the explicit confirmation endpoint');return contracts.seal(a.draft_id,'Deal');
    case 'start_pitch':return pitches.start(a.tiger_id,a.plan);
    case 'end_scene':db.prepare("UPDATE game_state SET mode='free',chatter_count=0,chatter_npc=NULL WHERE id=1").run();return;
  }
}
