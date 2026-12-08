import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { hashPassword } from './passwords.ts';

export async function migrateWorkspaces(pool: Pool): Promise<void> {
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('suji-workspaces-v1'))");
    await client.query(`CREATE TABLE IF NOT EXISTS app_schema_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL)`);
    if ((await client.query("SELECT 1 FROM app_schema_meta WHERE key='workspaces_v1'")).rowCount) { await client.query('COMMIT'); return; }
    await client.query(`CREATE TABLE app_users(
      id UUID PRIMARY KEY,username TEXT NOT NULL UNIQUE,display_name TEXT NOT NULL,password_hash TEXT NOT NULL,
      active BOOLEAN NOT NULL DEFAULT true,platform_admin BOOLEAN NOT NULL DEFAULT false,auth_version INTEGER NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),CHECK(username=lower(username))
    ); CREATE TABLE app_workspaces(
      id UUID PRIMARY KEY,owner_user_id UUID NOT NULL UNIQUE REFERENCES app_users(id),name TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    ); CREATE TABLE app_memberships(
      workspace_id UUID NOT NULL REFERENCES app_workspaces(id),user_id UUID NOT NULL REFERENCES app_users(id),
      role TEXT NOT NULL CHECK(role IN ('owner','admin','member','viewer')),PRIMARY KEY(workspace_id,user_id)
    ); CREATE TABLE app_sessions(
      token_hash TEXT PRIMARY KEY,user_id UUID NOT NULL REFERENCES app_users(id),workspace_id UUID NOT NULL REFERENCES app_workspaces(id),
      auth_version INTEGER NOT NULL,expires_at TIMESTAMPTZ NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    ); CREATE INDEX app_sessions_user_idx ON app_sessions(user_id); CREATE INDEX app_sessions_expiry_idx ON app_sessions(expires_at);`);
    const username=(process.env.APP_USERNAME||'').trim().toLowerCase(), password=process.env.APP_PASSWORD;
    if(!/^[a-z0-9][a-z0-9_.-]{2,79}$/.test(username)||!password) throw new Error('Kredensial akun pemilik diperlukan untuk migrasi pertama.');
    const owner=randomUUID(),workspace=randomUUID();
    await client.query('INSERT INTO app_users(id,username,display_name,password_hash,platform_admin) VALUES($1,$2,$3,$4,true)',[owner,username,'Pemilik layanan',await hashPassword(password)]);
    await client.query('INSERT INTO app_workspaces(id,owner_user_id,name) VALUES($1,$2,$3)',[workspace,owner,'Ruang pribadi '+username]);
    await client.query("INSERT INTO app_memberships VALUES($1,$2,'owner')",[workspace,owner]);
    await client.query("INSERT INTO app_schema_meta VALUES('legacy_owner',$1)",[owner]);
    for(const table of ['app_state','ai_gateway_vault','grading_records']) {
      await client.query(`ALTER TABLE ${table} ADD COLUMN workspace_id UUID REFERENCES app_workspaces(id)`);
      await client.query(`UPDATE ${table} SET workspace_id=$1`,[workspace]);
      await client.query(`ALTER TABLE ${table} ALTER COLUMN workspace_id SET NOT NULL,
        ALTER COLUMN workspace_id SET DEFAULT NULLIF(current_setting('suji.workspace_id',true),'')::uuid,
        DROP CONSTRAINT ${table}_pkey, ADD PRIMARY KEY(workspace_id,id)`);
      await client.query(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY; ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;`);
      const member=`workspace_id=NULLIF(current_setting('suji.workspace_id',true),'')::uuid AND EXISTS(
        SELECT 1 FROM app_memberships m JOIN app_users u ON u.id=m.user_id
        WHERE m.workspace_id=${table}.workspace_id AND m.user_id=NULLIF(current_setting('suji.user_id',true),'')::uuid AND u.active`;
      const readable=member+')',writable=member+" AND m.role IN ('owner','admin','member'))";
      await client.query(`CREATE POLICY workspace_read ON ${table} FOR SELECT USING(${readable});
        CREATE POLICY workspace_insert ON ${table} FOR INSERT WITH CHECK(${writable});
        CREATE POLICY workspace_update ON ${table} FOR UPDATE USING(${writable}) WITH CHECK(${writable});
        CREATE POLICY workspace_delete ON ${table} FOR DELETE USING(${writable});`);
    }
    await client.query('CREATE INDEX grading_workspace_exam_idx ON grading_records(workspace_id,exam_id,updated_at)');
    const runtimeRole=process.env.APP_RUNTIME_DB_ROLE||'suji_app';
    if(!/^[a-z_][a-z0-9_]{0,62}$/.test(runtimeRole))throw new Error('Nama role runtime tidak valid.');
    if((await client.query('SELECT 1 FROM pg_roles WHERE rolname=$1',[runtimeRole])).rowCount){
      await client.query(`GRANT SELECT,INSERT,UPDATE,DELETE ON app_state,ai_gateway_vault,grading_records,app_users,app_workspaces,app_memberships,app_sessions TO "${runtimeRole}"`);
      await client.query(`GRANT SELECT ON app_schema_meta TO "${runtimeRole}"; REVOKE INSERT,UPDATE,DELETE ON app_schema_meta FROM "${runtimeRole}"`);
    }
    await client.query("INSERT INTO app_schema_meta VALUES('workspaces_v1','1')");
    await client.query('COMMIT');
  } catch(error) { await client.query('ROLLBACK').catch(()=>{}); throw error; }
  finally { client.release(); }
}
