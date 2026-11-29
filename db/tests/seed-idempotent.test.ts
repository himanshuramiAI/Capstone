// T102: seeding is idempotent and deterministic (two runs give identical rows and hashes).
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createMigratedPglite } from '../src/test-db.ts';
import { seedCases } from '../src/seed.ts';
import { fullSuite } from '../seed/generator.ts';

const exec = (db: PGlite) => ({ query: (sql: string, params?: unknown[]) => db.query(sql, params) });

const digest = async (db: PGlite): Promise<Record<string, string>> => {
  const out: Record<string, string> = {};
  for (const [name, sql] of Object.entries({
    customers: 'SELECT * FROM customers ORDER BY customer_id',
    complaints:
      'SELECT complaint_id, customer_id, channel, received_at, raw_text, transcript_ref, status FROM complaints ORDER BY complaint_id',
    precedents: 'SELECT * FROM precedents ORDER BY precedent_id',
    ground_truth: 'SELECT * FROM ground_truth.expected ORDER BY complaint_id',
  })) {
    const rows = (await db.query(sql)).rows;
    out[name] = `${rows.length}:${createHash('sha256').update(JSON.stringify(rows)).digest('hex')}`;
  }
  return out;
};

describe('seed idempotence', () => {
  it('two runs on one database equal one run on a fresh database', async () => {
    const cases = fullSuite();
    const once = await createMigratedPglite();
    const twice = await createMigratedPglite();
    await seedCases(exec(once), cases, { groundTruth: true, precedents: true });
    await seedCases(exec(twice), cases, { groundTruth: true, precedents: true });
    await seedCases(exec(twice), cases, { groundTruth: true, precedents: true });
    const a = await digest(once);
    expect(await digest(twice)).toEqual(a);
    expect(a.complaints?.startsWith('300:')).toBe(true);
    expect(a.ground_truth?.startsWith('300:')).toBe(true);
    await once.close();
    await twice.close();
  }, 120_000);
});
