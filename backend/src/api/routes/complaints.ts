// Intake and case-detail routes (T067, T079, T087). Errors are generic codes; detail goes to structured logs only.
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CHANNELS, isTerminal } from '@clearview/shared';
import { customerExists, getComplaint, insertComplaint } from '../../persistence/complaints.ts';
import { reassess } from '../../orchestrator/priority-service.ts';
import type { ApiDeps } from '../context.ts';
import { buildDetail } from '../detail.ts';
import { ApiError } from '../errors.ts';

const intake = z
  .object({
    customer_id: z.string().min(1).max(64),
    channel: z.enum(CHANNELS),
    raw_text: z.string().min(1).max(10_000),
    transcript_ref: z.string().min(1).max(64).optional(),
    received_at: z.iso.datetime().optional(),
  })
  .strict();

const idParam = z.object({ complaint_id: z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/) });

export const newComplaintId = (): string => `CMP-${randomUUID()}`;

export const registerComplaintRoutes = (app: FastifyInstance, api: ApiDeps): void => {
  app.post('/v1/complaints', async (req, reply) => {
    const body = intake.safeParse(req.body);
    if (!body.success) throw new ApiError(400, 'INVALID_REQUEST');
    const b = body.data;
    if (b.transcript_ref !== undefined && b.channel !== 'CALL_CENTRE') throw new ApiError(400, 'INVALID_REQUEST');
    const now = api.orch.clock.now();
    if (b.received_at !== undefined && Date.parse(b.received_at) > now.getTime()) throw new ApiError(400, 'INVALID_REQUEST');
    if (!(await customerExists(api.orch.sql, b.customer_id))) throw new ApiError(400, 'INVALID_REQUEST');

    const complaint_id = newComplaintId();
    await api.orch.sql.transaction((tx) =>
      insertComplaint(tx, {
        complaint_id,
        customer_id: b.customer_id,
        channel: b.channel,
        received_at: b.received_at ? new Date(b.received_at).toISOString() : now.toISOString(),
        raw_text: b.raw_text,
        transcript_ref: b.transcript_ref,
      }),
    );
    api.schedule(complaint_id);
    return reply.code(202).send({ complaint_id, status: 'RECEIVED' });
  });

  app.get('/v1/complaints/:complaint_id', async (req) => {
    const p = idParam.safeParse(req.params);
    if (!p.success) throw new ApiError(400, 'INVALID_REQUEST');
    const c = await getComplaint(api.orch.sql, p.data.complaint_id);
    if (!c) throw new ApiError(404, 'NOT_FOUND');
    // FR-032: every read re-evaluates the deadline. A failed audit append must not make the read fail.
    if (c.status !== 'RECEIVED' && !isTerminal(c.status)) {
      try {
        await reassess(api.orch, c.complaint_id);
      } catch (e) {
        api.orch.log?.('reassess_on_read_failed', { complaint_id: c.complaint_id, error_class: e instanceof Error ? e.name : 'ERROR' });
      }
    }
    return buildDetail(api, p.data.complaint_id, req.principal!.role);
  });
};
