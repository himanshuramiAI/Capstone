// T102: ground truth is readable only by eval_ro; no agent, API route or MCP query exposes it.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { createMigratedPglite } from '../src/test-db.ts';
import { seedCases } from '../src/seed.ts';
import { GOLD_CASES, HARD_STOP_CASES } from '../seed/fixtures/index.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
let db: PGlite;

const asRole = async <T>(role: string, fn: () => Promise<T>): Promise<T> => {
  await db.exec(`SET ROLE ${role}`);
  try {
    return await fn();
  } finally {
    await db.exec('RESET ROLE');
  }
};

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (n === 'node_modules' || n === '.next') return [];
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx|json|md)$/.test(n) ? [p] : [];
  });

beforeAll(async () => {
  db = await createMigratedPglite();
  await seedCases({ query: (sql, params) => db.query(sql, params) }, [...GOLD_CASES, ...HARD_STOP_CASES]);
});

describe('ground truth isolation', () => {
  it('app_rw, mcp_ro and audit_writer cannot read ground_truth.expected', async () => {
    for (const r of ['app_rw', 'mcp_ro', 'audit_writer']) {
      await asRole(r, async () => {
        await expect(db.query('SELECT * FROM ground_truth.expected'), r).rejects.toThrow(
          /permission denied/i,
        );
        await expect(db.query('SELECT 1 FROM ground_truth.expected LIMIT 1'), r).rejects.toThrow(
          /permission denied/i,
        );
      });
    }
  });

  it('eval_ro can read it and cannot write it', async () => {
    await asRole('eval_ro', async () => {
      expect((await db.query('SELECT 1 FROM ground_truth.expected')).rows).toHaveLength(12);
      await expect(db.query(`UPDATE ground_truth.expected SET legal_threat = true`)).rejects.toThrow(
        /permission denied/i,
      );
    });
  });

  it('no agent, API, MCP or frontend source references the ground_truth schema', () => {
    for (const dir of [
      'agents/src',
      'backend/src/api',
      'backend/src/mcp',
      'backend/src/orchestrator',
      'frontend/src',
    ]) {
      for (const f of files(join(ROOT, dir))) {
        expect(readFileSync(f, 'utf8'), f).not.toMatch(/ground_truth|expected_route|expected_total_redress/);
      }
    }
  });
});
