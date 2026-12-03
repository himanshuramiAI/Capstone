// POST /v1/batch/run: processes seeded RECEIVED complaints with bounded concurrency. MANAGER or above.
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authorityLevel } from '@clearview/shared';
import { receivedComplaintIds } from '../../persistence/complaints.ts';
import type { ApiDeps } from '../context.ts';
import { ApiError } from '../errors.ts';

const idSchema = z.string().max(64).regex(/^[A-Za-z0-9_-]+$/);

const body = z
  .object({
    limit: z.number().int().min(1).max(300).optional(),
    concurrency: z.number().int().min(1).max(8).optional(),
    exclude: z.array(idSchema).max(100).optional(),
  })
  .strict();

export const registerBatchRoutes = (app: FastifyInstance, api: ApiDeps): void => {
  app.post('/v1/batch/run', async (req, reply) => {
    if (authorityLevel(req.principal!.role) < authorityLevel('MANAGER')) throw new ApiError(403, 'FORBIDDEN');
    const parsed = body.safeParse(req.body ?? {});
    if (!parsed.success) throw new ApiError(400, 'INVALID_REQUEST');
    const ids = await receivedComplaintIds(api.orch.sql, parsed.data.limit ?? 300, parsed.data.exclude ?? []);
    const batch_id = `BATCH-${randomUUID().slice(0, 8).toUpperCase()}`;
    void api.runBatch(ids, parsed.data.concurrency ?? 4);
    return reply.code(202).send({ batch_id, queued: ids.length });
  });
};
