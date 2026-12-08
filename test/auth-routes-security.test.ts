import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {accountServiceFixture} from './helpers/accountServiceFixture.ts';

test('real API guards all registered data routes, rejects cross-site login, revokes logout and limits brute force', async()=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'suji-auth-audit-'));
  const keys=['APP_LOCAL_MODE','APP_DATA_DIR','APP_WEB_DIST','APP_ENCRYPTION_KEY','APP_USERNAME','APP_PASSWORD','SESSION_SECRET','NODE_ENV'] as const;
  const previous=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
  Object.assign(process.env,{APP_LOCAL_MODE:'true',APP_DATA_DIR:directory,APP_WEB_DIST:directory,APP_ENCRYPTION_KEY:'b'.repeat(64),APP_USERNAME:'audit',APP_PASSWORD:'audit-password',SESSION_SECRET:'audit-secret'.repeat(4),NODE_ENV:'production'});
  const {setupServer}=await import('../server.ts');
  const {closeDatabase}=await import('../src/server/database.ts');
  const server=await setupServer({host:'127.0.0.1',port:0,accountService:accountServiceFixture()});
  const origin=`http://127.0.0.1:${(server.address() as any).port}`;
  const login=(password:string,headers={})=>fetch(origin+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify({username:'audit',password})});
  try{
    // Authentication guard can be checked without accessing a real PostgreSQL installation.
    process.env.APP_LOCAL_MODE='false';
    assert.equal((await login('audit-password',{Origin:'https://foreign.example'})).status,403);
    const files=['server.ts',...(await fs.readdir('src/server')).filter(f=>f.endsWith('.ts')).map(f=>'src/server/'+f)];
    let routes=0;
    for(const file of files){
      const source=await fs.readFile(file,'utf8');
      for(const match of source.matchAll(/app\.(get|post|put|patch|delete)\('([^']+)'/g)){
        if(!match[2].startsWith('/api/')||match[2].startsWith('/api/auth/'))continue;
        const method=match[1].toUpperCase();
        const response=await fetch(origin+match[2].replace(':id','audit-id'),{method,headers:{'Content-Type':'application/json'},body:method==='GET'?undefined:'{invalid json'});
        assert.equal(response.status,401,match[2]);await response.text();routes++;
      }
    }
    assert.ok(routes>=28);
    const response=await login('audit-password');assert.equal(response.status,200);
    const cookie=response.headers.get('set-cookie')!.split(';')[0];
    const session=await (await fetch(origin+'/api/auth/session',{headers:{Cookie:cookie}})).json();
    assert.equal(session.authenticated,true);assert.equal(session.user.username,'audit');
    const ssrf=await fetch(origin+'/api/ai-gateway/test-connection',{method:'POST',headers:{Cookie:cookie,'x-workspace-id':session.workspace.id,'Content-Type':'application/json'},body:JSON.stringify({config:{baseUrl:'https://127.0.0.1/v1',model:'audit',apiKey:'fake'}})});
    assert.equal(ssrf.status,400);
    assert.equal((await fetch(origin+'/api/auth/logout',{method:'POST',headers:{Cookie:cookie}})).status,200);
    assert.deepEqual(await (await fetch(origin+'/api/auth/session',{headers:{Cookie:cookie}})).json(),{authenticated:false});
    let limited=false;for(let i=0;i<12;i++){const attempt=await login('wrong');if(attempt.status===429){limited=true;break;}}
    assert.ok(limited);
  }finally{
    await new Promise<void>(r=>{server.close(()=>r());server.closeAllConnections();});closeDatabase();await fs.rm(directory,{recursive:true,force:true});
    for(const key of keys){if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key];}
  }
});
