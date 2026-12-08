import {randomBytes,randomUUID,createHash} from 'node:crypto';
import type {Pool} from 'pg';
import {getPostgresPool} from './postgres.ts';
import {hashPassword} from './passwords.ts';

export async function migrateGoogleAccounts(pool:Pool):Promise<void>{
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query("SELECT pg_advisory_xact_lock(hashtext('suji-google-v1'))");
  await client.query(`CREATE TABLE IF NOT EXISTS app_google_identities(
   subject TEXT PRIMARY KEY,user_id UUID NOT NULL UNIQUE REFERENCES app_users(id),email TEXT NOT NULL,
   created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
   CREATE TABLE IF NOT EXISTS app_oauth_flows(
   state_hash TEXT PRIMARY KEY,browser_hash TEXT NOT NULL,nonce TEXT NOT NULL,verifier TEXT NOT NULL,
   expires_at TIMESTAMPTZ NOT NULL);`);
  const role=process.env.APP_RUNTIME_DB_ROLE||'suji_app';
  if(!/^[a-z_][a-z0-9_]{0,62}$/.test(role))throw new Error('Invalid runtime role');
  if((await client.query('SELECT 1 FROM pg_roles WHERE rolname=$1',[role])).rowCount)
   await client.query(`GRANT SELECT,INSERT,UPDATE,DELETE ON app_google_identities,app_oauth_flows TO "${role}"`);
  await client.query('COMMIT');
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}

export interface VerifiedGoogleIdentity {subject:string;email:string;name:string}
export async function registerGoogleIdentity(profile:VerifiedGoogleIdentity,pool:Pool=getPostgresPool()):Promise<{pending:boolean;token?:string}>{
 if(!profile.subject||profile.subject.length>255||!profile.email||profile.email.length>320)throw new Error('Invalid Google identity');
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['google:'+profile.subject]);
  let user=(await client.query('SELECT u.* FROM app_google_identities g JOIN app_users u ON u.id=g.user_id WHERE g.subject=$1 FOR UPDATE OF u',[profile.subject])).rows[0];
  if(!user){
   const id=randomUUID(),workspace=randomUUID(),name=(profile.name||profile.email).slice(0,100);
   // No email-based linking. A Google subject always gets its own unprivileged account.
   user=(await client.query('INSERT INTO app_users(id,username,display_name,password_hash,active,platform_admin) VALUES($1,$2,$3,$4,false,false) RETURNING *',[id,'google_'+randomBytes(12).toString('hex'),name,await hashPassword(randomBytes(32).toString('base64url'))])).rows[0];
   await client.query('INSERT INTO app_workspaces(id,owner_user_id,name) VALUES($1,$2,$3)',[workspace,id,'Ruang pribadi '+name]);
   await client.query("INSERT INTO app_memberships VALUES($1,$2,'owner')",[workspace,id]);
   await client.query('INSERT INTO app_google_identities(subject,user_id,email) VALUES($1,$2,$3)',[profile.subject,id,profile.email]);
  }
  if(!user.active){await client.query('COMMIT');return {pending:true};}
  const workspace=(await client.query('SELECT workspace_id FROM app_memberships WHERE user_id=$1 ORDER BY workspace_id LIMIT 1',[user.id])).rows[0];
  if(!workspace)throw new Error('Workspace missing');
  const token=randomBytes(32).toString('base64url');
  await client.query("INSERT INTO app_sessions(token_hash,user_id,workspace_id,auth_version,expires_at) VALUES($1,$2,$3,$4,NOW()+INTERVAL '7 days')",[createHash('sha256').update(token).digest('hex'),user.id,workspace.workspace_id,user.auth_version]);
  await client.query('DELETE FROM app_sessions WHERE expires_at<NOW()');
  await client.query('DELETE FROM app_sessions WHERE token_hash IN (SELECT token_hash FROM app_sessions WHERE user_id=$1 ORDER BY created_at DESC,token_hash OFFSET 20)',[user.id]);
  await client.query('COMMIT');return {pending:false,token};
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
