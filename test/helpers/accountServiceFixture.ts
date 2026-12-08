import { randomBytes } from 'node:crypto';
import type {AccountService} from '../../src/server/accounts.ts';
import type {AccountIdentity} from '../../src/types/account.ts';
export function accountServiceFixture():AccountService {
  const tokens=new Set<string>();
  const identity:AccountIdentity={user:{id:'10000000-0000-4000-8000-000000000001',username:'audit',displayName:'Audit',platformAdmin:true},workspace:{id:'20000000-0000-4000-8000-000000000001',name:'Audit workspace',role:'owner'}};
  const unused=async():Promise<never>=>{throw new Error('Not used by authentication transport fixture');};
  return {async login(username,password){if(username!=='audit'||password!=='audit-password')return null;const token=randomBytes(32).toString('base64url');tokens.add(token);return {token,identity};},async authenticate(token){return tokens.has(token)?identity:null;},async logout(token){tokens.delete(token);},list:unused,create:unused,setActive:unused,changePassword:unused,resetPassword:unused};
}
