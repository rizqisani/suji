import assert from 'node:assert/strict';
import {test} from 'node:test';
import express from 'express';
import {securityHeaders} from '../src/server/security.ts';
test('missing AI setup is actionable while other production failures remain private',async()=>{
 const previous={NODE_ENV:process.env.NODE_ENV,APP_LOCAL_MODE:process.env.APP_LOCAL_MODE};
 process.env.NODE_ENV='production';process.env.APP_LOCAL_MODE='false';
 const app=express();app.use(securityHeaders);
 app.get('/setup',(_req,res)=>res.status(500).json({success:false,error:'Atur profil AI untuk ruang kerja Anda terlebih dahulu.'}));
 app.get('/private',(_req,res)=>res.status(500).json({success:false,error:'private database credential'}));
 const server=app.listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));
 try{const origin=`http://127.0.0.1:${(server.address() as any).port}`;const missing=await fetch(origin+'/setup');assert.equal(missing.status,422);assert.equal((await missing.json()).code,'AI_SETUP_REQUIRED');const failure=await fetch(origin+'/private');assert.equal(failure.status,500);assert.ok(!(await failure.text()).includes('private database credential'));}
 finally{await new Promise<void>(resolve=>server.close(()=>resolve()));for(const [name,value]of Object.entries(previous)){if(value===undefined)delete process.env[name];else process.env[name]=value;}}
});
