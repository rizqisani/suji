import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Client} from 'pg';
import sharp from 'sharp';
import {gradingExam} from './helpers/gradingFixture.ts';

test('PostgreSQL isolates two users across API, AI profiles, scans, dashboards and pooled RLS contexts', {skip:process.env.SUJI_TEST_POSTGRES!=='true',timeout:300_000},async()=>{
  assert.match(new URL(process.env.DATABASE_URL!).pathname,/^\/suji_stage1_[a-f0-9]{12}$/,'Only a dedicated staging database may be tested');
  const {setupServer}=await import('../server.ts');
  const {closePostgresPool}=await import('../src/server/postgres.ts');
  const server=await setupServer({host:'127.0.0.1',port:0});
  const origin=`http://127.0.0.1:${(server.address() as any).port}`;
  type Session={cookie:string;user:any;workspace:any};
  const login=async(username:string,password:string):Promise<Session>=>{
    const response=await fetch(origin+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password})});
    assert.equal(response.status,200);const data=await response.json();return {cookie:response.headers.get('set-cookie')!.split(';')[0],user:data.user,workspace:data.workspace};
  };
  const request=async(session:Session,route:string,method='GET',data?:unknown,extraHeaders={})=>{
    const response=await fetch(origin+'/api/'+route,{method,headers:{Cookie:session.cookie,'x-workspace-id':session.workspace.id,'Content-Type':'application/json',...extraHeaders},body:data===undefined?undefined:JSON.stringify(data)});
    return {status:response.status,data:await response.json()};
  };
  try{
    const owner=await login(process.env.APP_USERNAME!,process.env.APP_PASSWORD!);
    assert.equal(owner.user.platformAdmin,true);
    const {registerGoogleIdentity}=await import('../src/server/googleAccounts.ts');
    const {createAccountService}=await import('../src/server/accounts.ts');
    const service=createAccountService();
    const googleProfile={subject:'synthetic-google-subject',email:'synthetic-google@example.com',name:'Google Applicant'};
    assert.deepEqual(await registerGoogleIdentity(googleProfile),{pending:true});
    assert.deepEqual(await registerGoogleIdentity(googleProfile),{pending:true});
    const pending=(await service.list(owner)).filter(user=>user.googleEmail===googleProfile.email);
    assert.equal(pending.length,1);assert.equal(pending[0].active,false);assert.equal(pending[0].platformAdmin,false);
    await service.setActive(owner,pending[0].id,true);
    const approved=await registerGoogleIdentity(googleProfile);assert.equal(approved.pending,false);assert.ok(approved.token);
    const googleIdentity=await service.authenticate(approved.token!);assert.ok(googleIdentity);assert.notEqual(googleIdentity.workspace.id,owner.workspace.id);assert.equal(googleIdentity.user.platformAdmin,false);
    assert.equal((await request({cookie:'si_ujian_session='+approved.token,...googleIdentity},'app-state')).data.state,null);
    // A matching email with a different provider subject must never link identities.
    assert.deepEqual(await registerGoogleIdentity({...googleProfile,subject:'synthetic-other-subject'}),{pending:true});
    await service.setActive(owner,pending[0].id,false);assert.equal(await service.authenticate(approved.token!),null);
    assert.deepEqual(await registerGoogleIdentity(googleProfile),{pending:true});
    const legacy=await request(owner,'app-state');assert.equal(legacy.data.state.exams[0].id,'legacy-owner-only');
    const legacyProfiles=await request(owner,'ai-gateway/profiles');assert.equal(legacyProfiles.data.profiles.length,1);assert.equal(legacyProfiles.data.activeId,'legacy-profile');assert.ok(!JSON.stringify(legacyProfiles.data).includes('synthetic-legacy-key'));
    assert.equal((await request(owner,'grading-records/legacy-grade')).status,200);
    const alicePassword='Alice private password 2026!',bobPassword='Bob private password 2026!';
    const aliceCreated=await request(owner,'accounts','POST',{username:'stage_alice',displayName:'Alice',password:alicePassword,platformAdmin:true});
    const bobCreated=await request(owner,'accounts','POST',{username:'stage_bob',displayName:'Bob',password:bobPassword,workspaceId:owner.workspace.id});
    assert.equal(aliceCreated.status,201);assert.equal(aliceCreated.data.user.platformAdmin,false);assert.equal(bobCreated.status,201);
    const alice=await login('stage_alice',alicePassword),bob=await login('stage_bob',bobPassword);
    assert.notEqual(alice.workspace.id,bob.workspace.id);assert.notEqual(alice.workspace.id,owner.workspace.id);
    for(const session of [alice,bob]){
      assert.equal((await request(session,'app-state')).data.state,null);
      assert.equal((await request(session,'grading-records/legacy-grade')).status,404);
      assert.deepEqual((await request(session,'ai-gateway/profiles')).data.profiles,[]);
      assert.equal((await request(session,'accounts')).status,403);
      assert.equal((await request(session,'accounts','POST',{username:'forbidden',displayName:'Forbidden',password:alicePassword})).status,403);
    }
    assert.equal((await request(alice,'app-state','PUT',{exams:[{id:'same-id',secret:'alice-only'}]})).status,200);
    assert.equal((await request(bob,'app-state','PUT',{workspace_id:alice.workspace.id,user_id:alice.user.id,exams:[{id:'same-id',secret:'bob-only'}]})).status,200);
    assert.equal((await request(alice,'app-state')).data.state.exams[0].secret,'alice-only');
    assert.equal((await request(bob,'app-state')).data.state.exams[0].secret,'bob-only');
    assert.equal((await request(bob,'app-state','GET',undefined,{'x-workspace-id':alice.workspace.id})).status,409);
    const staleLogout=await request(bob,'auth/logout','POST',undefined,{'x-workspace-id':alice.workspace.id});assert.equal(staleLogout.status,409);assert.equal(staleLogout.data.code,'WORKSPACE_SESSION_CHANGED');assert.equal((await request(bob,'app-state')).status,200);
    const profile=await request(alice,'ai-gateway/profiles','POST',{name:'Private Alice key',baseUrl:'https://example.com/v1',model:'audit',apiKey:'fake-alice-key',version:0,activate:true});
    assert.equal(profile.status,200);assert.ok(!JSON.stringify(profile.data).includes('fake-alice-key'));
    assert.deepEqual((await request(bob,'ai-gateway/profiles')).data.profiles,[]);
    assert.equal((await request(bob,'app-state','GET',undefined,{'x-ai-gateway-profile':profile.data.activeId})).status,400);
    const png=await sharp({create:{width:64,height:96,channels:3,background:'white'}}).png().toBuffer();
    const grade=await request(alice,'grade-answer-sheet','POST',{manual:true,exam:gradingExam(),pages:[{name:'Synthetic test page',dataUrl:'data:image/png;base64,'+png.toString('base64')}],studentName:'Synthetic isolation test'});
    assert.equal(grade.status,200,JSON.stringify(grade.data));const id=grade.data.record.id;
    for(const [route,method,data] of [[`grading-records/${id}`,'GET',undefined],[`grading-records/${id}`,'PUT',{version:1}],[`grading-records/${id}?version=1`,'DELETE',undefined],[`grading-records/${id}/reread`,'POST',{version:1}],[`grading-records/${id}/evaluate`,'POST',{version:1}],[`grading-records/${id}/explanation`,'POST',{version:1}]] as const)assert.equal((await request(bob,route,method,data)).status,404,route);
    assert.equal((await request(owner,`grading-records/${id}`)).status,404,'Platform administration does not grant access to another private workspace');
    assert.deepEqual((await request(bob,'grading-records?examId=grading-test-exam')).data.records,[]);
    assert.deepEqual((await request(bob,'grading-dashboard?scope=all')).data.records,[]);
    assert.deepEqual((await request(bob,'grading-dashboard/exams')).data.exams,[]);
    const pooled=await Promise.all(Array.from({length:16},(_,index)=>{const session=index%2?alice:bob;return request(session,'app-state').then(result=>result.data.state.exams[0].secret);}));
    assert.deepEqual(pooled,Array.from({length:16},(_,index)=>index%2?'alice-only':'bob-only'));
    const db=new Client({connectionString:process.env.DATABASE_URL});await db.connect();
    try{
      assert.equal((await db.query('SELECT * FROM app_state')).rowCount,0,'Missing context must expose no rows');
      await db.query('BEGIN');await db.query("SELECT set_config('suji.user_id',$1,true),set_config('suji.workspace_id',$2,true)",[alice.user.id,alice.workspace.id]);
      assert.equal((await db.query('SELECT state FROM app_state')).rows[0].state.exams[0].secret,'alice-only');
      await assert.rejects(db.query('INSERT INTO app_state(workspace_id,id,state) VALUES($1,1,$2)',[bob.workspace.id,'{}']),error=>(error as any).code==='42501');await db.query('ROLLBACK');
      await db.query('BEGIN');await db.query("SELECT set_config('suji.user_id',$1,true),set_config('suji.workspace_id',$2,true)",[alice.user.id,bob.workspace.id]);assert.equal((await db.query('SELECT * FROM app_state')).rowCount,0);await db.query('ROLLBACK');
      assert.equal((await db.query('SELECT * FROM app_state')).rowCount,0,'Transaction context must not survive rollback');
      const flags=(await db.query("SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE relname IN ('app_state','ai_gateway_vault','grading_records')")).rows;
      assert.equal(flags.length,3);assert.ok(flags.every(row=>row.relrowsecurity&&row.relforcerowsecurity));
    }finally{await db.end();}
    const changed=await request(bob,'auth/password','POST',{currentPassword:bobPassword,newPassword:'Bob changed password 2026!'});assert.equal(changed.status,200);assert.equal((await request(bob,'app-state')).status,401);
    const freshBob=await login('stage_bob','Bob changed password 2026!');assert.equal((await request(freshBob,'app-state')).data.state.exams[0].secret,'bob-only');
    assert.equal((await request(owner,`accounts/${bob.user.id}/status`,'PUT',{active:false})).status,200);assert.equal((await request(freshBob,'app-state')).status,401);
    assert.equal((await request(owner,`accounts/${owner.user.id}/status`,'PUT',{active:false})).status,400);
    const users=await request(owner,'accounts');assert.equal(users.status,200);assert.ok(users.data.users.every((user:any)=>!('password_hash' in user)));
    assert.equal((await request(alice,'auth/logout','POST')).status,200);assert.equal((await request(alice,'app-state')).status,401);
    assert.equal((await request(owner,'app-state')).data.state.exams[0].id,'legacy-owner-only');
  }finally{await new Promise<void>(resolve=>{server.close(()=>resolve());server.closeAllConnections();});await closePostgresPool();}
});
