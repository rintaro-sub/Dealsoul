import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createSessions } from '../src/sessions.js';

test('sessions persist as digests, expire, rotate, revoke and reject changed credentials or mount', t => {
  const dir=mkdtempSync('/tmp/dealsoul-sessions-');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const filename=dir+'/sessions.sqlite', token='fixture-credential', id='fixture-cookie-id';
  const sessions=createSessions(filename,token,'/dealsoul/');
  assert.equal(sessions.issue('',id,200,100),true);
  assert.equal(createSessions(filename,token,'/dealsoul/').valid(id,199),true);
  assert.equal(sessions.valid(id,200),false);
  assert.equal(createSessions(filename,'changed-credential','/dealsoul/').valid(id,100),false);
  assert.equal(createSessions(filename,token,'/other/').valid(id,100),false);
  assert.equal(sessions.valid('forged',100),false);
  assert.equal(readFileSync(filename).includes(Buffer.from(id)),false);
  assert.equal(readFileSync(filename).includes(Buffer.from(token)),false);
  sessions.issue(id,'next-cookie',300,100);
  assert.equal(sessions.valid(id,100),false);
  sessions.revoke('next-cookie');
  assert.equal(createSessions(filename,token,'/dealsoul/').valid('next-cookie',100),false);
  sessions.issue('','expired',99,90);sessions.issue('','live',300,100);
  const db=new DatabaseSync(filename);
  try {assert.equal(db.prepare('SELECT count(*) AS n FROM sessions').get().n,1);} finally {db.close();}
});
