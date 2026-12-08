import { Pool } from 'pg';
let pool: Pool | undefined;
export function getPostgresPool(): Pool {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL wajib dikonfigurasi.');
  return pool ||= new Pool({ connectionString: process.env.DATABASE_URL, max: 4, connectionTimeoutMillis: 10_000 });
}
export async function closePostgresPool(): Promise<void> { const current=pool; pool=undefined; await current?.end(); }
