// Server-only logical snapshots. Never included in public state or model context.
import { DatabaseSync } from 'node:sqlite';
import { serialize, deserialize } from 'node:v8';
import { gzipSync, gunzipSync } from 'node:zlib';
import { renameSync, rmSync, existsSync, linkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const quote = name => '"' + name.replaceAll('"', '""') + '"';
export function installCheckpoints(store) {
  store.db.exec('CREATE TABLE IF NOT EXISTS turn_checkpoints (turn_id INTEGER PRIMARY KEY, snapshot BLOB NOT NULL)');
}
export function capture(store) {
  const schema=store.db.prepare("SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND name!='turn_checkpoints' ORDER BY type,name").all();
  const tables=schema.filter(s=>s.type==='table').map(s=>({name:s.name,rows:store.db.prepare(`SELECT * FROM ${quote(s.name)}`).all()}));
  const sequence=store.db.prepare('SELECT * FROM sqlite_sequence').all();
  return gzipSync(serialize({schema,tables,sequence}),{level:6});
}
export function restore(store, snapshot, checkpoints) {
  const data=deserialize(gunzipSync(snapshot,{maxOutputLength:256*1024*1024}));
  const temp=store.dbPath+'.rollback-'+randomUUID(), old=temp+'.previous';
  let db;
  try {
    db=new DatabaseSync(temp);
    db.exec('PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE');
    for(const s of data.schema.filter(s=>s.type==='table'))db.exec(s.sql);
    for(const t of data.tables)if(t.rows.length){
      const keys=Object.keys(t.rows[0]);
      const insert=db.prepare(`INSERT INTO ${quote(t.name)} (${keys.map(quote).join(',')}) VALUES (${keys.map(()=>'?').join(',')})`);
      for(const row of t.rows)insert.run(...keys.map(k=>row[k]));
    }
    db.exec('DELETE FROM sqlite_sequence');
    for(const s of data.sequence)db.prepare('INSERT INTO sqlite_sequence(name,seq) VALUES(?,?)').run(s.name,s.seq);
    for(const s of data.schema.filter(s=>s.type!=='table'))db.exec(s.sql);
    installCheckpoints({db});
    for(const c of checkpoints)db.prepare('INSERT INTO turn_checkpoints VALUES(?,?)').run(c.turn_id,c.snapshot);
    db.exec('COMMIT; PRAGMA foreign_keys=ON');
    if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok'||db.prepare('PRAGMA foreign_key_check').all().length)throw new Error('Checkpoint integrity check failed');
    db.close();db=null;
    // Closing checkpoints WAL before rename prevents stale sidecars attaching to restored data.
    store.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    store.close();
    // A hard-linked recovery file keeps the original inode; rename over the live path
    // is one atomic filesystem operation, so a process exit cannot leave a missing DB.
    try {linkSync(store.dbPath,old);renameSync(temp,store.dbPath);store.open();}
    catch(error){
      store.close();
      if(existsSync(old)){
        for(const ext of ['-wal','-shm'])rmSync(store.dbPath+ext,{force:true});
        renameSync(old,store.dbPath);
      }
      store.open();throw error;
    }
  } finally {
    db?.close();
    for(const file of [temp,temp+'-wal',temp+'-shm',old])rmSync(file,{force:true});
  }
}
