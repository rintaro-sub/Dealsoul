import { backup, DatabaseSync } from 'node:sqlite';
import { readFileSync, writeFileSync, rmSync, renameSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

export async function saveSnapshot(store) {
  const temp = `${store.dbPath}.save-${randomUUID()}.tmp`;
  try {
    await backup(store.db,temp);
    return readFileSync(temp);
  } finally { rmSync(temp,{force:true}); }
}

function validateSnapshot(file) {
  let db;
  try {
    db = new DatabaseSync(file,{readOnly:true});
    const integrity = db.prepare('PRAGMA integrity_check').get();
    if (Object.values(integrity)[0] !== 'ok') throw new Error('SQLite integrity check failed');
    const required = ['game_state','entities','ledger','journal_transactions','deals','deal_drafts','loans','turns'];
    for (const table of required) if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)) throw new Error(`missing table ${table}`);
    const state = db.prepare('SELECT * FROM game_state WHERE id=1').get();
    if (!state || !Number.isSafeInteger(state.day) || state.day < 1 || !Number.isInteger(state.slot) || state.slot < 0 || state.slot > 3 || typeof state.player_name !== 'string') throw new Error('invalid game_state');
    const unbalanced = db.prepare('SELECT tx_id,SUM(debit) d,SUM(credit) c FROM ledger GROUP BY tx_id HAVING d<>c OR d<=0').all();
    if (unbalanced.length) throw new Error('unbalanced ledger in save');
    const negative = db.prepare('SELECT item_id FROM inventory WHERE quantity<0').all();
    if (negative.length) throw new Error('negative inventory in save');
  } finally { if (db) db.close(); }
}

export async function loadSnapshot(store,buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 100 || buffer.subarray(0,16).toString() !== 'SQLite format 3\0') throw new Error('body must be a SQLite save file');
  const temp = `${store.dbPath}.load-${randomUUID()}.tmp`;
  writeFileSync(temp,buffer,{flag:'wx'});
  validateSnapshot(temp);
  store.close();
  const suffix = `.pre-load-${Date.now()}`;
  const moved = [];
  try {
    for (const ext of ['', '-wal', '-shm']) {
      const file = store.dbPath + ext;
      if (existsSync(file)) { renameSync(file,file+suffix); moved.push([file+suffix,file]); }
    }
    renameSync(temp,store.dbPath);
    store.open();
    store.revision=randomUUID();
  } catch (error) {
    try { if (store.db) store.close(); } catch {}
    for (const [from,to] of moved.reverse()) if (existsSync(from)) renameSync(from,to);
    store.open();
    throw error;
  }
}
