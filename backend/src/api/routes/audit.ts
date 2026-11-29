// GET /v1/complaints/{id}/audit (T092): ordered events, optional event-type filter, json or csv, and whole-chain verification
// (the filter never narrows what is verified). The audit trail never contains raw_text (enforced at append).
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AUDIT_EVENT_TYPES, type ChainEvent } from '@clearview/shared';
import { getComplaint } from '../../persistence/complaints.ts';
import type { ApiDeps } from '../context.ts';
import { ApiError } from '../errors.ts';

const idParam = z.object({ complaint_id: z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/) });
const query = z
  .object({ event_type: z.enum(AUDIT_EVENT_TYPES).optional(), format: z.enum(['json', 'csv']).default('json') })
  .strict();

const HEADER = ['seq', 'event_type', 'actor_type', 'actor_id', 'actor_role', 'occurred_at', 'prev_hash', 'hash', 'payload'];

/** RFC 4180 quoting plus a guard so a spreadsheet never evaluates a cell as a formula. */
export const csvCell = (v: unknown): string => {
  let s = v === undefined || v === null ? '' : typeof v === 'string' ? v : JSON.stringify(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

export const toCsv = (events: readonly ChainEvent[]): string =>
  [
    HEADER.join(','),
    ...events.map((e) =>
      [e.seq, e.event_type, e.actor_type, e.actor_id, e.actor_role, e.occurred_at, e.prev_hash, e.hash, e.payload].map(csvCell).join(','),
    ),
  ].join('\r\n') + '\r\n';

export const registerAuditRoutes = (app: FastifyInstance, api: ApiDeps): void => {
  app.get('/v1/complaints/:complaint_id/audit', async (req, reply) => {
    const p = idParam.safeParse(req.params);
    const q = query.safeParse(req.query);
    if (!p.success || !q.success) throw new ApiError(400, 'INVALID_REQUEST');
    const id = p.data.complaint_id;
    if (!(await getComplaint(api.orch.sql, id))) throw new ApiError(404, 'NOT_FOUND');

    const all = await api.audit.events(id);
    const verification = await api.audit.verify(id);
    const events = q.data.event_type ? all.filter((e) => e.event_type === q.data.event_type) : all;

    if (q.data.format === 'csv') {
      return reply
        .header('content-type', 'text/csv; charset=utf-8')
        .header('content-disposition', `attachment; filename="${id}-audit.csv"`)
        .header('x-chain-valid', String(verification.valid))
        .header('x-events-checked', String(verification.events_checked))
        .send(toCsv(events));
    }
    return {
      events: events.map((e) => ({ event_id: `${e.complaint_id}#${e.seq}`, ...e })),
      verification,
    };
  });
};
