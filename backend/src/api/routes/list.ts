// GET /v1/complaints and GET /v1/summary (T091, T092): allow-listed filters, sort fields and server-side pagination. Query
// strings are validated with a strict zod schema; unknown parameters are refused. Responses carry only a vulnerable flag and
// FCA drivers, never marker codes.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CASE_STATUSES, CHANNELS, FCA_DRIVERS, PRIORITIES, SENTIMENTS } from '@clearview/shared';
import { listComplaints, SORT_COLUMNS, type SortField } from '../../persistence/read-models.ts';
import { toSummary } from '../detail.ts';
import type { ApiDeps } from '../context.ts';
import { ApiError } from '../errors.ts';
import { buildSummary } from '../summary.ts';

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');
const SORTS = Object.keys(SORT_COLUMNS) as [SortField, ...SortField[]];

const listQuery = z
  .object({
    status: z.enum(CASE_STATUSES).optional(),
    priority: z.enum(PRIORITIES).optional(),
    channel: z.enum(CHANNELS).optional(),
    sentiment_label: z.enum(SENTIMENTS).optional(),
    vulnerable: bool.optional(),
    fca_driver: z.enum(FCA_DRIVERS).optional(),
    q: z.string().min(1).max(32).optional(),
    sort: z.enum(SORTS).default('received_at'),
    order: z.enum(['asc', 'desc']).default('desc'),
    page: z.coerce.number().int().min(1).default(1),
    page_size: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();

const period = z.object({ from: z.iso.datetime().optional(), to: z.iso.datetime().optional() }).strict();

export const registerListRoutes = (app: FastifyInstance, api: ApiDeps): void => {
  app.get('/v1/complaints', async (req) => {
    const q = listQuery.safeParse(req.query);
    if (!q.success) throw new ApiError(400, 'INVALID_REQUEST');
    const page = await listComplaints(api.orch.sql, q.data);
    const ctx = { nowIso: api.orch.clock.now().toISOString(), holidays: api.orch.agents.holidays };
    return {
      items: page.rows.map((c) => toSummary(c, page.markers.get(c.complaint_id) ?? [], ctx)),
      page: q.data.page,
      page_size: q.data.page_size,
      total: page.total,
    };
  });

  app.get('/v1/summary', async (req) => {
    const p = period.safeParse(req.query);
    if (!p.success) throw new ApiError(400, 'INVALID_REQUEST');
    return buildSummary(api, p.data.from, p.data.to);
  });
};
