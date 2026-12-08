import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
let activeHashes=0;
export class PasswordBusyError extends Error {}
const N=65536,r=8,p=2;
async function derive(password: string,salt: Buffer): Promise<Buffer> {
  if (activeHashes>=2) throw new PasswordBusyError('Server autentikasi sedang sibuk. Coba lagi.');
  activeHashes++;
  try { return await new Promise((resolve,reject)=>scrypt(password,salt,32,{N,r,p,maxmem:128*1024*1024},(error,key)=>error?reject(error):resolve(key))); }
  finally { activeHashes--; }
}
export function validatePassword(password: unknown): asserts password is string {
  if (typeof password!=='string'||password.length<12||password.length>256) throw new Error('Kata sandi wajib 12–256 karakter.');
}
export async function hashPassword(password: string): Promise<string> {
  validatePassword(password); const salt=randomBytes(16);
  return `scrypt$${N}$${r}$${p}$${salt.toString('hex')}$${(await derive(password,salt)).toString('hex')}`;
}
export async function checkPassword(password: string,encoded: string): Promise<boolean> {
  if(typeof password!=='string'||password.length>256) return false;
  const [algorithm,n,block,parallel,salt,hash,...extra]=encoded.split('$');
  if(algorithm!=='scrypt'||Number(n)!==N||Number(block)!==r||Number(parallel)!==p||extra.length||!/^[a-f0-9]{32}$/.test(salt||'')||!/^[a-f0-9]{64}$/.test(hash||'')) return false;
  return timingSafeEqual(await derive(password,Buffer.from(salt,'hex')),Buffer.from(hash,'hex'));
}
export const dummyPasswordHash=`scrypt$${N}$${r}$${p}$${'0'.repeat(32)}$${'0'.repeat(64)}`;
