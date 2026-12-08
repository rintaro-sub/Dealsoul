import { GameStore, id, integer, invariant, text, object, rng, clamp } from './engine.js';

export class Economy {
  constructor(store) { this.store = store; this.db = store.db; }
  requireItem(itemId) { const item=this.db.prepare('SELECT * FROM market WHERE item_id=?').get(itemId); invariant(item,`unknown market item: ${itemId}`); return item; }
  trade({item_id,item_name,quantity,unit_price,counterparty_id,direction,price_reason='',day=null}) {
    invariant(['buy','sell'].includes(direction),'invalid trade direction');
    invariant(text(item_id,100) && text(item_name,200) && integer(quantity,1,100000) && integer(unit_price,1,1_000_000_000),'invalid trade');
    const total=quantity*unit_price; invariant(Number.isSafeInteger(total),'trade overflow');
    const quote=this.requireItem(item_id);
    invariant(unit_price>=Math.floor(quote.current_price*0.5)&&unit_price<=Math.ceil(quote.current_price*2)||text(price_reason,500),'off-market trade needs price_reason');
    invariant(this.db.prepare("SELECT 1 FROM entities WHERE id=? AND kind='npc'").get(counterparty_id),'unknown trade counterparty');
    const inventory=this.db.prepare('SELECT * FROM inventory WHERE item_id=?').get(item_id);
    if(direction==='buy') invariant(this.store.cash()>=total,'purchase exceeds available cash','insufficient_funds');
    else invariant(inventory?.quantity>=quantity,'sale exceeds inventory','insufficient_inventory');
    this.store.transaction(()=>{
      const old=inventory?.quantity||0;
      const newQty=old+(direction==='buy'?quantity:-quantity);
      const unitCost=direction==='buy'?Math.floor(((inventory?.unit_cost||0)*old+total)/newQty):inventory.unit_cost;
      if(newQty===0)this.db.prepare('DELETE FROM inventory WHERE item_id=?').run(item_id);
      else this.db.prepare(`INSERT INTO inventory(item_id,name,quantity,unit_cost,metadata_json) VALUES(?,?,?,?,'{}')
        ON CONFLICT(item_id) DO UPDATE SET quantity=excluded.quantity,unit_cost=excluded.unit_cost`).run(item_id,item_name,newQty,unitCost);
      if(direction==='buy')this.store.postTransaction('buy',`${item_name} x${quantity}`,[['inventory',total,0],['cash',0,total]]);
      else {
        const cogs=(inventory?.unit_cost||0)*quantity;
        this.store.postTransaction('sell',`${item_name} x${quantity}`,[['cash',total,0],['sales_revenue',0,total],['cost_of_goods',cogs,0],['inventory',0,cogs]]);
      }
      this.db.prepare('INSERT INTO action_log(day,kind,actor_id,detail_json,created_at) VALUES(?,?,?,?,?)').run(this.store.state().day,direction,'player',JSON.stringify({item_id,quantity,counterparty_id,unit_price}),new Date().toISOString());
      const impact=Math.min(50,total/Math.max(1,quote.base_price*100)*2);
      this.db.prepare(`UPDATE market SET demand=MAX(1,demand+?),supply=MAX(1,supply+?) WHERE item_id=?`).run(direction==='buy'?impact:0,direction==='sell'?impact:0,item_id);
    });
    return this.store.state();
  }
  priceFor(itemId, quantity=1) { const q=this.requireItem(itemId); invariant(integer(quantity,1,100000),'invalid quantity'); return {item_id:itemId,unit_price:q.current_price,total:q.current_price*quantity,base_price:q.base_price,current_price:q.current_price}; }
  updateMarket(day) {
    const random=rng(`${day}:market`);
    for(const item of this.db.prepare('SELECT * FROM market').all()) {
      const correction=clamp((item.demand-item.supply)/Math.max(1,item.supply)*0.5,-0.3,0.5);
      const price=Math.max(1,Math.round(item.base_price*(1+correction+(random()*0.04-0.02))));
      this.db.prepare('UPDATE market SET current_price=?,updated_day=?,demand=MAX(1,demand*0.98+100*0.02),supply=MAX(1,supply*0.98+100*0.02) WHERE item_id=?').run(price,day,item.item_id);
    }
  }
  accruedInterest(loanId){return this.db.prepare("SELECT COALESCE(SUM(l.credit-l.debit),0) amount FROM ledger l JOIN journal_transactions j ON j.id=l.tx_id WHERE l.account='loan_interest_payable' AND j.memo LIKE ?").get(`${loanId} interest%`).amount;}
  accrueLoanInterest(day){
    for(const loan of this.db.prepare("SELECT l.*,d.sealed_day FROM loans l JOIN deals d ON d.id=l.deal_id WHERE l.status='active'").all()){
      const start=loan.id==='loan_initial_volk'?0:loan.sealed_day;
      if(day>loan.due_day||day<start+1||((day-start)%30!==0&&day!==loan.due_day))continue;
      if(this.db.prepare("SELECT 1 FROM summaries WHERE day=? AND kind='interest' AND text=?").get(day,loan.id))continue;
      const remaining=Math.max(0,loan.amount_due-loan.principal-this.accruedInterest(loan.id));
      const amount=day===loan.due_day?remaining:Math.min(remaining,Math.floor(loan.principal*loan.rate_per_30_days));
      if(amount)this.store.postTransaction('interest_accrual',`${loan.id} interest`,[['interest_expense',amount,0],['loan_interest_payable',0,amount]]);
      this.db.prepare("INSERT INTO summaries(day,kind,text) VALUES(?,'interest',?)").run(day,loan.id);
    }
  }
  payWagesAndRent(day) {
    const staff=this.db.prepare('SELECT * FROM staff WHERE active=1').all();
    const total=staff.reduce((s,x)=>s+x.wage,0);
    if(total>0){
      const paid=Math.min(total,Math.max(0,this.store.cash()));
      if(paid>0)this.store.postTransaction('wages',`day ${day} wages`,[['wages',paid,0],['cash',0,paid]]);
      if(paid<total)this.store.postTransaction('wage_arrears',`day ${day} unpaid wages`,[['wages',total-paid,0],['payables',0,total-paid]]);
      if(paid<total)this.db.prepare('UPDATE staff SET morale=MAX(0,morale-15) WHERE active=1').run();
      else this.db.prepare('UPDATE staff SET morale=MIN(100,morale+1) WHERE active=1').run();
    }
    const rent=this.db.prepare("SELECT COALESCE(SUM(json_extract(spec_json,'$.rent_per_day')),0) amount FROM ventures WHERE status='operating'").get().amount;
    if(rent>0){
      const paid=Math.min(rent,Math.max(0,this.store.cash()));
      if(paid>0)this.store.postTransaction('rent',`day ${day} rent`,[['rent',paid,0],['cash',0,paid]]);
      if(paid<rent)this.store.postTransaction('rent_arrears',`day ${day} unpaid rent`,[['rent',rent-paid,0],['payables',0,rent-paid]]);
    }
  }
  settleLoan(loan,day) {
    if(this.store.cash()>=loan.amount_due){
      const interest=Math.max(0,loan.amount_due-loan.principal);
      const entries=[['loan_payable',Math.min(loan.principal,loan.amount_due),0],['cash',0,loan.amount_due]];
      const accrued=Math.min(interest,this.accruedInterest(loan.id));if(accrued)entries.splice(1,0,['loan_interest_payable',accrued,0]);if(interest>accrued)entries.splice(1,0,['interest_expense',interest-accrued,0]);
      this.store.postTransaction('deal_settlement',`${loan.id} repayment`,entries);
      this.db.prepare("UPDATE loans SET status='repaid',settled_day=? WHERE id=?").run(day,loan.id);
      this.db.prepare('INSERT INTO deal_events(id,deal_id,day,event_type,detail_json) VALUES(?,?,?,?,?)').run(id(),loan.deal_id,day,'fulfilled',JSON.stringify({amount:loan.amount_due}));
      this.milestone('debt_repaid',day,loan.id);
      return {fulfilled:true};
    }
    let seized=0;
    const collateral=JSON.parse(loan.collateral_json);
    for(const itemId of collateral){
      const item=this.db.prepare('SELECT * FROM inventory WHERE item_id=? AND quantity>0').get(itemId);
      if(item){seized+=item.quantity*item.unit_cost;this.db.prepare('UPDATE inventory SET quantity=0 WHERE item_id=?').run(itemId);this.store.postTransaction('seizure',`${loan.id} collateral ${itemId}`,[['loan_loss',item.quantity*item.unit_cost,0],[itemId==='old_cart'?'cart':'inventory',0,item.quantity*item.unit_cost]]);}
    }
    if(seized)this.store.postTransaction('collateral_credit','Collateral credited to principal',[['loan_payable',Math.min(seized,loan.principal),0],['loan_loss',0,Math.min(seized,loan.principal)]]);
    if(collateral.includes('attic_residence_right')){this.db.prepare("INSERT INTO facts(id,subject_id,fact,source,created_day) VALUES(?,'player','Attic residence right was seized; remaining debt must be repaid through labor.','contract',?)").run(id(),day);this.db.prepare("UPDATE game_state SET location_id=CASE WHEN location_id='attic' THEN 'downtown' ELSE location_id END WHERE id=1").run();}
    const remaining=Math.max(0,loan.amount_due-seized);
    this.db.prepare("UPDATE loans SET status='breached',settled_day=?,amount_due=? WHERE id=?").run(day,remaining,loan.id);
    this.db.prepare('UPDATE game_state SET breach_until=MAX(breach_until,?),updated_at=? WHERE id=1').run(day+Math.max(30,Math.ceil(remaining/100)),new Date().toISOString());
    this.db.prepare('INSERT INTO deal_events(id,deal_id,day,event_type,detail_json) VALUES(?,?,?,?,?)').run(id(),loan.deal_id,day,'breach',JSON.stringify({remaining,seized,labor_repayment:remaining}));
    return {fulfilled:false,remaining,seized};
  }
  enforceDueLoans(day) { return this.db.prepare("SELECT * FROM loans WHERE status='active' AND due_day<=?").all(day).map(l=>this.settleLoan(l,day)); }
  financials() {
    const accounts=this.db.prepare('SELECT account,SUM(debit-credit) balance FROM ledger GROUP BY account').all();
    const bal=name=>accounts.find(a=>a.account===name)?.balance||0;
    const assets={cash:bal('cash'),inventory:bal('inventory'),receivables:bal('receivables'),fixed_assets:bal('cart'),other_assets:bal('other_assets')};
    const liabilities={loans: -bal('loan_payable'),interest_payable:-bal('loan_interest_payable'),payables:-bal('payables')};
    const equity=Object.values(assets).reduce((a,b)=>a+b,0)-Object.values(liabilities).reduce((a,b)=>a+b,0);
    const revenue=accounts.filter(a=>['sales_revenue','service_revenue','investment_income'].includes(a.account)).reduce((s,a)=>s-a.balance,0);
    const expenses=accounts.filter(a=>['cost_of_goods','interest_expense','wages','rent','expense','other_expense','loan_loss'].includes(a.account)).reduce((s,a)=>s+a.balance,0);
    const cashflows=this.db.prepare("SELECT CAST(j.day/30 AS INTEGER) period,SUM(debit) inflow,SUM(credit) outflow FROM journal_transactions j JOIN ledger l ON l.tx_id=j.id AND l.account='cash' GROUP BY period").all();
    const totalAssets=Object.values(assets).reduce((a,b)=>a+b,0);
    return {assets,liabilities,equity,balance_sheet:{assets,liabilities,equity},cash_flow:{periods:cashflows},total_assets:totalAssets,total_liabilities:Object.values(liabilities).reduce((a,b)=>a+b,0),income_statement:{revenue,expenses,net_income:revenue-expenses},cashflows,accounts};
  }
  milestone(key,day,detail) { this.db.prepare('INSERT OR IGNORE INTO milestone_records(key,achieved_day,detail) VALUES(?,?,?)').run(key,day,detail); }
}
