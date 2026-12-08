import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import { securityHeaders, sameOrigin, rateLimit, concurrentRequests } from '../src/server/security.ts';

test('web security limits login, rejects foreign origins, sends headers and bounds concurrency', async () => {
  process.env.APP_LOCAL_MODE = 'false'; process.env.NODE_ENV = 'production';
  const app = express(); app.disable('x-powered-by'); app.use(securityHeaders, sameOrigin);
  app.post('/login', rateLimit(2, 60_000), (_req,res)=>res.sendStatus(401));
  app.get('/ok', (_req,res)=>res.json({ok:true}));
  app.get('/fail', (_req,res)=>res.status(500).json({error:'secret internal database path'}));
  let finish!: () => void;
  app.post('/slow', concurrentRequests(1), async (_req,res)=>{await new Promise<void>(resolve=>{finish=resolve;});res.sendStatus(200);});
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(r=>server.once('listening',r));
  const origin=`http://127.0.0.1:${(server.address() as any).port}`;
  try {
    const response=await fetch(origin+'/ok');
    assert.equal(response.headers.get('x-powered-by'),null);
    assert.ok(!(await (await fetch(origin+'/fail')).text()).includes('secret internal'));
    assert.equal(response.headers.get('x-content-type-options'),'nosniff');
    assert.ok(response.headers.get('content-security-policy')?.includes("script-src 'self'"));
    assert.equal((await fetch(origin+'/ok',{headers:{Origin:'https://foreign.example'}})).status,403);
    assert.equal((await fetch(origin+'/login',{method:'POST'})).status,401);
    assert.equal((await fetch(origin+'/login',{method:'POST'})).status,401);
    const limited=await fetch(origin+'/login',{method:'POST'});assert.equal(limited.status,429);assert.ok(limited.headers.get('retry-after'));
    const slow=fetch(origin+'/slow',{method:'POST'});
    while(!finish) await new Promise(r=>setTimeout(r,5));
    assert.equal((await fetch(origin+'/slow',{method:'POST'})).status,503);
    finish();assert.equal((await slow).status,200);
  } finally {finish?.();await new Promise<void>(r=>{server.close(()=>r());server.closeAllConnections();});}
});
