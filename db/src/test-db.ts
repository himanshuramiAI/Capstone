import { PGlite } from '@electric-sql/pglite';
import { MIGRATION_SQL } from './migration.ts';

export { MIGRATION_SQL };

/** In-process Postgres (WASM) with the real migration applied. Roles are switched with SET ROLE. */
export const createMigratedPglite = async (): Promise<PGlite> => {
  const db = new PGlite();
  await db.exec(MIGRATION_SQL);
  return db;
};
