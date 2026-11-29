// T068: applies the migration (once), enables login for the four least-privilege roles, and seeds gold plus hard-stop
// cases, ground truth (separate schema) and precedents. Idempotent. Connection and passwords come from the environment only.
import pg from 'pg';
import { MIGRATION_SQL } from '../src/migration.ts';
import { allCases } from './fixtures/index.ts';
import { loadSuite } from './suite.ts';
import { seedCases } from '../src/seed.ts';

const ROLE_PASSWORD_ENV = {
  app_rw: 'APP_RW_PASSWORD',
  audit_writer: 'AUDIT_WRITER_PASSWORD',
  mcp_ro: 'MCP_RO_PASSWORD',
  eval_ro: 'EVAL_RO_PASSWORD',
} as const;

const need = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`missing environment variable ${name}`);
  return v;
};

export const runSeed = async (): Promise<void> => {
  const client = new pg.Client({ connectionString: need('MIGRATION_DATABASE_URL') });
  await client.connect();
  try {
    const applied = (await client.query<{ t: string | null }>("SELECT to_regclass('public.complaints')::text AS t")).rows[0]?.t;
    if (!applied) await client.query(MIGRATION_SQL);

    for (const [role, envName] of Object.entries(ROLE_PASSWORD_ENV)) {
      const password = need(envName);
      // format(%I, %L) quotes the identifier and the literal; no string concatenation of caller data into SQL.
      const stmt = (await client.query<{ s: string }>("SELECT format('ALTER ROLE %I WITH LOGIN PASSWORD %L', $1::text, $2::text) AS s", [role, password])).rows[0]!.s;
      await client.query(stmt);
    }

    // `--all` (npm run seed:all) seeds the full 300-case suite; the default is the gold and hard-stop cases only.
    const cases = process.argv.includes('--all') ? loadSuite() : allCases();
    await seedCases({ query: (sql, params) => client.query(sql, params) }, cases, { groundTruth: true, precedents: true });
    process.stdout.write(`${JSON.stringify({ level: 'info', event: 'seed_complete', cases: cases.length })}\n`);
  } finally {
    await client.end();
  }
};

if (process.argv[1]?.replaceAll('\\', '/').endsWith('/seed/seed-gold.ts')) {
  runSeed().catch((e: unknown) => {
    process.stderr.write(`${JSON.stringify({ level: 'fatal', event: 'seed_failed', error_class: e instanceof Error ? e.name : 'ERROR' })}\n`);
    process.exit(1);
  });
}
