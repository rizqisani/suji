import { createHash,randomBytes,randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { getPostgresPool } from './postgres.ts';
import { checkPassword,dummyPasswordHash,hashPassword,validatePassword } from './passwords.ts';
import type { AccountIdentity,AccountSummary } from '../types/account.ts';
export const ACCOUNT_SESSION_TTL=7*24*60*60;
export class AccountError extends Error { constructor(public status: number,message: string){super(message);} }
export interface AccountService {
  login(username:string,password:string):Promise<{token:string;identity:AccountIdentity}|null>;
  authenticate(token:string):Promise<AccountIdentity|null>;
  logout(token:string):Promise<void>;
  list(actor:AccountIdentity):Promise<AccountSummary[]>;
  create(actor:AccountIdentity,input:unknown):Promise<AccountSummary>;
  setActive(actor:AccountIdentity,id:string,active:boolean):Promise<void>;
  changePassword(actor:AccountIdentity,current:string,next:string):Promise<void>;
  resetPassword(actor:AccountIdentity,id:string,next:string):Promise<void>;
}
const tokenHash=(token:string)=>createHash('sha256').update(token).digest('hex');
const validToken=(token:string)=>/^[A-Za-z0-9_-]{43}$/.test(token);
const validId=(id:string)=>/^[a-f0-9-]{36}$/i.test(id);
const identitySelect=`u.id AS user_id,u.username,u.display_name,u.platform_admin,w.id AS workspace_id,w.name AS workspace_name,m.role`;
function identity(row:any):AccountIdentity { return {user:{id:row.user_id,username:row.username,displayName:row.display_name,platformAdmin:row.platform_admin},workspace:{id:row.workspace_id,name:row.workspace_name,role:row.role}}; }
function admin(actor:AccountIdentity):void { if(!actor.user.platformAdmin)throw new AccountError(403,'Hanya admin layanan yang dapat mengelola pengguna.'); }
function summary(row:any):AccountSummary {return {id:row.id,username:row.username,displayName:row.display_name,active:row.active,platformAdmin:row.platform_admin,workspaceName:row.workspace_name,...(row.google_email?{googleEmail:row.google_email}:{})};}
function password(value:unknown):asserts value is string { try{validatePassword(value);}catch{throw new AccountError(400,'Kata sandi wajib 12–256 karakter.');} }

export function createAccountService(pool:Pool=getPostgresPool()):AccountService {
  return {
    async login(username,providedPassword){
      const canonical=typeof username==='string'?username.trim().toLowerCase():'';
      const row=(await pool.query('SELECT id,password_hash,active,auth_version FROM app_users WHERE username=$1',[canonical])).rows[0];
      const matched=await checkPassword(providedPassword,row?.password_hash||dummyPasswordHash);
      if(!row?.active||!matched)return null;
      const entry=(await pool.query(`SELECT ${identitySelect} FROM app_users u JOIN app_memberships m ON m.user_id=u.id JOIN app_workspaces w ON w.id=m.workspace_id WHERE u.id=$1 ORDER BY w.created_at,w.id LIMIT 1`,[row.id])).rows[0];
      if(!entry)return null;
      const token=randomBytes(32).toString('base64url');
      await pool.query('DELETE FROM app_sessions WHERE expires_at<NOW()');
      await pool.query("INSERT INTO app_sessions(token_hash,user_id,workspace_id,auth_version,expires_at) VALUES($1,$2,$3,$4,NOW()+INTERVAL '7 days')",[tokenHash(token),row.id,entry.workspace_id,row.auth_version]);
      await pool.query('DELETE FROM app_sessions WHERE token_hash IN (SELECT token_hash FROM app_sessions WHERE user_id=$1 ORDER BY created_at DESC,token_hash OFFSET 20)',[row.id]);
      return {token,identity:identity(entry)};
    },
    async authenticate(token){
      if(!validToken(token))return null;
      const row=(await pool.query(`SELECT ${identitySelect} FROM app_sessions s JOIN app_users u ON u.id=s.user_id JOIN app_memberships m ON m.user_id=u.id AND m.workspace_id=s.workspace_id JOIN app_workspaces w ON w.id=m.workspace_id WHERE s.token_hash=$1 AND s.expires_at>NOW() AND u.active AND s.auth_version=u.auth_version`,[tokenHash(token)])).rows[0];
      return row?identity(row):null;
    },
    async logout(token){if(validToken(token))await pool.query('DELETE FROM app_sessions WHERE token_hash=$1',[tokenHash(token)]);},
    async list(actor){admin(actor);return (await pool.query('SELECT u.id,u.username,u.display_name,u.active,u.platform_admin,w.name AS workspace_name,g.email AS google_email FROM app_users u JOIN app_workspaces w ON w.owner_user_id=u.id LEFT JOIN app_google_identities g ON g.user_id=u.id ORDER BY u.created_at,u.id')).rows.map(summary);},
    async create(actor,input){
      admin(actor);const data=input as any;
      const username=typeof data?.username==='string'?data.username.trim().toLowerCase():'';
      const displayName=typeof data?.displayName==='string'?data.displayName.trim():'';
      if(!/^[a-z0-9][a-z0-9_.-]{2,79}$/.test(username)||!displayName||displayName.length>100)throw new AccountError(400,'Isi nama pengguna 3–80 karakter (huruf, angka, titik, garis bawah, atau tanda minus) dan nama tampilan maksimal 100 karakter.');
      password(data.password);const encoded=await hashPassword(data.password),id=randomUUID(),workspace=randomUUID(),workspaceName='Ruang pribadi '+displayName;
      const client=await pool.connect();
      try{
        await client.query('BEGIN');
        const row=(await client.query('INSERT INTO app_users(id,username,display_name,password_hash) VALUES($1,$2,$3,$4) RETURNING id,username,display_name,active,platform_admin',[id,username,displayName,encoded])).rows[0];
        await client.query('INSERT INTO app_workspaces(id,owner_user_id,name) VALUES($1,$2,$3)',[workspace,id,workspaceName]);
        await client.query("INSERT INTO app_memberships VALUES($1,$2,'owner')",[workspace,id]);
        await client.query('COMMIT');return summary({...row,workspace_name:workspaceName});
      }catch(error:any){await client.query('ROLLBACK').catch(()=>{});if(error.code==='23505')throw new AccountError(409,'Nama pengguna sudah digunakan.');throw error;}
      finally{client.release();}
    },
    async setActive(actor,id,active){
      admin(actor);if(!validId(id)||id===actor.user.id||typeof active!=='boolean')throw new AccountError(400,'Perubahan status pengguna tidak valid.');
      const client=await pool.connect();
      try{
        await client.query('BEGIN');
        const result=await client.query('UPDATE app_users SET active=$2,auth_version=auth_version+1 WHERE id=$1 AND NOT platform_admin RETURNING id',[id,active]);
        if(!result.rowCount)throw new AccountError(404,'Pengguna tidak ditemukan atau merupakan admin layanan.');
        await client.query('DELETE FROM app_sessions WHERE user_id=$1',[id]);await client.query('COMMIT');
      }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}finally{client.release();}
    },
    async changePassword(actor,current,next){
      password(next);
      const user=(await pool.query('SELECT password_hash,auth_version FROM app_users WHERE id=$1 AND active',[actor.user.id])).rows[0];
      if(!user||!await checkPassword(current,user.password_hash))throw new AccountError(400,'Kata sandi saat ini tidak cocok.');
      const encoded=await hashPassword(next),client=await pool.connect();
      try{
        await client.query('BEGIN');
        const result=await client.query('UPDATE app_users SET password_hash=$2,auth_version=auth_version+1 WHERE id=$1 AND auth_version=$3 RETURNING id',[actor.user.id,encoded,user.auth_version]);
        if(!result.rowCount)throw new AccountError(409,'Akun berubah. Login kembali sebelum mengubah kata sandi.');
        await client.query('DELETE FROM app_sessions WHERE user_id=$1',[actor.user.id]);await client.query('COMMIT');
      }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}finally{client.release();}
    },
    async resetPassword(actor,id,next){
      admin(actor);password(next);if(!validId(id)||id===actor.user.id)throw new AccountError(400,'Gunakan menu kata sandi sendiri untuk akun Anda.');
      const encoded=await hashPassword(next),client=await pool.connect();
      try{
        await client.query('BEGIN');
        const result=await client.query('UPDATE app_users SET password_hash=$2,auth_version=auth_version+1 WHERE id=$1 AND NOT platform_admin RETURNING id',[id,encoded]);
        if(!result.rowCount)throw new AccountError(404,'Pengguna tidak ditemukan.');
        await client.query('DELETE FROM app_sessions WHERE user_id=$1',[id]);await client.query('COMMIT');
      }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}finally{client.release();}
    },
  };
}
