// Reviewer routes (T085). Role and reviewer id come only from the verified JWT. Bodies are validated with zod (allow-lists,
// no extra properties). Refusals carry only the generic code plus `required_authority`.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { DI_BANDS } from '@clearview/shared';
import {
  ReviewError,
  approve,
  editLetter,
  escalate,
  override,
  previewOverride,
  requestRetriage,
  type Reviewer,
} from '../../orchestrator/review-service.ts';
import type { ApiDeps } from '../context.ts';
import { buildDetail } from '../detail.ts';
import { ApiError } from '../errors.ts';

const idParam = z.object({ complaint_id: z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/) });
const money = z.string().regex(/^\d+\.\d{2}$/);

const overrideBody = z
  .object({
    di_band: z.enum(DI_BANDS),
    direct_loss: money,
    interest_amount: money.optional(),
    justification_note: z.string().min(20).max(2000),
  })
  .strict();
const previewBody = z.object({ di_band: z.enum(DI_BANDS), direct_loss: money, interest_amount: money.optional() }).strict();
const letterBody = z.object({ body: z.string().min(1).max(20_000) }).strict();
const retriageBody = z.object({ retriage_hint: z.string().min(1).max(2000) }).strict();
const escalateBody = z.object({ reason: z.string().min(1).max(2000) }).strict();

const reviewerOf = (req: { principal?: { sub: string; role: Reviewer['role'] } | undefined }): Reviewer => {
  const p = req.principal;
  if (!p) throw new ApiError(401, 'UNAUTHENTICATED');
  return { id: p.sub, role: p.role };
};

/** Maps a domain refusal onto the generic error body. Anything else is left to the global handler (500, no detail). */
const guard = async <T>(run: () => Promise<T>): Promise<T> => {
  try {
    return await run();
  } catch (e) {
    if (e instanceof ReviewError) throw new ApiError(e.status, e.code, e.extra);
    throw e;
  }
};

export const registerReviewRoutes = (app: FastifyInstance, api: ApiDeps): void => {
  const params = (raw: unknown): string => {
    const p = idParam.safeParse(raw);
    if (!p.success) throw new ApiError(400, 'INVALID_REQUEST');
    return p.data.complaint_id;
  };
  const parse = <T extends z.ZodType>(schema: T, raw: unknown): z.infer<T> => {
    const r = schema.safeParse(raw);
    if (!r.success) throw new ApiError(400, 'INVALID_REQUEST');
    return r.data;
  };

  app.post('/v1/reviews/:complaint_id/approve', async (req) => {
    const id = params(req.params);
    const who = reviewerOf(req);
    await guard(() => approve(api.orch, id, who));
    return buildDetail(api, id, who.role);
  });

  app.post('/v1/reviews/:complaint_id/override', async (req) => {
    const id = params(req.params);
    const body = parse(overrideBody, req.body);
    const who = reviewerOf(req);
    await guard(() => override(api.orch, id, who, body));
    return buildDetail(api, id, who.role);
  });

  app.post('/v1/reviews/:complaint_id/override/preview', async (req) => {
    const id = params(req.params);
    const body = parse(previewBody, req.body);
    reviewerOf(req);
    return guard(() => previewOverride(api.orch, id, body));
  });

  app.put('/v1/reviews/:complaint_id/letter', async (req) => {
    const id = params(req.params);
    const body = parse(letterBody, req.body);
    const who = reviewerOf(req);
    const saved = await guard(() => editLetter(api.orch, id, who, body.body));
    return saved;
  });

  app.post('/v1/reviews/:complaint_id/retriage', async (req, reply) => {
    const id = params(req.params);
    const body = parse(retriageBody, req.body);
    const who = reviewerOf(req);
    const started = await guard(() => requestRetriage(api.orch, id, who, body.retriage_hint));
    api.scheduleRetriage(id, started.retriage_hint);
    return reply.code(202).send({ complaint_id: id, status: 'RETRIAGE_REQUESTED', retriage_count: started.retriage_count });
  });

  app.post('/v1/reviews/:complaint_id/escalate', async (req) => {
    const id = params(req.params);
    const body = parse(escalateBody, req.body);
    const who = reviewerOf(req);
    await guard(() => escalate(api.orch, id, who, body.reason));
    return buildDetail(api, id, who.role);
  });
};
