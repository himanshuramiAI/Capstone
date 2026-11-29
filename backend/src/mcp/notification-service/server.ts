// MCP-T03 notification-service. Simulated dispatch: nothing leaves the host and `simulated` is always true.
import { createHash } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Clock } from '@clearview/shared';
import type { SqlExecutor } from '../../persistence/sql.ts';
import { asText, callerAllowed, denied, hostMcp, tokenMatches, withTimeout, type McpStatus, type StartedMcp } from '../common.ts';

export interface NotificationDeps {
  /** Connected as `app_rw` (notifications are written through the application role). */
  sql: SqlExecutor;
  serviceToken: string;
  /** NOTIFY_FAILURE_RATE in 0..1. The decision is a deterministic function of the idempotency key. */
  failureRate: number;
  clock: Clock;
}

type Out = { status: McpStatus | 'SIMULATED_SENT' | 'FAILED' | 'SUPPRESSED_DUPLICATE' } & Record<string, unknown>;

const CHANNELS = ['EMAIL', 'SMS', 'PUSH'] as const;
type NotifyChannel = (typeof CHANNELS)[number];

const requestSchema = z
  .object({
    complaint_id: z.string().min(1).max(64),
    template: z.enum(['LETTER_DISPATCH', 'DEADLINE_ALERT', 'P1_ASSIGNMENT', 'REVIEWER_ASSIGNMENT']),
    channel: z.enum(CHANNELS),
    recipient_ref: z.string().min(1).max(128),
    letter_id: z.string().min(1).max(64).optional(),
    idempotency_key: z.string().min(1).max(200),
    priority: z.enum(['P1', 'P2', 'P3']),
    caller_id: z.string(),
  })
  .strict()
  .refine((v) => v.template !== 'LETTER_DISPATCH' || v.letter_id !== undefined);

const unit = (key: string): number => createHash('sha256').update(`notify|${key}`).digest().readUInt32BE(0) / 4294967296;

export const notificationHandlers = (deps: NotificationDeps) => ({
  async send_notification(bearer: string | undefined, args: unknown): Promise<Out> {
    const caller = typeof args === 'object' && args !== null ? (args as Record<string, unknown>).caller_id : undefined;
    if (!tokenMatches(bearer, deps.serviceToken) || !callerAllowed(caller, ['ORC-01'], true)) return denied();
    const parsed = requestSchema.safeParse(args);
    if (!parsed.success) return { status: 'INVALID_REQUEST' };
    const r = parsed.data;
    const sent_at = deps.clock.now().toISOString();
    const notification_id = `NTF-${createHash('sha256').update(r.idempotency_key).digest('hex').slice(0, 16)}`;

    try {
      return await withTimeout(
        (async (): Promise<Out> => {
          const dup = await deps.sql.query('SELECT notification_id FROM notifications WHERE idempotency_key = $1', [r.idempotency_key]);
          if (dup.length > 0) return { status: 'SUPPRESSED_DUPLICATE', notification_id: (dup[0] as { notification_id: string }).notification_id, simulated: true };

          if (unit(r.idempotency_key) < deps.failureRate) return { status: 'FAILED', notification_id, simulated: true };

          let channel: NotifyChannel = r.channel;
          if (channel === 'PUSH' && (await hasVuln12(deps.sql, r.complaint_id))) {
            const pref = await deps.sql.query<{ preferred_channel: string }>(
              `SELECT cu.preferred_channel FROM complaints c JOIN customers cu USING (customer_id) WHERE c.complaint_id = $1`,
              [r.complaint_id],
            );
            const p = pref[0]?.preferred_channel;
            channel = p === 'SMS' || p === 'EMAIL' ? p : 'EMAIL';
          }

          const inserted = await deps.sql.query(
            `INSERT INTO notifications(notification_id, complaint_id, template, channel, recipient_ref, letter_id, idempotency_key, status, simulated, sent_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,'SIMULATED_SENT',true,$8) ON CONFLICT (idempotency_key) DO NOTHING RETURNING notification_id`,
            [notification_id, r.complaint_id, r.template, channel, r.recipient_ref, r.letter_id ?? null, r.idempotency_key, sent_at],
          );
          if (inserted.length === 0) return { status: 'SUPPRESSED_DUPLICATE', notification_id, simulated: true };
          return { status: 'SIMULATED_SENT', notification_id, simulated: true, sent_at, channel_used: channel };
        })(),
      );
    } catch {
      return { status: 'UNAVAILABLE' };
    }
  },
});

/** VULN-12 (no digital channel) from the CRM flags or an applied marker on the complaint. */
const hasVuln12 = async (sql: SqlExecutor, complaintId: string): Promise<boolean> => {
  const rows = await sql.query<{ hit: boolean }>(
    `SELECT (
        EXISTS (SELECT 1 FROM complaints c JOIN customers cu USING (customer_id) WHERE c.complaint_id = $1 AND 'VULN-12' = ANY(cu.crm_vulnerability_flags))
        OR EXISTS (SELECT 1 FROM complaint_markers m WHERE m.complaint_id = $1 AND m.marker_id = 'VULN-12' AND m.confidence >= 0.5)
      ) AS hit`,
    [complaintId],
  );
  return rows[0]?.hit === true;
};

const anyArgs = z.record(z.string(), z.unknown());

export const buildNotificationServer = (deps: NotificationDeps, bearer: string | undefined): McpServer => {
  const h = notificationHandlers(deps);
  const server = new McpServer({ name: 'notification-service', version: '0.1.0' });
  server.registerTool(
    'send_notification',
    { description: 'Simulated notification dispatch with idempotency and VULN-12 push suppression.', inputSchema: anyArgs },
    async (args) => asText(await h.send_notification(bearer, args)),
  );
  return server;
};

export const startNotificationServer = (deps: NotificationDeps & { port: number }): Promise<StartedMcp> =>
  hostMcp(deps.port, (bearer) => buildNotificationServer(deps, bearer));
