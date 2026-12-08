import { GameStore } from './db.js';
import { id, invariant, text, object, integer } from './engine.js';

export function installExpansion(store) {
  store.db.exec(`
  CREATE TABLE IF NOT EXISTS vocabulary (id TEXT PRIMARY KEY,term TEXT NOT NULL,context TEXT NOT NULL,note TEXT NOT NULL,day INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS competitors (id TEXT PRIMARY KEY, venture_id TEXT NOT NULL, owner_id TEXT NOT NULL, cash INTEGER NOT NULL DEFAULT 10000, revenue INTEGER NOT NULL DEFAULT 0, expenses INTEGER NOT NULL DEFAULT 0, created_day INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS breach_debts (id TEXT PRIMARY KEY,deal_id TEXT NOT NULL,amount INTEGER NOT NULL,paid INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS engine_meta (key TEXT PRIMARY KEY,value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS npc_personalities (
    npc_id TEXT PRIMARY KEY, pride INTEGER NOT NULL, greed INTEGER NOT NULL, loyalty INTEGER NOT NULL,
    envy INTEGER NOT NULL, risk INTEGER NOT NULL, warmth INTEGER NOT NULL,
    FOREIGN KEY(npc_id) REFERENCES entities(id)
  );
  CREATE TABLE IF NOT EXISTS player_relations (
    npc_id TEXT PRIMARY KEY, trust INTEGER NOT NULL DEFAULT 0, affection INTEGER NOT NULL DEFAULT 0,
    respect INTEGER NOT NULL DEFAULT 0, obligation INTEGER NOT NULL DEFAULT 0, grudge INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY(npc_id) REFERENCES entities(id)
  );
  CREATE TABLE IF NOT EXISTS opportunities (
    id TEXT PRIMARY KEY, day INTEGER NOT NULL, domain TEXT NOT NULL, title TEXT NOT NULL,
    detail_json TEXT NOT NULL, source_entity_id TEXT, expires_day INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'open', public_hint TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS world_events (
    id TEXT PRIMARY KEY, day INTEGER NOT NULL, kind TEXT NOT NULL, actor_id TEXT,
    location_id TEXT, detail_json TEXT NOT NULL, public_hint TEXT NOT NULL,
    discovered INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS rumors (
    id TEXT PRIMARY KEY, event_id TEXT NOT NULL, day INTEGER NOT NULL, from_id TEXT NOT NULL,
    to_id TEXT, text TEXT NOT NULL, hops INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY(event_id) REFERENCES world_events(id)
  );
  CREATE TABLE IF NOT EXISTS venture_metrics (
    venture_id TEXT PRIMARY KEY, awareness REAL NOT NULL DEFAULT 0.05, quality REAL NOT NULL DEFAULT 0.5,
    fit REAL NOT NULL DEFAULT 0, fit_reason TEXT NOT NULL DEFAULT '', capacity INTEGER NOT NULL DEFAULT 0,
    active_customers INTEGER NOT NULL DEFAULT 0, churned_customers INTEGER NOT NULL DEFAULT 0,
    acquired_customers INTEGER NOT NULL DEFAULT 0, marketing_spend INTEGER NOT NULL DEFAULT 0,
    support_minutes INTEGER NOT NULL DEFAULT 0, magic_cost INTEGER NOT NULL DEFAULT 0,
    revenue_to_date INTEGER NOT NULL DEFAULT 0, expenses_to_date INTEGER NOT NULL DEFAULT 0,
    last_sales_day INTEGER, FOREIGN KEY(venture_id) REFERENCES ventures(id)
  );
  CREATE TABLE IF NOT EXISTS venture_needs (
    venture_id TEXT NOT NULL, need_id TEXT NOT NULL, weight REAL NOT NULL DEFAULT 1,
    PRIMARY KEY(venture_id,need_id), FOREIGN KEY(venture_id) REFERENCES ventures(id), FOREIGN KEY(need_id) REFERENCES needs(id)
  );
  CREATE TABLE IF NOT EXISTS venture_staff (
    venture_id TEXT NOT NULL, staff_id TEXT NOT NULL, assigned INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY(venture_id,staff_id)
  );
  CREATE TABLE IF NOT EXISTS deal_obligations (
    id TEXT PRIMARY KEY, deal_id TEXT NOT NULL, obligor_id TEXT NOT NULL, obligee_id TEXT NOT NULL,
    kind TEXT NOT NULL, item_id TEXT, quantity INTEGER, amount INTEGER, due_day INTEGER,
    recurring_days INTEGER, next_due_day INTEGER, end_day INTEGER, description TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'open', completed_day INTEGER,
    FOREIGN KEY(deal_id) REFERENCES deals(id)
  );
  CREATE TABLE IF NOT EXISTS obligation_conditions (obligation_id TEXT PRIMARY KEY,condition_json TEXT NOT NULL,FOREIGN KEY(obligation_id) REFERENCES deal_obligations(id));
  CREATE TRIGGER IF NOT EXISTS conditions_immutable BEFORE UPDATE ON obligation_conditions BEGIN SELECT RAISE(ABORT,'Deal conditions are immutable'); END;
  CREATE TRIGGER IF NOT EXISTS conditions_no_delete BEFORE DELETE ON obligation_conditions BEGIN SELECT RAISE(ABORT,'Deal conditions cannot be deleted'); END;
  CREATE TABLE IF NOT EXISTS contract_links (
    new_deal_id TEXT PRIMARY KEY, old_deal_id TEXT NOT NULL, amendment_text TEXT NOT NULL,
    FOREIGN KEY(new_deal_id) REFERENCES deals(id), FOREIGN KEY(old_deal_id) REFERENCES deals(id)
  );
  CREATE TABLE IF NOT EXISTS milestone_records (
    key TEXT PRIMARY KEY, achieved_day INTEGER NOT NULL, detail TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY, value_json TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS pitch_scores (
    id TEXT PRIMARY KEY, pitch_id TEXT NOT NULL, criterion TEXT NOT NULL, score INTEGER NOT NULL,
    quote TEXT NOT NULL, reason TEXT NOT NULL, FOREIGN KEY(pitch_id) REFERENCES pitch_sessions(id)
  );
  CREATE TABLE IF NOT EXISTS review_queue (
    id TEXT PRIMARY KEY, day INTEGER NOT NULL, due_day INTEGER NOT NULL, domain TEXT NOT NULL,
    prompt TEXT NOT NULL, answer TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open'
  );
  CREATE TABLE IF NOT EXISTS action_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, day INTEGER NOT NULL, kind TEXT NOT NULL,
    actor_id TEXT NOT NULL, detail_json TEXT NOT NULL, created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_needs_discovered ON needs(discovered);
  CREATE INDEX IF NOT EXISTS idx_events_day ON world_events(day);
  CREATE INDEX IF NOT EXISTS idx_obligations_due ON deal_obligations(state,due_day,next_due_day);
  CREATE TRIGGER IF NOT EXISTS obligations_immutable BEFORE UPDATE OF deal_id,obligor_id,obligee_id,kind,item_id,quantity,amount,due_day,recurring_days,description ON deal_obligations
  BEGIN SELECT RAISE(ABORT,'Deal obligation terms are immutable'); END;
  CREATE TRIGGER IF NOT EXISTS obligation_end_immutable BEFORE UPDATE OF end_day ON deal_obligations BEGIN SELECT RAISE(ABORT,'Deal obligation terms are immutable'); END;
  CREATE TRIGGER IF NOT EXISTS obligations_no_delete BEFORE DELETE ON deal_obligations BEGIN SELECT RAISE(ABORT,'Deal obligations cannot be deleted'); END;
  CREATE TRIGGER IF NOT EXISTS events_no_delete BEFORE DELETE ON world_events
  BEGIN SELECT RAISE(ABORT,'World history cannot be deleted'); END;
  `);
  const current = store.db.prepare('SELECT value FROM engine_meta WHERE key=?').get('expansion_seeded');
  if (!current) {
    store.transaction(() => {
      for (const npc of store.state().entities.filter(e => e.kind === 'npc')) {
        const p = npc.immutable.personality;
        store.db.prepare('INSERT OR IGNORE INTO npc_personalities(npc_id,pride,greed,loyalty,envy,risk,warmth) VALUES(?,?,?,?,?,?,?)').run(npc.id,p.pride,p.greed,p.loyalty,p.envy,p.risk,p.warmth);
        store.db.prepare('INSERT OR IGNORE INTO player_relations(npc_id) VALUES(?)').run(npc.id);
      }
      for (const [key,value] of Object.entries({action_suggestions:false,auto_review:true,english_correction:true,english_difficulty:'adaptive',reflection_enabled:true})) {
        store.db.prepare('INSERT INTO settings(key,value_json) VALUES(?,?)').run(key,JSON.stringify(value));
      }
      store.db.prepare("INSERT INTO engine_meta(key,value) VALUES('expansion_seeded','1'),('economy_version','1')").run();
    });
  }
}

export function ensureEntity(store, entity, source = 'player') {
  const { entityId, kind, name, immutable = {}, mutable = {}, day } = entity;
  invariant(['npc','place','organization','product'].includes(kind),'unsupported entity kind');
  invariant(text(entityId,120) && text(name,200) && object(immutable) && object(mutable),'invalid entity');
  if (kind === 'npc') {
    const p = immutable.personality;
    invariant(object(p) && ['pride','greed','loyalty','envy','risk','warmth'].every(k => integer(p[k],0,10)),'NPC needs six immutable personality values');
    invariant(['ja','en'].includes(immutable.language),'NPC language must be ja/en');
    invariant(text(immutable.voice,1000) && text(immutable.goal,1000) && text(immutable.knowledge_scope,1000),'NPC voice, goal and knowledge scope required');
  }
  const normalized = v => v.normalize('NFKC').toLowerCase().replace(/[\s・._-]/g,'');
  const similar = store.db.prepare('SELECT id,name FROM entities').all().find(e=>e.id===entityId||normalized(e.name)===normalized(name));
  invariant(!similar,'duplicate or similar entity name/id');
  store.db.prepare('INSERT INTO entities(id,kind,name,immutable_json,mutable_json,source,created_day) VALUES(?,?,?,?,?,?,?)').run(entityId,kind,name,JSON.stringify(immutable),JSON.stringify(mutable),source,day ?? store.state().day);
  if (kind === 'npc') {
    const p = immutable.personality;
    store.db.prepare('INSERT INTO npc_personalities VALUES(?,?,?,?,?,?,?)').run(entityId,p.pride,p.greed,p.loyalty,p.envy,p.risk,p.warmth);
    store.db.prepare('INSERT INTO player_relations(npc_id) VALUES(?)').run(entityId);
  }
  return entityId;
}
