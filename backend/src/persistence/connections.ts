// T029: one executor per database role, connection strings from environment variables only.
// Deviation recorded in research.md: persistence uses parameterised `pg` behind the SqlExecutor port
// (testable in-process with PGlite) rather than one Prisma client per role. Prisma remains the schema source.
import type { Env } from '../config/env.ts';
import { pgExecutor, type SqlExecutor } from './sql.ts';

export type DbRole = 'app_rw' | 'audit_writer' | 'mcp_ro' | 'eval_ro';

const URL_KEY: Readonly<Record<DbRole, keyof Env>> = {
  app_rw: 'APP_RW_DATABASE_URL',
  audit_writer: 'AUDIT_WRITER_DATABASE_URL',
  mcp_ro: 'MCP_RO_DATABASE_URL',
  eval_ro: 'EVAL_RO_DATABASE_URL',
};

export const executorForRole = (env: Env, role: DbRole): SqlExecutor => {
  const url = env[URL_KEY[role]];
  if (typeof url !== 'string' || url.length === 0) throw new Error(`missing connection string for role ${role}`);
  return pgExecutor(url);
};
