// T017 (integration half): audit chain over Postgres (in-process PGlite running the real migration SQL).
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { AuditStore } from '../../src/persistence/audit-store.ts';
import { newMigratedDb, pgliteExecutor } from '../helpers/pglite.ts';

let db: PGlite;
let store: AuditStore;

const ev = (complaint_id: string, i = 0) => ({
  complaint_id,
  event_type: 'AGENT_STARTED' as const,
  actor_type: 'AGENT' as const,
  actor_id: 'AGT-01',
  payload: { i },
  occurred_at: '2026-03-02T09:00:00.000Z',
});

beforeAll(async () => {
  db = await newMigratedDb();
  store = new AuditStore(pgliteExecutor(db, 'audit_writer'));
});

describe('audit chain (MCP-T04 append/verify)', () => {
  it('append returns seq, prev_hash and hash; genesis prev_hash is 64 zeros', async () => {
    const r = await store.append(ev('CMP-100001'));
    expect(r.seq).toBe(1);
    expect(r.prev_hash).toBe('0'.repeat(64));
    expect(r.hash).toMatch(/^[0-9a-f]{64}$/);
    const r2 = await store.append(ev('CMP-100001', 1));
    expect(r2.seq).toBe(2);
    expect(r2.prev_hash).toBe(r.hash);
  });

  it('50 concurrent appends for one complaint give a gap-free seq and a valid chain', async () => {
    const results = await Promise.all(Array.from({ length: 50 }, (_, i) => store.append(ev('CMP-100002', i))));
    expect(results.map((r) => r.seq).sort((a, b) => a - b)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
    expect(await store.verify('CMP-100002')).toEqual({ valid: true, events_checked: 50 });
  });

  it('rejects a payload containing raw_text, at any depth', async () => {
    await expect(store.append({ ...ev('CMP-100003'), payload: { raw_text: 'x' } })).rejects.toThrow(/raw_text/);
    await expect(store.append({ ...ev('CMP-100003'), payload: { a: [{ raw_text: 'x' }] } })).rejects.toThrow(/raw_text/);
    expect(await store.verify('CMP-100003')).toEqual({ valid: true, events_checked: 0 });
  });

  describe('tamper detection through a superuser connection', () => {
    const seed = async (id: string) => {
      for (let i = 0; i < 5; i++) await store.append(ev(id, i));
    };
    const tamper = async (sql: string) => {
      await db.exec('ALTER TABLE audit_logs DISABLE TRIGGER USER');
      try {
        await db.exec(sql);
      } finally {
        await db.exec('ALTER TABLE audit_logs ENABLE TRIGGER USER');
      }
    };

    it('an altered row is reported with first_broken_seq', async () => {
      await seed('CMP-100004');
      await tamper(`UPDATE audit_logs SET payload = '{"i":99}' WHERE complaint_id='CMP-100004' AND seq=3`);
      expect(await store.verify('CMP-100004')).toMatchObject({ valid: false, first_broken_seq: 3 });
    });

    it('a deleted row is reported', async () => {
      await seed('CMP-100005');
      await tamper(`DELETE FROM audit_logs WHERE complaint_id='CMP-100005' AND seq=2`);
      expect(await store.verify('CMP-100005')).toMatchObject({ valid: false, first_broken_seq: 3 });
    });

    it('reordered rows are reported', async () => {
      await seed('CMP-100006');
      // UNIQUE (complaint_id, seq) blocks a one-statement swap, so a superuser swaps via a temporary value.
      await tamper(`UPDATE audit_logs SET seq = 99 WHERE complaint_id='CMP-100006' AND seq = 2;
                    UPDATE audit_logs SET seq = 2  WHERE complaint_id='CMP-100006' AND seq = 3;
                    UPDATE audit_logs SET seq = 3  WHERE complaint_id='CMP-100006' AND seq = 99;`);
      expect((await store.verify('CMP-100006')).valid).toBe(false);
    });
  });

  it('direct UPDATE or DELETE by the application role is rejected', async () => {
    const app = pgliteExecutor(db, 'app_rw');
    await expect(app.query(`UPDATE audit_logs SET actor_id = 'x'`)).rejects.toThrow(/permission denied/i);
    await expect(app.query('DELETE FROM audit_logs')).rejects.toThrow(/permission denied/i);
  });
});
