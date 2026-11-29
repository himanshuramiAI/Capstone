// T045 (part 2): MCP-T03 notification-service (simulated dispatch).
import { beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { FixedClock } from '@clearview/shared';
import { notificationHandlers } from '../../src/mcp/notification-service/server.ts';
import { newMigratedDb, pgliteExecutor } from '../helpers/pglite.ts';

const TOKEN = 'mcp-service-token-0123456789';
let db: PGlite;

const handlers = (failureRate = 0) =>
  notificationHandlers({ sql: pgliteExecutor(db, 'app_rw'), serviceToken: TOKEN, failureRate, clock: new FixedClock('2026-03-02T09:00:00Z') });

const send = (h: ReturnType<typeof handlers>, over: Record<string, unknown> = {}, bearer: string | null = TOKEN) =>
  h.send_notification(bearer ?? undefined, {
    complaint_id: 'CMP-000010',
    template: 'LETTER_DISPATCH',
    channel: 'EMAIL',
    recipient_ref: 'REF-1',
    letter_id: 'LET-1',
    idempotency_key: 'CMP-000010:LET-1:1',
    priority: 'P3',
    caller_id: 'ORC-01',
    ...over,
  });

const count = async () => ((await db.query('SELECT count(*)::int AS n FROM notifications')).rows[0] as { n: number }).n;

beforeAll(async () => {
  db = await newMigratedDb();
  await db.exec(`
    INSERT INTO customers VALUES ('CV12','STANDARD','Syn','K1','PUSH','{VULN-12}','{}','{}'),
                                 ('CV12S','STANDARD','Syn','K1','SMS','{VULN-12}','{}','{}'),
                                 ('CPUSH','STANDARD','Syn','K1','PUSH','{}','{}','{}');
    INSERT INTO complaints(complaint_id, customer_id, channel, received_at, raw_text) VALUES
      ('CMP-000010','C1','EMAIL','2026-03-02T08:00:00Z','x'), ('CMP-000011','CV12','EMAIL','2026-03-02T08:00:00Z','x'),
      ('CMP-000012','CV12S','EMAIL','2026-03-02T08:00:00Z','x'), ('CMP-000013','CPUSH','EMAIL','2026-03-02T08:00:00Z','x');`);
});

describe('MCP-T03 contract', () => {
  it('sends once and always records simulated true', async () => {
    const r = await send(handlers());
    expect(r).toMatchObject({ status: 'SIMULATED_SENT', simulated: true, channel_used: 'EMAIL', sent_at: '2026-03-02T09:00:00.000Z' });
    expect(r.notification_id).toBeTruthy();
    const row = (await db.query('SELECT simulated FROM notifications')).rows[0] as { simulated: boolean };
    expect(row.simulated).toBe(true);
  });

  it('a duplicate idempotency_key returns SUPPRESSED_DUPLICATE and sends nothing', async () => {
    const before = await count();
    const r = await send(handlers());
    expect(r.status).toBe('SUPPRESSED_DUPLICATE');
    expect(await count()).toBe(before);
  });

  it('a VULN-12 customer never gets PUSH: fallback is preferred_channel, then EMAIL', async () => {
    const a = await send(handlers(), { complaint_id: 'CMP-000011', channel: 'PUSH', idempotency_key: 'k-a' });
    expect(a).toMatchObject({ status: 'SIMULATED_SENT', channel_used: 'EMAIL' });
    const b = await send(handlers(), { complaint_id: 'CMP-000012', channel: 'PUSH', idempotency_key: 'k-b' });
    expect(b).toMatchObject({ status: 'SIMULATED_SENT', channel_used: 'SMS' });
    const c = await send(handlers(), { complaint_id: 'CMP-000013', channel: 'PUSH', idempotency_key: 'k-c' });
    expect(c.channel_used).toBe('PUSH');
  });

  it('an injected failure returns FAILED and records nothing', async () => {
    const before = await count();
    const r = await send(handlers(1), { idempotency_key: 'k-fail' });
    expect(r.status).toBe('FAILED');
    expect(await count()).toBe(before);
  });

  it('is DENIED without the token or an allowed caller; INVALID_REQUEST for bad input', async () => {
    expect((await send(handlers(), {}, null)).status).toBe('DENIED');
    expect((await send(handlers(), { caller_id: 'AGT-02' })).status).toBe('DENIED');
    expect((await send(handlers(), { caller_id: undefined })).status).toBe('DENIED');
    expect((await send(handlers(), { channel: 'FAX', idempotency_key: 'k-x' })).status).toBe('INVALID_REQUEST');
    expect((await send(handlers(), { letter_id: undefined, idempotency_key: 'k-y' })).status).toBe('INVALID_REQUEST');
  });

  it('accepts reviewer ids as callers', async () => {
    expect((await send(handlers(), { caller_id: 'rev-teamlead-01', idempotency_key: 'k-r', template: 'DEADLINE_ALERT', letter_id: undefined })).status).toBe(
      'SIMULATED_SENT',
    );
  });
});
