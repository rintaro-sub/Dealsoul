import { id, integer, invariant, object, text } from './engine.js';

export const OBLIGATION_KINDS=new Set(['pay','deliver','service','forbearance']);
export function normalizeTerms(terms,state,counterpartyId){
  invariant(object(terms),'terms must be object'); invariant(JSON.stringify(terms).length<30000,'terms too large');
  invariant(text(terms.title,200),'deal title required'); invariant(object(terms.obligations)&&Object.values(terms.obligations).every(x=>text(x,2000)),'obligations required');
  invariant(terms.due_day==null||integer(terms.due_day,state.day,100000),'invalid due_day');
  invariant(terms.liability_cap==null||typeof terms.liability_cap==='string'||integer(terms.liability_cap,0,1_000_000_000),'invalid liability cap');
  if(terms.default&&typeof terms.default==='object')invariant(terms.default.penalty_amount==null||integer(terms.default.penalty_amount,0,1_000_000_000),'invalid penalty');
  if(terms.loan)invariant(integer(terms.loan.principal,1,1_000_000_000)&&integer(terms.loan.amount_due,terms.loan.principal,1_000_000_000)&&typeof terms.loan.rate==='number'&&terms.loan.rate>=0&&terms.loan.rate<=1&&integer(terms.due_day,state.day+1,100000)&&Array.isArray(terms.loan.collateral),'invalid loan');
  if(terms.obligation_schedule!=null){invariant(Array.isArray(terms.obligation_schedule)&&terms.obligation_schedule.length<=100,'invalid obligation_schedule');for(const x of terms.obligation_schedule)validateObligation(x,state,counterpartyId);}
  return {...terms,parties:['player',counterpartyId],language:terms.language||'ja',due_day:terms.due_day??null,
    consideration:terms.consideration??null,payment:terms.payment??null,duration:terms.duration??null,default:terms.default??null,
    cancellation:terms.cancellation??null,exclusivity:terms.exclusivity??null,liability_cap:terms.liability_cap??null,disputes:terms.disputes??null};
}
export function validateObligation(x,state,counterpartyId){
  invariant(object(x)&&OBLIGATION_KINDS.has(x.kind),'invalid obligation kind');
  invariant(['player',counterpartyId].includes(x.obligor_id)&&['player',counterpartyId].includes(x.obligee_id)&&x.obligor_id!==x.obligee_id,'invalid obligation parties');
  invariant(x.due_day==null||integer(x.due_day,1,100000),'invalid obligation due day');
  invariant(x.recurring_days==null||integer(x.recurring_days,1,3650),'invalid recurring period');
  invariant(x.end_day==null||integer(x.end_day,1,100000),'invalid recurring end day');
  if(x.kind==='pay')invariant(integer(x.amount,1,1_000_000_000),'pay obligation requires positive integer amount');
  if(x.kind==='deliver'){invariant(text(x.item_id,100)&&integer(x.quantity,1,100000),'delivery needs item and quantity');}
  invariant(text(x.description,2000),'obligation description required');
  if(x.condition)invariant(object(x.condition)&&['venture_operating','inventory_at_least','no_sales'].includes(x.condition.kind),'unsupported performance condition');
}
export class Contracts{
  constructor(store,economy){this.store=store;this.db=store.db;this.economy=economy;}
  getDraft(draftId){const d=this.db.prepare('SELECT * FROM deal_drafts WHERE id=?').get(draftId);invariant(d,'draft not found','not_found',404);return {...d,terms:JSON.parse(d.terms_json)};}
  propose({counterparty_id,drafter_id='player',language='ja',terms,amends_deal_id=null}){
    const state=this.store.state(); invariant(this.db.prepare("SELECT 1 FROM entities WHERE id=? AND kind='npc'").get(counterparty_id)&&counterparty_id!=='mina','invalid counterparty');
    invariant(['player',counterparty_id].includes(drafter_id)&&['ja','en'].includes(language),'invalid drafter/language');
    if(amends_deal_id){const old=this.getDeal(amends_deal_id);invariant(old.counterparty_id===counterparty_id&&terms.all_parties_consent===true,'amendment requires all same parties consent');terms={...terms,amends_deal_id};}
    const normalized=normalizeTerms(terms,state,counterparty_id);for(const x of normalized.obligation_schedule||[]){const c=x.condition;if(c?.kind==='venture_operating')invariant(this.db.prepare('SELECT 1 FROM ventures WHERE id=?').get(c.venture_id),'condition references unknown venture');if(c?.kind==='inventory_at_least')invariant(text(c.item_id,100)&&integer(c.minimum??1,1,1000000),'invalid inventory condition');if(c?.kind==='no_sales')invariant(text(c.item_id,100),'invalid sales condition');}const draftId=id();
    this.store.transaction(()=>{this.db.prepare("INSERT INTO deal_drafts(id,created_day,status,drafter_id,counterparty_id,language,terms_json) VALUES(?,?,'draft',?,?,?,?)").run(draftId,state.day,drafter_id,counterparty_id,language,JSON.stringify(normalized));});
    return {...this.getDraft(draftId),amends_deal_id};
  }
  seal(draftId,confirmation,{amends_deal_id=null}={}){
    invariant(confirmation==='Deal','explicit confirmation string Deal is required');
    let dealId;
    this.store.transaction(()=>{
      const state=this.store.state(),draft=this.getDraft(draftId);
      invariant(draft.status==='draft','draft already sealed/cancelled'); invariant(state.breach_until<=state.day,'new Deals refused while breach seal is active');
      if(amends_deal_id){const old=this.getDeal(amends_deal_id);invariant(old.counterparty_id===draft.counterparty_id&&draft.terms.amends_deal_id===amends_deal_id&&draft.terms.all_parties_consent===true,'amendment requires recorded consent of all same parties');}
      dealId=id();this.db.prepare('INSERT INTO deals(id,sealed_day,drafter_id,counterparty_id,language,terms_json,due_day) VALUES(?,?,?,?,?,?,?)').run(dealId,state.day,draft.drafter_id,draft.counterparty_id,draft.language,draft.terms_json,draft.terms.due_day);
      this.db.prepare("UPDATE deal_drafts SET status='sealed',sealed_deal_id=? WHERE id=?").run(dealId,draftId);
      for(const x of draft.terms.obligation_schedule||[]){validateObligation(x,state,draft.counterparty_id);const obligationId=id();this.db.prepare(`INSERT INTO deal_obligations(id,deal_id,obligor_id,obligee_id,kind,item_id,quantity,amount,due_day,recurring_days,next_due_day,end_day,description) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(obligationId,dealId,x.obligor_id,x.obligee_id,x.kind,x.item_id??null,x.quantity??null,x.amount??null,x.due_day??null,x.recurring_days??null,x.due_day??(x.recurring_days?state.day+x.recurring_days:null),x.end_day??null,x.description);if(x.condition)this.db.prepare('INSERT INTO obligation_conditions VALUES(?,?)').run(obligationId,JSON.stringify(x.condition));}
      this.db.prepare('INSERT INTO deal_events(id,deal_id,day,event_type,detail_json) VALUES(?,?,?,?,?)').run(id(),dealId,state.day,'sealed',JSON.stringify({draft_id:draftId,amends_deal_id}));
      if(amends_deal_id)this.db.prepare('INSERT INTO contract_links(new_deal_id,old_deal_id,amendment_text) VALUES(?,?,?)').run(dealId,amends_deal_id,draft.terms.consideration||'New Deal supersedes specified obligations');
      if(draft.terms.loan){const l=draft.terms.loan;this.store.postTransaction('loan_advance','Sealed loan advance',[['cash',l.principal,0],['loan_payable',0,l.principal]]);this.db.prepare("INSERT INTO loans(id,lender_id,principal,rate_per_30_days,due_day,amount_due,collateral_json,deal_id) VALUES(?,?,?,?,?,?,?,?)").run(id(),draft.counterparty_id,l.principal,l.rate,draft.terms.due_day,l.amount_due,JSON.stringify(l.collateral),dealId);}
      this.economy.milestone('first_deal',state.day,dealId);
      if(draft.language==='en')this.economy.milestone('first_english_deal',state.day,dealId);
      this.executeDue(state.day);
    });
    return this.getDeal(dealId);
  }
  getDeal(dealId){const d=this.db.prepare('SELECT * FROM deals WHERE id=?').get(dealId);invariant(d,'Deal not found','not_found',404);return {...d,terms:JSON.parse(d.terms_json),execution_status:JSON.parse(d.terms_json).obligation_schedule?.length?'structured':'unstructured',obligations:this.db.prepare('SELECT * FROM deal_obligations WHERE deal_id=?').all(dealId),events:this.db.prepare('SELECT * FROM deal_events WHERE deal_id=? ORDER BY day').all(dealId)};}
  executeDue(day){
    const results=[];
    const due=this.db.prepare("SELECT * FROM deal_obligations WHERE state='open' AND ((due_day IS NOT NULL AND due_day<=?) OR (next_due_day IS NOT NULL AND next_due_day<=?))").all(day,day);
    for(const o of due){
      if(o.end_day!=null&&(o.next_due_day??o.due_day)>o.end_day){this.db.prepare("UPDATE deal_obligations SET state='fulfilled' WHERE id=?").run(o.id);continue;}
      if(this.db.prepare('SELECT 1 FROM contract_links WHERE old_deal_id=?').get(o.deal_id))continue;
      let fulfilled=false,detail={};
      if(o.obligor_id==='player'&&o.kind==='pay'){
        if(this.store.cash()>=o.amount){this.store.postTransaction('deal_payment',o.description,[['expense',o.amount,0],['cash',0,o.amount]]);fulfilled=true;}
      }else if(o.obligee_id==='player'&&o.kind==='pay'){
        this.store.postTransaction('deal_receipt',o.description,[['cash',o.amount,0],[this.getDeal(o.deal_id).terms.investment?'owner_capital':'service_revenue',0,o.amount]]);fulfilled=true;
      }else if(o.kind==='deliver'&&o.obligor_id==='player'){
        const inv=this.db.prepare('SELECT * FROM inventory WHERE item_id=?').get(o.item_id);
        if(inv?.quantity>=o.quantity){const value=inv.unit_cost*o.quantity;this.db.prepare('UPDATE inventory SET quantity=quantity-? WHERE item_id=?').run(o.quantity,o.item_id);if(value)this.store.postTransaction('deal_delivery',o.description,[['cost_of_goods',value,0],[o.item_id==='old_cart'?'cart':'inventory',0,value]]);fulfilled=true;}
      }else if(o.kind==='deliver'&&o.obligee_id==='player'){
        const existing=this.db.prepare('SELECT * FROM inventory WHERE item_id=?').get(o.item_id);this.db.prepare(`INSERT INTO inventory(item_id,name,quantity,unit_cost,metadata_json) VALUES(?,?,?,0,'{}') ON CONFLICT(item_id) DO UPDATE SET quantity=quantity+excluded.quantity`).run(o.item_id,existing?.name||o.item_id,o.quantity);fulfilled=true;
      }else if(o.kind==='service'||o.kind==='forbearance'){const row=this.db.prepare('SELECT condition_json FROM obligation_conditions WHERE obligation_id=?').get(o.id);const c=row?JSON.parse(row.condition_json):null;
        if(!c){detail={obligation_id:o.id,pending_evidence:true};this.db.prepare('INSERT INTO deal_events(id,deal_id,day,event_type,detail_json) VALUES(?,?,?,?,?)').run(id(),o.deal_id,day,'unresolved',JSON.stringify(detail));results.push(detail);continue;}
        if(c.kind==='venture_operating')fulfilled=Boolean(this.db.prepare("SELECT 1 FROM ventures WHERE id=? AND status='operating'").get(c.venture_id));
        if(c.kind==='inventory_at_least')fulfilled=(this.db.prepare('SELECT quantity FROM inventory WHERE item_id=?').get(c.item_id)?.quantity||0)>=(c.minimum??1);
        if(c.kind==='no_sales')fulfilled=!this.db.prepare("SELECT 1 FROM action_log WHERE kind='sell' AND day>=? AND day<=? AND json_extract(detail_json,'$.item_id')=?").get(this.getDeal(o.deal_id).sealed_day,day,c.item_id);
      }
      if(fulfilled){this.db.prepare('UPDATE deal_obligations SET state=?,completed_day=?,next_due_day=? WHERE id=?').run(o.recurring_days?'open':'fulfilled',day,o.recurring_days?(o.next_due_day??o.due_day)+o.recurring_days:null,o.id);detail={obligation_id:o.id};}
      else{
        this.db.prepare("UPDATE deal_obligations SET state='breached' WHERE id=?").run(o.id);
        const terms=this.getDeal(o.deal_id).terms, penalty=Math.min(typeof terms.default==='object'?(terms.default?.penalty_amount||0):0,Number.isSafeInteger(terms.liability_cap)?terms.liability_cap:Number.MAX_SAFE_INTEGER);
        let unpaid=0,seized=0;
        if(o.obligor_id==='player'){
          const paid=Math.min(Math.max(0,this.store.cash()),penalty);if(paid)this.store.postTransaction('deal_penalty',o.description,[['other_expense',paid,0],['cash',0,paid]]);
          unpaid=penalty-paid+(o.kind==='pay'?o.amount:0);
          for(const itemId of (terms.collateral||this.store.state().inventory.map(i=>i.item_id))){if(!unpaid)break;const inv=this.db.prepare('SELECT * FROM inventory WHERE item_id=? AND quantity>0').get(itemId);if(inv){const value=inv.quantity*inv.unit_cost;this.db.prepare('UPDATE inventory SET quantity=0 WHERE item_id=?').run(itemId);if(value){const covered=Math.min(unpaid,value),surplus=value-covered;const entries=[[itemId==='old_cart'?'cart':'inventory',0,value]];if(covered)entries.push(['other_expense',covered,0]);if(surplus)entries.push(['cash',surplus,0]);this.store.postTransaction('seizure',o.description,entries);}seized+=value;unpaid=Math.max(0,unpaid-value);}}
          if(unpaid){this.db.prepare('INSERT INTO breach_debts(id,deal_id,amount) VALUES(?,?,?)').run(id(),o.deal_id,unpaid);this.store.postTransaction('default_arrears',o.description,[['other_expense',unpaid,0],['payables',0,unpaid]]);}
          this.db.prepare('UPDATE game_state SET breach_until=MAX(breach_until,?) WHERE id=1').run(day+Math.max(30,Math.ceil((o.amount||penalty||1)/100)));
        }
        detail={obligation_id:o.id,breach:true,penalty,unpaid,seized,breaching_party:o.obligor_id};
      }
      this.db.prepare('INSERT INTO deal_events(id,deal_id,day,event_type,detail_json) VALUES(?,?,?,?,?)').run(id(),o.deal_id,day,fulfilled?'fulfilled':'breach',JSON.stringify(detail));results.push(detail);
    }
    return results;
  }
  clearBreach({atonement=0}={}){
    invariant(integer(atonement,0,1_000_000_000),'invalid atonement');
    const state=this.store.state();invariant(state.breach_until>state.day,'no active breach seal');
    const outstanding=this.db.prepare("SELECT COALESCE(SUM(amount_due),0) amount FROM loans WHERE status='breached'").get().amount;
    const contractDebt=this.db.prepare('SELECT COALESCE(SUM(amount),0) n FROM breach_debts WHERE paid=0').get().n;
    const total=outstanding+atonement+contractDebt;invariant(this.store.cash()>=total,'insufficient funds for repayment and atonement');
    this.store.transaction(()=>{
      if(outstanding>0){const breached=this.db.prepare("SELECT * FROM loans WHERE status='breached'").all();const principal=breached.reduce((sum,l)=>{const ev=this.db.prepare("SELECT detail_json FROM deal_events WHERE deal_id=? AND event_type='breach' ORDER BY rowid DESC LIMIT 1").get(l.deal_id);return sum+Math.max(0,l.principal-(ev?JSON.parse(ev.detail_json).seized||0:0));},0);const entries=[['cash',0,outstanding]];if(principal)entries.push(['loan_payable',Math.min(principal,outstanding),0]);const accrued=Math.min(Math.max(0,outstanding-principal),breached.reduce((sum,l)=>sum+this.economy.accruedInterest(l.id),0));if(accrued)entries.push(['loan_interest_payable',accrued,0]);if(outstanding>principal+accrued)entries.push(['interest_expense',outstanding-principal-accrued,0]);this.store.postTransaction('breach_repayment','outstanding breached debt repayment',entries);}
      if(contractDebt){this.store.postTransaction('breach_repayment','Contract arrears',[['payables',contractDebt,0],['cash',0,contractDebt]]);this.db.prepare('UPDATE breach_debts SET paid=1 WHERE paid=0').run();}
      if(atonement>0)this.store.postTransaction('atonement','breach seal atonement',[['other_expense',atonement,0],['cash',0,atonement]]);
      this.db.prepare("UPDATE loans SET status='repaid',amount_due=0 WHERE status='breached'").run();this.db.prepare('UPDATE game_state SET breach_until=0,updated_at=? WHERE id=1').run(new Date().toISOString());
    });return this.store.state();
  }
}
