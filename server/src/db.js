import { installPublicProfiles } from './public-profiles.js';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, renameSync, existsSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { installCheckpoints } from './checkpoints.js';
import { FIXED_NPCS } from './npcs.js';

const SCHEMA = `
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS game_state (
  id INTEGER PRIMARY KEY CHECK(id=1), player_name TEXT NOT NULL, day INTEGER NOT NULL CHECK(day>=1),
  slot INTEGER NOT NULL CHECK(slot BETWEEN 0 AND 3), location_id TEXT NOT NULL, mode TEXT NOT NULL,
  breach_until INTEGER NOT NULL DEFAULT 0, chatter_count INTEGER NOT NULL DEFAULT 0,
  chatter_npc TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS entities (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, immutable_json TEXT NOT NULL,
  mutable_json TEXT NOT NULL DEFAULT '{}', source TEXT NOT NULL, created_day INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS facts (
  id TEXT PRIMARY KEY, subject_id TEXT, fact TEXT NOT NULL, source TEXT NOT NULL, created_day INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS memories (
  id TEXT PRIMARY KEY, npc_id TEXT NOT NULL, day INTEGER NOT NULL, text TEXT NOT NULL,
  FOREIGN KEY(npc_id) REFERENCES entities(id)
);
CREATE TABLE IF NOT EXISTS relations (
  id TEXT PRIMARY KEY, from_id TEXT NOT NULL, to_id TEXT NOT NULL, type TEXT NOT NULL,
  strength INTEGER NOT NULL, trust INTEGER NOT NULL DEFAULT 0, affection INTEGER NOT NULL DEFAULT 0,
  respect INTEGER NOT NULL DEFAULT 0, obligation INTEGER NOT NULL DEFAULT 0, grudge INTEGER NOT NULL DEFAULT 0,
  UNIQUE(from_id,to_id,type)
);
CREATE TABLE IF NOT EXISTS needs (
  id TEXT PRIMARY KEY, holder_id TEXT NOT NULL, location_id TEXT NOT NULL, pain TEXT NOT NULL,
  alternative TEXT NOT NULL, people INTEGER NOT NULL, frequency REAL NOT NULL, max_price INTEGER NOT NULL,
  user_id TEXT, payer_id TEXT, discovered INTEGER NOT NULL DEFAULT 0, created_day INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ventures (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, spec_json TEXT NOT NULL, status TEXT NOT NULL,
  price INTEGER NOT NULL DEFAULT 0, monthly_price INTEGER NOT NULL DEFAULT 0, created_day INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS incidents (
  id TEXT PRIMARY KEY, venture_id TEXT NOT NULL, day INTEGER NOT NULL, kind TEXT NOT NULL, detail TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS market (
  item_id TEXT PRIMARY KEY, name TEXT NOT NULL, base_price INTEGER NOT NULL, current_price INTEGER NOT NULL,
  supply REAL NOT NULL DEFAULT 100, demand REAL NOT NULL DEFAULT 100, updated_day INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS inventory (
  item_id TEXT NOT NULL, name TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity>=0),
  unit_cost INTEGER NOT NULL DEFAULT 0, metadata_json TEXT NOT NULL DEFAULT '{}', PRIMARY KEY(item_id)
);
CREATE TABLE IF NOT EXISTS journal_transactions (
  id TEXT PRIMARY KEY, day INTEGER NOT NULL, kind TEXT NOT NULL, memo TEXT NOT NULL,
  turn_id INTEGER, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tx_id TEXT NOT NULL, entry_seq INTEGER NOT NULL,
  happened_day INTEGER NOT NULL, account TEXT NOT NULL, debit INTEGER NOT NULL DEFAULT 0 CHECK(debit>=0),
  credit INTEGER NOT NULL DEFAULT 0 CHECK(credit>=0), memo TEXT NOT NULL DEFAULT '',
  CHECK((debit>0 AND credit=0) OR (credit>0 AND debit=0)),
  UNIQUE(tx_id,entry_seq), FOREIGN KEY(tx_id) REFERENCES journal_transactions(id)
);
CREATE TABLE IF NOT EXISTS deal_drafts (
  id TEXT PRIMARY KEY, created_day INTEGER NOT NULL, status TEXT NOT NULL CHECK(status IN ('draft','sealed','cancelled')),
  drafter_id TEXT NOT NULL, counterparty_id TEXT NOT NULL, language TEXT NOT NULL, terms_json TEXT NOT NULL,
  created_turn INTEGER, sealed_deal_id TEXT
);
CREATE TABLE IF NOT EXISTS deals (
  id TEXT PRIMARY KEY, sealed_day INTEGER NOT NULL, drafter_id TEXT NOT NULL, counterparty_id TEXT NOT NULL,
  language TEXT NOT NULL, terms_json TEXT NOT NULL, due_day INTEGER, state TEXT NOT NULL DEFAULT 'sealed'
);
CREATE TABLE IF NOT EXISTS deal_events (
  id TEXT PRIMARY KEY, deal_id TEXT NOT NULL, day INTEGER NOT NULL, event_type TEXT NOT NULL,
  detail_json TEXT NOT NULL, FOREIGN KEY(deal_id) REFERENCES deals(id)
);
CREATE TABLE IF NOT EXISTS loans (
  id TEXT PRIMARY KEY, lender_id TEXT NOT NULL, principal INTEGER NOT NULL, rate_per_30_days REAL NOT NULL,
  due_day INTEGER NOT NULL, amount_due INTEGER NOT NULL, collateral_json TEXT NOT NULL,
  deal_id TEXT NOT NULL UNIQUE, settled_day INTEGER, status TEXT NOT NULL DEFAULT 'active'
);
CREATE TABLE IF NOT EXISTS staff (
  id TEXT PRIMARY KEY, npc_id TEXT NOT NULL, role TEXT NOT NULL, wage INTEGER NOT NULL,
  hired_day INTEGER NOT NULL, morale INTEGER NOT NULL DEFAULT 50, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS reputation (
  scope TEXT PRIMARY KEY, respect INTEGER NOT NULL DEFAULT 0, awareness REAL NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS pitch_sessions (
  id TEXT PRIMARY KEY, tiger_id TEXT NOT NULL, plan TEXT NOT NULL, started_day INTEGER NOT NULL,
  exchanges INTEGER NOT NULL DEFAULT 0, timeouts_used INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS turns (
  id INTEGER PRIMARY KEY AUTOINCREMENT, day INTEGER NOT NULL, slot INTEGER NOT NULL, route TEXT NOT NULL,
  input TEXT NOT NULL, response_json TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS summaries (
  id INTEGER PRIMARY KEY AUTOINCREMENT, day INTEGER NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS skill_map (
  domain TEXT PRIMARY KEY, level INTEGER NOT NULL DEFAULT 0 CHECK(level BETWEEN 0 AND 5),
  evidence TEXT NOT NULL DEFAULT '', last_practiced_day INTEGER
);
CREATE TABLE IF NOT EXISTS thinking_holes (
  key TEXT PRIMARY KEY, description TEXT NOT NULL, occurrences INTEGER NOT NULL DEFAULT 0,
  clear_streak INTEGER NOT NULL DEFAULT 0, closed INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS learning_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, day INTEGER NOT NULL, kind TEXT NOT NULL, content_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ledger_account ON ledger(account);
CREATE INDEX IF NOT EXISTS idx_turns_id ON turns(id);
CREATE TRIGGER IF NOT EXISTS entities_immutable BEFORE UPDATE ON entities
WHEN OLD.immutable_json != NEW.immutable_json OR OLD.kind != NEW.kind OR OLD.name != NEW.name OR OLD.source != NEW.source
BEGIN SELECT RAISE(ABORT, 'entity immutable fields cannot change'); END;
CREATE TRIGGER IF NOT EXISTS deals_immutable BEFORE UPDATE ON deals
BEGIN SELECT RAISE(ABORT, 'sealed deals are immutable'); END;
CREATE TRIGGER IF NOT EXISTS deals_no_delete BEFORE DELETE ON deals
BEGIN SELECT RAISE(ABORT, 'sealed deals cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS ledger_immutable BEFORE UPDATE ON ledger
BEGIN SELECT RAISE(ABORT, 'ledger is append-only'); END;
CREATE TRIGGER IF NOT EXISTS ledger_no_delete BEFORE DELETE ON ledger
BEGIN SELECT RAISE(ABORT, 'ledger is append-only'); END;
PRAGMA user_version = 1;
`;

const SKILLS = ['会計・財務','ミクロ経済','マクロ経済','資金調達','顧客開発・プロダクト','値付け・SaaS','営業・マーケ','交渉','契約・法務','戦略','組織・人','行動経済・心理','統計・意思決定','論理・批判的思考','ビジネス英語','倫理・統治'];
const MARKET = [
  ['black_bread','黒パン',2], ['tavern_meal','酒場の食事',8], ['cheap_lodging','安宿1泊',30],
  ['day_labor','日雇い日給',80], ['skilled_labor','熟練職人日給',200], ['port_shop_rent','港区小店舗月家賃',1500],
  ['small_cart','小型荷馬車',4000], ['magic_stone_small','小粒の魔石',50], ['magic_board','魔導盤',2000]
];
const INITIAL_TERMS = {
  title: 'ヴォルクへの返済', parties: ['player','volk'],
  obligations: { player: '90日目までに元利合計銅11500を一括返済する', volk: '完済まで担保権を行使しない' },
  consideration: '既存借入元本銅10000に対する返済', payment: '90日目に銅11500一括', duration: '90日目まで',
  default: '支払不能なら荷車と屋根裏居住権を差し押さえ、残額を労務で返す。破約印を付す',
  cancellation: null, exclusivity: null, liability_cap: null, disputes: '契約院の記録に従う', language: 'ja',
  repayment_amount: 11500, principal: 10000, collateral: ['old_cart','attic_residence_right']
};

export class GameStore {
  constructor(dbPath) {
    this.dbPath = dbPath;
    this.revision = randomUUID();
    mkdirSync(path.dirname(dbPath), { recursive: true });
    this.open();
  }
  open() {
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
    this.db.exec(SCHEMA);
    installCheckpoints(this);
    if (!this.db.prepare('SELECT id FROM game_state WHERE id=1').get()) this.seed('名無し');
    installPublicProfiles(this.db);
  }
  close() { if (this.db) { this.db.close(); this.db = null; } }
  reset(playerName) {
    this.close();
    const suffix = `.pre-new-game-${Date.now()}`;
    for (const ext of ['', '-wal', '-shm']) {
      const file = this.dbPath + ext;
      if (existsSync(file)) renameSync(file, file + suffix);
    }
    this.open();
    this.db.prepare('UPDATE game_state SET player_name=?,updated_at=? WHERE id=1').run(playerName, new Date().toISOString());
    this.revision=randomUUID();
  }
  seed(playerName) {
    const now = new Date().toISOString();
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db.prepare("INSERT INTO app_meta(key,value) VALUES('schema_version','1'),('canon_version','dealsoul-spec-2026-11-21')").run();
      this.db.prepare("INSERT INTO game_state(id,player_name,day,slot,location_id,mode,created_at,updated_at) VALUES(1,?,1,0,'port','free',?,?)").run(playerName, now, now);
      const insertEntity = this.db.prepare('INSERT INTO entities(id,kind,name,immutable_json,mutable_json,source,created_day) VALUES(?,?,?,?,?,?,1)');
      for (const p of FIXED_NPCS) insertEntity.run(p.id, 'npc', p.name, JSON.stringify(p), '{}', 'fixed');
      const places = [
        ['port','港区','倉庫・市場・酒場のある地区'], ['old_town','旧市街','職人街・ギルド・契約院'],
        ['hill','丘の上','豪商・貴族・金虎会議場'], ['downtown','下町','貧民街と安い労働力'],
        ['contract_court','契約院','Dealの登記機関'], ['harbor_lamp','波止場の灯','ティナが働く港区の宿'],
        ['attic','倉庫の屋根裏','主人公の初期居住地']
      ];
      for (const [id,name,description] of places) insertEntity.run(id,'place',name,JSON.stringify({id,name,description}), '{}','fixed');
      this.db.prepare("INSERT INTO inventory(item_id,name,quantity,unit_cost,metadata_json) VALUES('old_cart','古い荷車',1,4000,?),('torn_ledger','穴だらけの帳簿',1,0,'{}')").run(JSON.stringify({ collateral_to: 'deal_initial_volk' }));
      const insMarket = this.db.prepare('INSERT INTO market(item_id,name,base_price,current_price,updated_day) VALUES(?,?,?,?,1)');
      for (const row of MARKET) insMarket.run(...row, row[2]);
      const insSkill = this.db.prepare('INSERT INTO skill_map(domain) VALUES(?)');
      for (const skill of SKILLS) insSkill.run(skill);
      this.db.prepare("INSERT INTO reputation(scope) VALUES('porto_riva')").run();
      const dealId = 'deal_initial_volk';
      this.db.prepare("INSERT INTO deals(id,sealed_day,drafter_id,counterparty_id,language,terms_json,due_day) VALUES(?,-30,'volk','player','ja',?,90)").run(dealId, JSON.stringify(INITIAL_TERMS));
      this.db.prepare("INSERT INTO loans(id,lender_id,principal,rate_per_30_days,due_day,amount_due,collateral_json,deal_id) VALUES('loan_initial_volk','volk',10000,0.05,90,11500,?,?)").run(JSON.stringify(['old_cart','attic_residence_right']), dealId);
      this.postTransaction('opening', '初期貸借対照表', [
        ['cash',340,0], ['cart',4000,0], ['accumulated_loss',10000,0],
        ['loan_payable',0,10000], ['owner_capital',0,4340]
      ]);
      this.db.exec('COMMIT;');
    } catch (error) { this.db.exec('ROLLBACK;'); throw error; }
  }
  transaction(fn) {
    if (this.db.isTransaction) return fn();
    this.db.exec('BEGIN IMMEDIATE;');
    try { const result = fn(); this.db.exec('COMMIT;'); return result; }
    catch (error) { this.db.exec('ROLLBACK;'); throw error; }
  }
  postTransaction(kind, memo, entries, turnId = null) {
    const id = randomUUID();
    const day = this.db.prepare('SELECT day FROM game_state WHERE id=1').get().day;
    const debit = entries.reduce((sum,e) => sum + Number(e[1] || 0), 0);
    const credit = entries.reduce((sum,e) => sum + Number(e[2] || 0), 0);
    if (!Number.isSafeInteger(debit) || !Number.isSafeInteger(credit) || debit <= 0 || debit !== credit || entries.some(e=>!Number.isSafeInteger(e[1]||0)||!Number.isSafeInteger(e[2]||0)||(e[1]||0)<0||(e[2]||0)<0)) throw new Error('Ledger transaction must balance with positive integer amounts');
    this.db.prepare('INSERT INTO journal_transactions(id,day,kind,memo,turn_id,created_at) VALUES(?,?,?,?,?,?)').run(id,day,kind,memo,turnId,new Date().toISOString());
    const insert = this.db.prepare('INSERT INTO ledger(tx_id,entry_seq,happened_day,account,debit,credit,memo) VALUES(?,?,?,?,?,?,?)');
    entries.forEach((e,i) => insert.run(id,i,day,e[0],e[1] || 0,e[2] || 0,memo));
    return id;
  }
  cash() {
    return this.db.prepare("SELECT COALESCE(SUM(debit-credit),0) AS cash FROM ledger WHERE account='cash'").get().cash;
  }
  state() {
    const game = this.db.prepare('SELECT * FROM game_state WHERE id=1').get();
    const loans = this.db.prepare("SELECT * FROM loans WHERE status='active' ORDER BY due_day").all().map(x => ({...x, collateral: JSON.parse(x.collateral_json)}));
    const deals = this.db.prepare('SELECT * FROM deals ORDER BY sealed_day').all().map(x => ({...x, terms: JSON.parse(x.terms_json)}));
    const drafts = this.db.prepare("SELECT * FROM deal_drafts WHERE status='draft' ORDER BY created_day").all().map(x => ({...x, terms: JSON.parse(x.terms_json)}));
    const accounts = this.db.prepare('SELECT account,SUM(debit) AS debits,SUM(credit) AS credits,SUM(debit-credit) AS balance FROM ledger GROUP BY account ORDER BY account').all();
    return {
      ...game, cash: this.cash(), slot_name: ['朝','昼','夕','夜'][game.slot],
      inventory: this.db.prepare('SELECT * FROM inventory WHERE quantity>0 ORDER BY item_id').all().map(x => ({...x,metadata:JSON.parse(x.metadata_json)})),
      loans, deals, deal_drafts: drafts,
      entities: this.db.prepare('SELECT id,kind,name,immutable_json,mutable_json,source FROM entities ORDER BY kind,name').all().map(x => ({...x, immutable:JSON.parse(x.immutable_json),mutable:JSON.parse(x.mutable_json)})),
      relations: this.db.prepare('SELECT * FROM relations').all(),
      market: this.db.prepare('SELECT * FROM market ORDER BY item_id').all(),
      skills: this.db.prepare('SELECT * FROM skill_map ORDER BY domain').all(),
      thinking_holes: this.db.prepare('SELECT * FROM thinking_holes').all(),
      accounts,
      financials: {
        assets: accounts.filter(a=>['cash','cart','receivables'].includes(a.account)).reduce((s,a)=>s+a.balance,0),
        liabilities: -accounts.filter(a=>['loan_payable','payables'].includes(a.account)).reduce((s,a)=>s+a.balance,0),
        next_due: loans[0] ? { day: loans[0].due_day, amount: loans[0].amount_due, lender_id: loans[0].lender_id } : null
      }
    };
  }
}
