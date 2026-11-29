import pg from 'pg';

export type Row = Record<string, unknown>;

export interface Tx {
  query<R = Row>(sql: string, params?: unknown[]): Promise<R[]>;
}

export interface SqlExecutor extends Tx {
  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** Parameterised queries only (security policy §9). One executor per database role. */
export const pgExecutor = (connectionString: string): SqlExecutor => {
  const pool = new pg.Pool({ connectionString, max: 10, statement_timeout: 10_000 });
  return {
    async query<R = Row>(sql: string, params: unknown[] = []): Promise<R[]> {
      return (await pool.query(sql, params)).rows as R[];
    },
    async transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const out = await fn({
          async query<R = Row>(sql: string, params: unknown[] = []): Promise<R[]> {
            return (await client.query(sql, params)).rows as R[];
          },
        });
        await client.query('COMMIT');
        return out;
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
};

/** Postgres array literal for enum-array parameters (identifiers only: letters, digits, underscore). Works with pg and PGlite. */
export const pgEnumArray = (values: readonly string[]): string => {
  if (!values.every((v) => /^[A-Z0-9_]+$/.test(v))) throw new Error('invalid enum value');
  return `{${values.join(',')}}`;
};
