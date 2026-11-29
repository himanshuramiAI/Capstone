import type { SqlExecutor } from './sql.ts';

/** Readiness: the database answers a trivial query within the timeout. Never throws. */
export const databaseReady = async (sql: SqlExecutor, timeoutMs = 2000): Promise<boolean> => {
  try {
    const rows = await Promise.race([
      sql.query<{ ok: number }>('SELECT 1 AS ok'),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs)),
    ]);
    return rows[0]?.ok === 1;
  } catch {
    return false;
  }
};
