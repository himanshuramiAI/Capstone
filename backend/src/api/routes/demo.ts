// POST /v1/demo/run: runs the pipeline for a small explicit set of RECEIVED complaints. MANAGER or above.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authorityLevel } from '@clearview/shared';
import { receivedFromIds } from '../../persistence/complaints.ts';
import type { ApiDeps } from '../context.ts';
import { ApiError } from '../errors.ts';

const idSchema = z
  .string()
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/);

const body = z
  .object({
    complaint_ids: z.array(idSchema).min(1).max(5),
  })
  .strict();

export const registerDemoRoutes = (app: FastifyInstance, api: ApiDeps): void => {
  app.post('/v1/demo/run', async (req, reply) => {
    if (authorityLevel(req.principal!.role) < authorityLevel('MANAGER')) throw new ApiError(403, 'FORBIDDEN');
    const parsed = body.safeParse(req.body ?? {});
    if (!parsed.success) throw new ApiError(400, 'INVALID_REQUEST');

    const requested = parsed.data.complaint_ids;
    const received = await receivedFromIds(api.orch.sql, requested);

    // All requested ids must exist and be RECEIVED; refuse the whole batch if any are not.
    if (received.length !== requested.length) throw new ApiError(422, 'COMPLAINTS_NOT_RECEIVED');

    void api.runDemo(received);
    return reply.code(202).send({ queued: received });
  });
};
