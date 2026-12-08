import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { getPostgresPool } from './postgres.ts';
import { workspaceDatabase } from './workspaceContext.ts';
import { migrateWorkspaces } from './workspaceMigration.ts';
import { migrateGoogleAccounts } from './googleAccounts.ts';
import type { GradingRecord, GradingSummary } from '../types/grading.ts';
import { gradingSummary } from '../utils/grading.ts';
import type { GatewayVault } from '../types/aiGateway.ts';
import { DASHBOARD_METADATA_FIELDS, type DashboardMetadata } from '../types/gradingDashboard.ts';

const require = createRequire(import.meta.url);
type LocalDatabase = InstanceType<typeof Database>;

let sqlite: LocalDatabase | undefined;

function isLocalMode(): boolean {
  return process.env.APP_LOCAL_MODE === 'true';
}

function getPool() { return workspaceDatabase; }

function getLocalDatabase(): LocalDatabase {
  if (sqlite) return sqlite;
  const dataDirectory = process.env.APP_DATA_DIR;
  if (!dataDirectory) {
    throw new Error('APP_DATA_DIR wajib dikonfigurasi untuk database lokal.');
  }
  fs.mkdirSync(dataDirectory, { recursive: true });
  const SQLiteDatabase = require('better-sqlite3') as typeof Database;
  sqlite = new SQLiteDatabase(path.join(dataDirectory, 'suji.sqlite'));
  sqlite.pragma('journal_mode = WAL');
  return sqlite;
}

function getEncryptionKey(): Buffer {
  const key = process.env.APP_ENCRYPTION_KEY;
  if (!key || !/^[a-f0-9]{64}$/i.test(key)) {
    throw new Error('APP_ENCRYPTION_KEY wajib berisi 64 karakter hexadecimal (32 byte).');
  }
  return Buffer.from(key, 'hex');
}

export interface EncryptedSecret {
  iv: string;
  authTag: string;
  ciphertext: string;
}

export function encryptSecret(value: string): EncryptedSecret {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return {
    iv: iv.toString('hex'),
    authTag: cipher.getAuthTag().toString('hex'),
    ciphertext: ciphertext.toString('hex'),
  };
}

export function decryptSecret(encrypted: EncryptedSecret): string {
  const decipher = createDecipheriv(
    'aes-256-gcm',
    getEncryptionKey(),
    Buffer.from(encrypted.iv, 'hex')
  );
  decipher.setAuthTag(Buffer.from(encrypted.authTag, 'hex'));
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted.ciphertext, 'hex')),
    decipher.final(),
  ]).toString('utf8');
}

function protectState(state: Record<string, any>): Record<string, any> {
  const protectedState = structuredClone(state);
  const gateway = protectedState.aiGatewayConfig;
  if (gateway?.apiKey) {
    protectedState.aiGatewayConfig = {
      baseUrl: gateway.baseUrl,
      model: gateway.model,
      ...(gateway.visionModel ? { visionModel: gateway.visionModel } : {}),
      encryptedApiKey: encryptSecret(gateway.apiKey),
    };
  }
  return protectedState;
}

function revealState(state: Record<string, any>): Record<string, any> {
  const revealedState = structuredClone(state);
  const encrypted = revealedState.aiGatewayConfig?.encryptedApiKey;
  if (encrypted) {
    revealedState.aiGatewayConfig = {
      baseUrl: revealedState.aiGatewayConfig.baseUrl,
      model: revealedState.aiGatewayConfig.model,
      ...(revealedState.aiGatewayConfig.visionModel ? { visionModel: revealedState.aiGatewayConfig.visionModel } : {}),
      apiKey: decryptSecret(encrypted),
    };
  }
  return revealedState;
}

export async function initializeDatabase(): Promise<void> {
  if (isLocalMode()) {
    getLocalDatabase().exec(`CREATE TABLE IF NOT EXISTS ai_gateway_vault (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL, data TEXT NOT NULL)`);
    getLocalDatabase().exec(`
      CREATE TABLE IF NOT EXISTS app_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        state TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    getLocalDatabase().exec(`CREATE TABLE IF NOT EXISTS grading_records (
      id TEXT PRIMARY KEY, exam_id TEXT NOT NULL, data TEXT NOT NULL, summary TEXT NOT NULL,
      version INTEGER NOT NULL, updated_at TEXT NOT NULL
    ); CREATE INDEX IF NOT EXISTS grading_exam_idx ON grading_records(exam_id, updated_at);`);
    return;
  }

  if (process.env.APP_DATABASE_MIGRATE === 'false') {
    for (const table of ['app_state', 'ai_gateway_vault', 'grading_records', 'app_users', 'app_workspaces', 'app_sessions']) {
      await getPostgresPool().query(`SELECT 1 FROM ${table} LIMIT 0`);
    }
    const version=await getPostgresPool().query("SELECT value FROM app_schema_meta WHERE key='workspaces_v1'");
    if(version.rows[0]?.value!=='1') throw new Error('Migrasi ruang kerja belum selesai.');
    return;
  }
  await getPostgresPool().query(`CREATE TABLE IF NOT EXISTS ai_gateway_vault (id SMALLINT PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL, data JSONB NOT NULL)`);
  await getPostgresPool().query(`
    CREATE TABLE IF NOT EXISTS app_state (
      id SMALLINT PRIMARY KEY CHECK (id = 1),
      state JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await getPostgresPool().query(`CREATE TABLE IF NOT EXISTS grading_records (
    id TEXT PRIMARY KEY, exam_id TEXT NOT NULL, data JSONB NOT NULL, summary JSONB NOT NULL,
    version INTEGER NOT NULL, updated_at TIMESTAMPTZ NOT NULL
  ); CREATE INDEX IF NOT EXISTS grading_exam_idx ON grading_records(exam_id, updated_at);`);
  await migrateWorkspaces(getPostgresPool());
  await migrateGoogleAccounts(getPostgresPool());
}

/** Refuse to serve web traffic if a deployment accidentally uses a migration/owner role. */
export async function verifyWorkspaceRuntime():Promise<void> {
  const pool=getPostgresPool();
  const role=(await pool.query('SELECT rolsuper,rolbypassrls,rolcreaterole,rolcreatedb FROM pg_roles WHERE rolname=current_user')).rows[0];
  if(!role||role.rolsuper||role.rolbypassrls||role.rolcreaterole||role.rolcreatedb)throw new Error('Runtime web wajib memakai akun database terbatas, bukan akun migrasi.');
  const tables=(await pool.query("SELECT c.relrowsecurity,c.relforcerowsecurity,pg_has_role(current_user,c.relowner,'MEMBER') AS owner_role FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('app_state','ai_gateway_vault','grading_records') AND c.relkind='r'")).rows;
  if(tables.length!==3||tables.some(table=>!table.relrowsecurity||!table.relforcerowsecurity||table.owner_role))throw new Error('Isolasi RLS wajib aktif dan runtime tidak boleh menjadi pemilik tabel.');
}

export async function listGradingRecords(examId: string, offset = 0): Promise<{ records: GradingSummary[]; hasMore: boolean }> {
  if (isLocalMode()) {
    const rows = getLocalDatabase().prepare('SELECT summary FROM grading_records WHERE exam_id = ? ORDER BY updated_at DESC, id DESC LIMIT 101 OFFSET ?').all(examId, offset) as { summary: string }[];
    return { records: rows.slice(0, 100).map((row) => JSON.parse(row.summary)), hasMore: rows.length > 100 };
  }
  const result = await getPool().query<{ summary: GradingSummary }>('SELECT summary FROM grading_records WHERE exam_id = $1 ORDER BY updated_at DESC, id DESC LIMIT 101 OFFSET $2', [examId, offset]);
  return { records: result.rows.slice(0, 100).map((row) => row.summary), hasMore: result.rows.length > 100 };
}

export async function loadGradingRecord(id: string): Promise<GradingRecord | null> {
  if (isLocalMode()) {
    const row = getLocalDatabase().prepare('SELECT data FROM grading_records WHERE id = ?').get(id) as { data: string } | undefined;
    return row ? JSON.parse(row.data) : null;
  }
  const result = await getPool().query<{ data: GradingRecord }>('SELECT data FROM grading_records WHERE id = $1', [id]);
  return result.rows[0]?.data || null;
}

/** Read-only projections: dashboard queries never load page images into application memory. */
export async function listGradingDashboardExams(): Promise<import('../types/gradingDashboard.ts').GradingDashboardExam[]> {
  const rows = isLocalMode()
    ? getLocalDatabase().prepare(`SELECT exam_id, json_extract(summary, '$.examTitle') AS title, COUNT(*) AS records, MAX(updated_at) AS updated_at FROM grading_records GROUP BY exam_id, json_extract(summary, '$.examTitle') ORDER BY MAX(updated_at) DESC`).all() as any[]
    : (await getPool().query(`SELECT exam_id, summary->>'examTitle' AS title, COUNT(*) AS records, MAX(updated_at) AS updated_at FROM grading_records GROUP BY exam_id, summary->>'examTitle' ORDER BY MAX(updated_at) DESC`)).rows;
  const exams = new Map<string, import('../types/gradingDashboard.ts').GradingDashboardExam>();
  for (const row of rows) {
    const current = exams.get(row.exam_id);
    if (current) current.records += Number(row.records);
    else exams.set(row.exam_id, { id: row.exam_id, title: row.title || 'Naskah tanpa judul', records: Number(row.records), updatedAt: new Date(row.updated_at).toISOString() });
  }
  return [...exams.values()];
}
export interface GradingDashboardSource {
  summary: GradingSummary;
  questions: GradingRecord['questions'];
  items: GradingRecord['items'];
  weights: GradingRecord['weights'];
  metadata?: Partial<DashboardMetadata>;
}
export async function loadGradingDashboardSource(examId?: string): Promise<GradingDashboardSource[]> {
  if (isLocalMode()) {
    const metadataSql = DASHBOARD_METADATA_FIELDS.map((field) => `'${field}', json_extract(data, '$.${field}')`).join(', ');
    const rows = getLocalDatabase().prepare(`SELECT summary, json_extract(data, '$.questions') AS questions, json_extract(data, '$.items') AS items, json_extract(data, '$.weights') AS weights, json_object(${metadataSql}) AS metadata FROM grading_records ${examId === undefined ? '' : 'WHERE exam_id = ?'} ORDER BY updated_at DESC, id DESC`).all(...(examId === undefined ? [] : [examId])) as any[];
    return rows.map((row) => ({ summary: JSON.parse(row.summary), questions: JSON.parse(row.questions), items: JSON.parse(row.items), weights: JSON.parse(row.weights), metadata: JSON.parse(row.metadata) }));
  }
  const metadataSql = DASHBOARD_METADATA_FIELDS.map((field) => `'${field}', data->>'${field}'`).join(', ');
  return (await getPool().query<GradingDashboardSource>(`SELECT summary, data->'questions' AS questions, data->'items' AS items, data->'weights' AS weights, jsonb_build_object(${metadataSql}) AS metadata FROM grading_records ${examId === undefined ? '' : 'WHERE exam_id = $1'} ORDER BY updated_at DESC, id DESC`, examId === undefined ? [] : [examId])).rows;
}

/** Return false on a stale edit rather than overwriting another review. */
export async function saveGradingRecord(record: GradingRecord, expectedVersion?: number): Promise<boolean> {
  const data = JSON.stringify(record);
  const summary = JSON.stringify(gradingSummary(record));
  if (isLocalMode()) {
    if (expectedVersion !== undefined) {
      return getLocalDatabase().prepare('UPDATE grading_records SET data = ?, summary = ?, version = ?, updated_at = ? WHERE id = ? AND version = ?')
        .run(data, summary, record.version, record.updatedAt, record.id, expectedVersion).changes === 1;
    }
    return getLocalDatabase().prepare('INSERT OR IGNORE INTO grading_records (id, exam_id, data, summary, version, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(record.id, record.examId, data, summary, record.version, record.updatedAt).changes === 1;
  }
  if (expectedVersion !== undefined) {
    const result = await getPool().query('UPDATE grading_records SET data = $1::jsonb, summary = $2::jsonb, version = $3, updated_at = $4 WHERE id = $5 AND version = $6', [data, summary, record.version, record.updatedAt, record.id, expectedVersion]);
    return result.rowCount === 1;
  }
  const result = await getPool().query('INSERT INTO grading_records (id, exam_id, data, summary, version, updated_at) VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6) ON CONFLICT DO NOTHING', [record.id, record.examId, data, summary, record.version, record.updatedAt]);
  return result.rowCount === 1;
}

export async function deleteGradingRecord(id: string, version: number): Promise<boolean> {
  if (isLocalMode()) return getLocalDatabase().prepare('DELETE FROM grading_records WHERE id = ? AND version = ?').run(id, version).changes === 1;
  const result = await getPool().query('DELETE FROM grading_records WHERE id = $1 AND version = $2', [id, version]);
  return result.rowCount === 1;
}

export async function loadAppState(): Promise<Record<string, any> | null> {
  if (isLocalMode()) {
    const row = getLocalDatabase()
      .prepare<[number], { state: string }>('SELECT state FROM app_state WHERE id = ?')
      .get(1);
    return row ? revealState(JSON.parse(row.state)) : null;
  }

  const result = await getPool().query<{ state: Record<string, any> }>(
    'SELECT state FROM app_state WHERE id = 1'
  );
  return result.rows[0] ? revealState(result.rows[0].state) : null;
}

export async function saveAppState(state: Record<string, any>): Promise<void> {
  const protectedState = protectState(state);
  if (isLocalMode()) {
    getLocalDatabase()
      .prepare('INSERT INTO app_state (id, state, updated_at) VALUES (1, ?, CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET state = excluded.state, updated_at = CURRENT_TIMESTAMP')
      .run(JSON.stringify(protectedState));
    return;
  }

  await getPool().query(
    `INSERT INTO app_state (id, state, updated_at)
     VALUES (1, $1::jsonb, NOW())
     ON CONFLICT (workspace_id,id) DO UPDATE SET state = EXCLUDED.state, updated_at = NOW()`,
    [JSON.stringify(protectedState)]
  );
}

export function closeDatabase(): void {
  sqlite?.close();
  sqlite = undefined;
}

export async function loadGatewayVault(): Promise<GatewayVault> {
  const row = isLocalMode()
    ? getLocalDatabase().prepare('SELECT data FROM ai_gateway_vault WHERE id = 1').get() as { data: string } | undefined
    : (await getPool().query('SELECT data FROM ai_gateway_vault WHERE id = 1')).rows[0];
  if (!row) return { version: 0, activeId: null, profiles: [] };
  const data = typeof row.data === 'string' ? JSON.parse(row.data) : row.data;
  return { ...data, profiles: data.profiles.map(({ encryptedApiKey, ...profile }: any) => ({ ...profile, apiKey: decryptSecret(encryptedApiKey) })) };
}

export async function saveGatewayVault(vault: GatewayVault, expectedVersion: number): Promise<boolean> {
  const data = JSON.stringify({ ...vault, profiles: vault.profiles.map(({ apiKey, ...profile }) => ({ ...profile, encryptedApiKey: encryptSecret(apiKey) })) });
  if (isLocalMode()) {
    const result = expectedVersion === 0
      ? getLocalDatabase().prepare('INSERT INTO ai_gateway_vault (id, version, data) VALUES (1, ?, ?) ON CONFLICT(id) DO NOTHING').run(vault.version, data)
      : getLocalDatabase().prepare('UPDATE ai_gateway_vault SET version = ?, data = ? WHERE id = 1 AND version = ?').run(vault.version, data, expectedVersion);
    return result.changes === 1;
  }
  const result = expectedVersion === 0
    ? await getPool().query('INSERT INTO ai_gateway_vault (id, version, data) VALUES (1, $1, $2::jsonb) ON CONFLICT(workspace_id,id) DO NOTHING', [vault.version, data])
    : await getPool().query('UPDATE ai_gateway_vault SET version = $1, data = $2::jsonb WHERE id = 1 AND version = $3', [vault.version, data, expectedVersion]);
  return result.rowCount === 1;
}
