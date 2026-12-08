import { Client } from 'pg';
import { migrateDesktop } from './desktopMigration.ts';

// Never loads the developer .env implicitly. Set target credentials explicitly in the migration container.
const source = process.argv[2];
if (!source || !process.env.DATABASE_URL || !process.env.APP_ENCRYPTION_KEY) {
  console.error('Source path, DATABASE_URL, and APP_ENCRYPTION_KEY are required.'); process.exit(1);
}
const client = new Client({ connectionString: process.env.DATABASE_URL });
try {
  await client.connect();
  const schema=(await client.query("SELECT to_regclass('public.app_schema_meta') AS present")).rows[0].present;
  if(schema){
    const owner=(await client.query("SELECT u.id AS user_id,w.id AS workspace_id FROM app_schema_meta m JOIN app_users u ON u.id=m.value::uuid JOIN app_workspaces w ON w.owner_user_id=u.id WHERE m.key='legacy_owner'")).rows[0];
    if(!owner)throw new Error('Pemilik ruang kerja migrasi tidak ditemukan.');
    await client.query("SELECT set_config('suji.user_id',$1,false),set_config('suji.workspace_id',$2,false)",[owner.user_id,owner.workspace_id]);
  }
  const manifest = await migrateDesktop(source, process.env.APP_ENCRYPTION_KEY, { query: (sql, values) => client.query(sql, values) });
  console.log(JSON.stringify({ migrated: true, ...manifest }));
} catch (error: any) {
  console.error(`Migration failed (${error.code || error.name || 'unknown'}). Target data was not overwritten. Check source/key pairing and target permissions.`);
  process.exitCode = 1;
} finally { await client.end(); }
