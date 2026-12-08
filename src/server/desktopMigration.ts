import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createDecipheriv, createHash } from 'node:crypto';
import type Database from 'better-sqlite3';

const require = createRequire(import.meta.url);
type LocalDatabase = InstanceType<typeof Database>;
export interface MigrationTarget {
  query(sql: string, values?: any[]): Promise<{ rows: any[] }>;
}
export interface DesktopManifest { exams: number; records: number; pages: number; profiles: number; digest: string }

function canonical(value: any): any {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}
function digest(value: unknown): string { return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex'); }
function json(raw: string): any {
  try { return JSON.parse(raw); } catch { throw new Error('JSON database sumber tidak valid.'); }
}
function verifySecret(value: any, key: string): void {
  if (!value) return;
  try {
    const decipher = createDecipheriv('aes-256-gcm', Buffer.from(key, 'hex'), Buffer.from(value.iv, 'hex'));
    decipher.setAuthTag(Buffer.from(value.authTag, 'hex'));
    decipher.update(Buffer.from(value.ciphertext, 'hex')); decipher.final();
  } catch { throw new Error('Database dan kunci enkripsi sumber tidak cocok.'); }
}
function hasTable(database: LocalDatabase, table: string): boolean {
  return Boolean(database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table));
}
function openSource(source: string, key: string): LocalDatabase {
  if (!/^[a-f0-9]{64}$/i.test(key)) throw new Error('Format kunci sumber tidak valid.');
  const SQLite = require('better-sqlite3') as typeof Database;
  const database = new SQLite(source, { readonly: true, fileMustExist: true });
  try {
    if (database.pragma('quick_check', { simple: true }) !== 'ok' || !hasTable(database, 'app_state')) throw new Error('Database sumber tidak valid.');
    return database;
  } catch (error) { database.close(); throw error; }
}

/** SQLite backup captures committed WAL data without editing or truncating the source. */
export async function snapshotDesktop(source: string, keyFile: string, destination: string): Promise<DesktopManifest> {
  const key = (await fs.readFile(keyFile, 'utf8')).trim();
  const database = openSource(source, key);
  try {
    await fs.mkdir(destination, { recursive: false, mode: 0o700 });
    const snapshot = path.join(destination, 'suji.sqlite');
    await database.backup(snapshot);
    // A standalone read-only bind mount cannot create WAL sidecars. Normalize only the backup.
    const SQLite = require('better-sqlite3') as typeof Database;
    const portable = new SQLite(snapshot, { fileMustExist: true });
    try { portable.pragma('journal_mode=DELETE'); } finally { portable.close(); }
    if ((await fs.readFile(keyFile, 'utf8')).trim() !== key) throw new Error('Kunci sumber berubah saat pencadangan.');
    await fs.chmod(snapshot, 0o600);
    await fs.writeFile(path.join(destination, 'encryption.key'), key + '\n', { flag: 'wx', mode: 0o600 });
    return inspectDesktop(snapshot, key);
  } finally { database.close(); }
}

export function inspectDesktop(source: string, key: string): DesktopManifest {
  const database = openSource(source, key);
  try {
    let exams = 0, records = 0, pages = 0, profiles = 0;
    const hash = createHash('sha256');
    for (const row of database.prepare('SELECT id,state,updated_at FROM app_state ORDER BY id').iterate() as Iterable<any>) {
      const state = json(row.state); verifySecret(state.aiGatewayConfig?.encryptedApiKey, key);
      exams += Array.isArray(state.exams) ? state.exams.length : 0;
      hash.update(digest({ table: 'app_state', ...row, state }));
    }
    if (hasTable(database, 'ai_gateway_vault')) for (const row of database.prepare('SELECT id,version,data FROM ai_gateway_vault ORDER BY id').iterate() as Iterable<any>) {
      const data = json(row.data);
      if (!Array.isArray(data.profiles)) throw new Error('Profil API sumber tidak valid.');
      for (const profile of data.profiles) verifySecret(profile.encryptedApiKey, key);
      profiles += data.profiles.length; hash.update(digest({ table: 'ai_gateway_vault', ...row, data }));
    }
    if (hasTable(database, 'grading_records')) for (const row of database.prepare('SELECT * FROM grading_records ORDER BY id').iterate() as Iterable<any>) {
      const data = json(row.data), summary = json(row.summary);
      if (data.id !== row.id || data.examId !== row.exam_id || !Number.isInteger(row.version)) throw new Error('Identitas hasil penilaian sumber tidak valid.');
      records++; pages += Array.isArray(data.pages) ? data.pages.length : 0;
      hash.update(digest({ table: 'grading_records', ...row, data, summary }));
    }
    return { exams, records, pages, profiles, digest: hash.digest('hex') };
  } finally { database.close(); }
}

/** Requires an empty, pre-migrated target. Any error rolls the entire import back. */
export async function migrateDesktop(source: string, key: string, target: MigrationTarget): Promise<DesktopManifest> {
  const manifest = inspectDesktop(source, key);
  const database = openSource(source, key);
  let transaction = false;
  try {
    await target.query('BEGIN'); transaction = true;
    await target.query('LOCK TABLE app_state, ai_gateway_vault, grading_records IN EXCLUSIVE MODE');
    for (const table of ['app_state', 'ai_gateway_vault', 'grading_records']) {
      const result = await target.query(`SELECT COUNT(*) AS count FROM ${table}`);
      if (Number(result.rows[0].count) !== 0) throw new Error('Database tujuan sudah berisi data. Impor dibatalkan tanpa menimpa data.');
    }
    for (const row of database.prepare('SELECT id,state,updated_at FROM app_state ORDER BY id').iterate() as Iterable<any>) {
      const result = await target.query('INSERT INTO app_state(id,state,updated_at) VALUES($1,$2::jsonb,$3::timestamptz) RETURNING state', [row.id, row.state, row.updated_at]);
      if (digest(result.rows[0].state) !== digest(json(row.state))) throw new Error('Verifikasi data aplikasi gagal.');
    }
    if (hasTable(database, 'ai_gateway_vault')) for (const row of database.prepare('SELECT id,version,data FROM ai_gateway_vault ORDER BY id').iterate() as Iterable<any>) {
      const result = await target.query('INSERT INTO ai_gateway_vault(id,version,data) VALUES($1,$2,$3::jsonb) RETURNING data', [row.id, row.version, row.data]);
      if (digest(result.rows[0].data) !== digest(json(row.data))) throw new Error('Verifikasi profil API gagal.');
    }
    if (hasTable(database, 'grading_records')) for (const row of database.prepare('SELECT * FROM grading_records ORDER BY id').iterate() as Iterable<any>) {
      const result = await target.query('INSERT INTO grading_records(id,exam_id,data,summary,version,updated_at) VALUES($1,$2,$3::jsonb,$4::jsonb,$5,$6::timestamptz) RETURNING data,summary', [row.id,row.exam_id,row.data,row.summary,row.version,row.updated_at]);
      if (digest(result.rows[0].data) !== digest(json(row.data)) || digest(result.rows[0].summary) !== digest(json(row.summary))) throw new Error('Verifikasi penilaian gagal.');
    }
    if (inspectDesktop(source,key).digest !== manifest.digest) throw new Error('Database sumber berubah selama impor. Gunakan salinan cadangan.');
    await target.query('COMMIT'); transaction = false;
    return manifest;
  } catch (error) {
    if (transaction) await target.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { database.close(); }
}
