import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { isPublicGatewayAddress, validateGatewayUrl, gatewayRequest } from '../src/server/gatewayTransport.ts';

test('VPS rejects local, metadata, reserved and mapped IPs and requires HTTPS',()=>{
  process.env.APP_LOCAL_MODE='false';
  for(const ip of ['127.0.0.1','10.1.2.3','169.254.169.254','172.16.0.2','192.168.1.1','100.64.0.1','0.0.0.0','224.0.0.1','::1','::ffff:127.0.0.1','fc00::1','fe80::1','2001:db8::1','2002:7f00:1::'])assert.equal(isPublicGatewayAddress(ip),false,ip);
  for(const ip of ['8.8.8.8','1.1.1.1','2606:4700:4700::1111'])assert.equal(isPublicGatewayAddress(ip),true,ip);
  for(const url of ['http://example.com/v1','https://127.0.0.1/v1','https://[::1]/v1','https://localhost/v1','https://user:password@example.com'])assert.throws(()=>validateGatewayUrl(new URL(url)));
  assert.doesNotThrow(()=>validateGatewayUrl(new URL('https://example.com/v1')));
});

test('transport does not follow redirects, bounds response size, and aborts requests',async()=>{
  process.env.APP_LOCAL_MODE='true';let targetHits=0;
  const server=createServer((req,res)=>{
    if(req.url==='/redirect'){res.writeHead(302,{Location:'/target'});res.end();}
    else if(req.url==='/target'){targetHits++;res.end('target');}
    else if(req.url==='/large'){res.end(Buffer.alloc(8*1024*1024+1));}
    else if(req.url==='/wait'){} else res.end('ok');
  });
  server.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));
  const origin=`http://127.0.0.1:${(server.address() as any).port}`;
  try{
    assert.equal((await gatewayRequest(new URL(origin+'/redirect'),'{}','fake')).status,302);assert.equal(targetHits,0);
    await assert.rejects(gatewayRequest(new URL(origin+'/large'),'{}','fake'),/terlalu besar/);
    await assert.rejects(gatewayRequest(new URL(origin+'/wait'),'{}','fake',AbortSignal.timeout(30)),/abort/i);
  }finally{await new Promise<void>(r=>{server.close(()=>r());server.closeAllConnections();});}
});
