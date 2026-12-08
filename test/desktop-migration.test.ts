import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { createCipheriv } from 'node:crypto';
import { inspectDesktop, snapshotDesktop, migrateDesktop, type MigrationTarget } from '../src/server/desktopMigration.ts';
const require=createRequire(import.meta.url);

test('full desktop migration preserves encrypted keys and scans, refuses occupied targets and rolls back failures',async()=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'suji-migration-test-'));
  const key='a'.repeat(64), source=path.join(directory,'source.sqlite'), keyFile=path.join(directory,'encryption.key');
  try{
    const SQLite=require('better-sqlite3');const db=new SQLite(source);
    db.pragma('journal_mode=WAL');
    db.exec('CREATE TABLE app_state(id INTEGER PRIMARY KEY,state TEXT,updated_at TEXT); CREATE TABLE ai_gateway_vault(id INTEGER PRIMARY KEY,version INTEGER,data TEXT); CREATE TABLE grading_records(id TEXT PRIMARY KEY,exam_id TEXT,data TEXT,summary TEXT,version INTEGER,updated_at TEXT);');
    const cipher=createCipheriv('aes-256-gcm',Buffer.from(key,'hex'),Buffer.alloc(12,1));
    const encryptedApiKey={iv:Buffer.alloc(12,1).toString('hex'),ciphertext:Buffer.concat([cipher.update('fake-key'),cipher.final()]).toString('hex'),authTag:cipher.getAuthTag().toString('hex')};
    db.prepare('INSERT INTO app_state VALUES(1,?,?)').run(JSON.stringify({exams:[{id:'exam'}]}),'2026-12-07T00:00:00Z');
    db.prepare('INSERT INTO ai_gateway_vault VALUES(1,1,?)').run(JSON.stringify({version:1,activeId:'profile',profiles:[{id:'profile',encryptedApiKey}]}));
    const record={id:'record',examId:'exam',pages:[{dataUrl:'data:image/png;base64,c2Nhbg=='}]};
    db.prepare('INSERT INTO grading_records VALUES(?,?,?,?,?,?)').run('record','exam',JSON.stringify(record),JSON.stringify({id:'record'}),1,'2026-12-07T00:00:00Z');db.close();
    await fs.writeFile(keyFile,key);
    const snapshot=path.join(directory,'snapshot');const manifest=await snapshotDesktop(source,keyFile,snapshot);
    const portable=new SQLite(path.join(snapshot,'suji.sqlite'),{readonly:true});assert.equal(portable.pragma('journal_mode',{simple:true}),'delete');portable.close();
    assert.deepEqual([manifest.exams,manifest.records,manifest.pages,manifest.profiles],[1,1,1,1]);
    assert.throws(()=>inspectDesktop(source,'b'.repeat(64)),/tidak cocok/);
    const operations:string[]=[];let occupied=false, fail=false;
    const target:MigrationTarget={async query(sql,values=[]){operations.push(sql);
      if(sql.startsWith('SELECT COUNT'))return {rows:[{count:occupied?1:0}]};
      if(sql.startsWith('INSERT INTO app_state'))return {rows:[{state:JSON.parse(values[1])}]};
      if(sql.startsWith('INSERT INTO ai_gateway_vault'))return {rows:[{data:JSON.parse(values[2])}]};
      if(sql.startsWith('INSERT INTO grading_records')){if(fail)throw new Error('Simulated insert failure');return {rows:[{data:JSON.parse(values[2]),summary:JSON.parse(values[3])}]};}
      return {rows:[]};
    }};
    assert.deepEqual(await migrateDesktop(path.join(snapshot,'suji.sqlite'),key,target),manifest);
    assert.equal(operations.at(-1),'COMMIT');assert.deepEqual(inspectDesktop(source,key),manifest);
    occupied=true;operations.length=0;await assert.rejects(migrateDesktop(source,key,target),/sudah berisi/);assert.equal(operations.at(-1),'ROLLBACK');assert.ok(!operations.some(sql=>sql.startsWith('INSERT')));
    occupied=false;fail=true;operations.length=0;await assert.rejects(migrateDesktop(source,key,target),/Simulated/);assert.equal(operations.at(-1),'ROLLBACK');
  }finally{await fs.rm(directory,{recursive:true,force:true});}
});
