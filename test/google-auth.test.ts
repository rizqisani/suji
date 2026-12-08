import assert from 'node:assert/strict';
import {test} from 'node:test';
import express from 'express';
import {googleConfiguration,registerGoogleAuth} from '../src/server/googleAuth.ts';

test('Google is disabled without credentials and on desktop; callback never grants an unverified session',async()=>{
 const previous={...process.env};
 let sessions=0;
 try{
  delete process.env.GOOGLE_CLIENT_ID;delete process.env.GOOGLE_CLIENT_SECRET;
  assert.equal(googleConfiguration(),null);
  process.env.GOOGLE_CLIENT_ID='synthetic.apps.googleusercontent.com';process.env.GOOGLE_CLIENT_SECRET='synthetic-secret';process.env.APP_URL='https://ujian.example.com';process.env.APP_LOCAL_MODE='true';
  assert.equal(googleConfiguration(),null);
  process.env.APP_LOCAL_MODE='false';
  assert.equal(googleConfiguration()!.callback,'https://ujian.example.com/api/auth/google/callback');
  process.env.APP_URL='https://ujian.example.com/foreign';assert.throws(googleConfiguration);
  process.env.APP_URL='https://ujian.example.com';
  const app=express();registerGoogleAuth(app,()=>{sessions++;});
  const server=app.listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));
  try{const response=await fetch(`http://127.0.0.1:${(server.address() as any).port}/api/auth/google/callback?code=untrusted&state=untrusted`,{redirect:'manual'});assert.equal(response.status,302);assert.equal(response.headers.get('location'),'/?google=error');assert.equal(sessions,0);assert.match(response.headers.get('set-cookie')!,/Max-Age=0/);}
  finally{await new Promise<void>(resolve=>server.close(()=>resolve()));}
 }finally{for(const key of ['GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','APP_URL','APP_LOCAL_MODE']){if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key];}}
});
