import { PGlite } from '@electric-sql/pglite';
import type { Row, SqlExecutor, Tx } from '../../src/persistence/sql.ts';
import { MIGRATION_SQL } from '../../../db/src/migration.ts';

// PGlite is one connection: SET ROLE / query / RESET ROLE must not interleave between executors.
const queues = new WeakMap<PGlite, Promise<unknown>>();
const serial = <T>(db: PGlite, fn: () => Promise<T>): Promise<T> => {
  const prev = queues.get(db) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  queues.set(
    db,
    next.catch(() => undefined),
  );
  return next;
};

/** SqlExecutor over in-process Postgres for tests. `role` switches the session role after migration. */
export const pgliteExecutor = (db: PGlite, role?: string): SqlExecutor => {
  const run = async <R>(t: { query: PGlite['query'] }, sql: string, params: unknown[]): Promise<R[]> =>
    (await t.query(sql, params)).rows as R[];
  const withRole = <T>(fn: () => Promise<T>): Promise<T> =>
    serial(db, async () => {
      if (role) await db.exec(`SET ROLE ${role}`);
      try {
        return await fn();
      } finally {
        if (role) await db.exec('RESET ROLE');
      }
    });
  return {
    query: <R = Row>(sql: string, params: unknown[] = []) => withRole(() => run<R>(db, sql, params)),
    transaction: <T>(fn: (tx: Tx) => Promise<T>) =>
      withRole(() =>
        db.transaction((t) =>
          fn({ query: <R = Row>(sql: string, params: unknown[] = []) => run<R>(t as never, sql, params) }),
        ),
      ),
    close: async () => undefined,
  };
};

export const newMigratedDb = async (): Promise<PGlite> => {
  const db = new PGlite();
  await db.exec(MIGRATION_SQL);
  await db.exec(`INSERT INTO customers VALUES ('C1','STANDARD','Synthetic','K1','EMAIL','{}','{}','{}')`);
  return db;
};
