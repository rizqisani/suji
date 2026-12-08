import assert from 'node:assert/strict';
import {test} from 'node:test';
import {hashPassword,checkPassword,validatePassword} from '../src/server/passwords.ts';
import {currentWorkspace,withWorkspace} from '../src/server/workspaceContext.ts';
import {createWorkspaceStorage,createWorkspaceFetch} from '../src/utils/workspaceStorage.ts';

test('passwords have unique salts, reject wrong secrets and bounded malformed parameters',async()=>{
  const password='A strong private password 123!';
  const first=await hashPassword(password),second=await hashPassword(password);
  assert.notEqual(first,second);assert.ok(!first.includes(password));assert.equal(await checkPassword(password,first),true);assert.equal(await checkPassword('incorrect',first),false);
  assert.equal(await checkPassword(password,first.replace('$65536$','$1073741824$')),false);
  assert.throws(()=>validatePassword('short'));assert.throws(()=>validatePassword('a'.repeat(257)));
});

test('async request contexts remain separate and missing context fails closed',async()=>{
  assert.throws(currentWorkspace,/belum/);
  const contexts=await Promise.all(['alice','bob'].map(userId=>withWorkspace({userId,workspaceId:userId+'-private'},async()=>{await new Promise(r=>setTimeout(r,5));return currentWorkspace();})));
  assert.deepEqual(contexts,[{userId:'alice',workspaceId:'alice-private'},{userId:'bob',workspaceId:'bob-private'}]);assert.throws(currentWorkspace,/belum/);
});

class MemoryStorage implements Storage {
  values=new Map<string,string>();get length(){return this.values.size;}clear(){this.values.clear();}key(index:number){return [...this.values.keys()][index]??null;}getItem(key:string){return this.values.get(key)??null;}setItem(key:string,value:string){this.values.set(key,value);}removeItem(key:string){this.values.delete(key);}
}
test('web caches never import old global data or another workspace/tab; desktop keeps existing keys',()=>{
  const local=new MemoryStorage(),tab=new MemoryStorage();local.setItem('bank','legacy-owner-data');let workspace='alice';
  const web=createWorkspaceStorage(local,tab,true,()=>workspace);
  assert.equal(web.getItem('bank'),null);web.setItem('bank','alice-private');workspace='bob';assert.equal(web.getItem('bank'),null);web.setItem('bank','bob-private');workspace='alice';assert.equal(web.getItem('bank'),'alice-private');
  const otherTab=createWorkspaceStorage(local,new MemoryStorage(),true,()=>workspace);assert.equal(otherTab.getItem('bank'),null);
  const desktop=createWorkspaceStorage(local,tab,false,()=>null);assert.equal(desktop.getItem('bank'),'legacy-owner-data');
});

test('browser requests bind to their tab workspace, preserve responses and invalidate stale sessions',async()=>{
  const sent:Headers[]=[];let changed=0,status=200,code='';
  const original:typeof fetch=async(_input,init)=>{sent.push(new Headers(init?.headers));return new Response(JSON.stringify({code,value:'unchanged'}),{status});};
  const alice=createWorkspaceFetch(original,'https://example.com/',()=> 'alice',()=>changed++);
  const bob=createWorkspaceFetch(original,'https://example.com/',()=> 'bob',()=>changed++);
  await alice('/api/app-state',{headers:{'x-workspace-id':'forged-bob'}});await bob('/api/app-state');
  assert.equal(sent[0].get('x-workspace-id'),'alice');assert.equal(sent[1].get('x-workspace-id'),'bob');
  await alice('https://provider.example/api/test');assert.equal(sent[2].get('x-workspace-id'),null);
  status=401;await alice('/api/auth/login');assert.equal(changed,0);
  status=409;code='DUPLICATE_USERNAME';await alice('/api/accounts');assert.equal(changed,0);
  code='WORKSPACE_SESSION_CHANGED';const response=await alice('/api/app-state');assert.equal(changed,1);assert.equal((await response.json()).value,'unchanged');
  status=401;await bob('/api/app-state');assert.equal(changed,2);
});
