import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import http from 'node:http';
import https from 'node:https';

const blocked = new BlockList();
for (const [ip, prefix] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]] as const) blocked.addSubnet(ip,prefix,'ipv4');
for (const [ip,prefix] of [['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]] as const) blocked.addSubnet(ip,prefix,'ipv6');

export function isPublicGatewayAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address,'ipv4');
  return family === 6 && /^[23]/i.test(address) && !blocked.check(address,'ipv6');
}

export function validateGatewayUrl(url: URL): void {
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) throw new Error('URL AI Gateway tidak valid.');
  if (process.env.APP_LOCAL_MODE !== 'true') {
    if (url.protocol !== 'https:') throw new Error('AI Gateway server wajib menggunakan HTTPS.');
    const host=url.hostname.replace(/^\[|\]$/g,'');
    if (host === 'localhost' || host.endsWith('.localhost') || isIP(host) && !isPublicGatewayAddress(host)) throw new Error('AI Gateway tidak boleh mengakses jaringan internal.');
  }
}

/** Resolve once, reject every private answer, then pin the actual connection to the checked IP. */
export async function gatewayRequest(url: URL, body: string, apiKey: string, signal?: AbortSignal): Promise<{ok:boolean;status:number;statusText:string;text:()=>Promise<string>}> {
  validateGatewayUrl(url);
  const host=url.hostname.replace(/^\[|\]$/g,'');
  const local=process.env.APP_LOCAL_MODE==='true';
  const records=await lookup(host,{all:true,verbatim:true});
  if (!records.length || !local && records.some(record=>!isPublicGatewayAddress(record.address))) throw new Error('AI Gateway tidak boleh mengakses jaringan internal.');
  const record=records[0];
  const timeoutSignal=AbortSignal.timeout(180_000);
  const combined=signal ? AbortSignal.any([signal,timeoutSignal]) : timeoutSignal;
  return new Promise((resolve,reject)=>{
    const request=(url.protocol==='https:'?https:http).request(url,{
      method:'POST', agent:false, family:record.family,
      lookup:(_hostname,_options,callback)=>callback(null,record.address,record.family),
      headers:{Authorization:`Bearer ${apiKey}`,'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)},
      signal:combined,
    },response=>{
      const chunks:Buffer[]=[];let bytes=0;
      response.on('data',(chunk:Buffer)=>{bytes+=chunk.length;if(bytes>8*1024*1024){response.destroy(new Error('Respons AI Gateway terlalu besar.'));return;}chunks.push(chunk);});
      response.on('error',reject);
      response.on('end',()=>{const status=response.statusCode||502;const text=Buffer.concat(chunks).toString('utf8');resolve({ok:status>=200&&status<300,status,statusText:response.statusMessage||'',text:async()=>text});});
    });
    request.on('error',reject);request.end(body);
  });
}
