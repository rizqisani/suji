import { AsyncLocalStorage } from 'node:async_hooks';
import type { QueryResult, QueryResultRow } from 'pg';
import { getPostgresPool } from './postgres.ts';
export interface WorkspaceContext { userId: string; workspaceId: string }
const contexts = new AsyncLocalStorage<WorkspaceContext>();
export function withWorkspace<T>(context: WorkspaceContext, action: () => T): T { return contexts.run(context, action); }
export function currentWorkspace(): WorkspaceContext {
  const context=contexts.getStore();
  if (!context) throw new Error('Konteks ruang kerja belum ditetapkan.');
  return context;
}
export const workspaceDatabase = {
  async query<T extends QueryResultRow = any>(sql: string, values?: any[]): Promise<QueryResult<T>> {
    const context=currentWorkspace();
    const client=await getPostgresPool().connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('suji.user_id',$1,true),set_config('suji.workspace_id',$2,true)", [context.userId,context.workspaceId]);
      const result=await client.query<T>(sql,values);
      await client.query('COMMIT'); return result;
    } catch(error) { await client.query('ROLLBACK').catch(()=>{}); throw error; }
    finally { client.release(); }
  },
};
