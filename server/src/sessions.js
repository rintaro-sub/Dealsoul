import { DatabaseSync } from 'node:sqlite';
import { createHmac, createHash } from 'node:crypto';
import { mkdirSync, chmodSync } from 'node:fs';
import path from 'node:path';

// Keep authentication outside game saves, imports and new-game resets.
export function createSessions(filename, token, base) {
  const digest = id => createHmac('sha256', token).update(base + '\0' + id).digest('hex');
  const scope = createHash('sha256').update(base).digest('hex');
  function access(fn) {
    mkdirSync(path.dirname(filename), {recursive:true});
    const db = new DatabaseSync(filename);
    try {
      chmodSync(filename, 0o600);
      db.exec('PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, scope TEXT NOT NULL, expires INTEGER NOT NULL)');
      return fn(db);
    } finally { db.close(); }
  }
  return {
    valid(id, now) {
      if (!id || id.length > 128) return false;
      return access(db => !!db.prepare('SELECT 1 FROM sessions WHERE id=? AND expires>?').get(digest(id), now));
    },
    issue(previous, next, expires, now) {
      return access(db => {
        db.exec('BEGIN IMMEDIATE');
        try {
          db.prepare('DELETE FROM sessions WHERE expires<=?').run(now);
          db.prepare('DELETE FROM sessions WHERE id=?').run(digest(previous));
          if (db.prepare('SELECT count(*) AS n FROM sessions WHERE scope=?').get(scope).n >= 1024) {
            db.exec('ROLLBACK');
            return false;
          }
          db.prepare('INSERT INTO sessions(id,scope,expires) VALUES(?,?,?)').run(digest(next), scope, expires);
          db.exec('COMMIT');
          return true;
        } catch (error) { db.exec('ROLLBACK'); throw error; }
      });
    },
    revoke(id) { access(db => db.prepare('DELETE FROM sessions WHERE id=?').run(digest(id))); }
  };
}
