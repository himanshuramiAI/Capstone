// Shared mock middleware: bearer token, X-As-Of, deterministic latency and fault injection.
import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { FaultKind } from '@clearview/db/fixtures';
import { tokenMatches, bearerFrom } from '../mcp/common.ts';

export interface MockOptions {
  token: string;
  faultsEnabled: boolean;
  latencyMinMs: number;
  latencyMaxMs: number;
  /** How long a `timeout` fault stalls before failing. Real runs use a value above the 5 s call timeout. */
  timeoutFaultMs: number;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Deterministic per key: the same customer always sees the same latency. 0 when min and max are 0. */
export const latencyFor = (key: string, minMs: number, maxMs: number): number => {
  if (maxMs <= 0) return 0;
  const lo = Math.min(minMs, maxMs);
  const span = Math.max(minMs, maxMs) - lo;
  if (span === 0) return lo;
  const h = createHash('sha256').update(`latency|${key}`).digest().readUInt32BE(0);
  return lo + (h % (span + 1));
};

export const requestKey = (req: FastifyRequest): string => {
  const q = req.query as Record<string, string | undefined>;
  return q.customer_id ?? q.account_id ?? q.transcript_ref ?? 'none';
};

export const headerFault = (req: FastifyRequest, o: MockOptions): FaultKind | undefined => {
  if (!o.faultsEnabled) return undefined;
  const v = req.headers['x-mock-fault'];
  return v === 'unavailable' || v === 'empty' || v === 'timeout' ? v : undefined;
};

export const installMockMiddleware = (app: FastifyInstance, o: MockOptions): void => {
  app.addHook('onRequest', async (req: FastifyRequest, reply: FastifyReply) => {
    if (!tokenMatches(bearerFrom(req.headers.authorization), o.token)) {
      return reply.code(401).send({ error: 'UNAUTHENTICATED' });
    }
    return undefined;
  });
  app.addHook('preHandler', async (req: FastifyRequest) => {
    const ms = latencyFor(requestKey(req), o.latencyMinMs, o.latencyMaxMs);
    if (ms > 0) await sleep(ms);
  });
};

/** Applies a fault. Returns true when the response has been sent. `emptyBody` is what an empty source returns. */
export const applyFault = async (
  fault: FaultKind | undefined,
  reply: FastifyReply,
  o: MockOptions,
  emptyBody: unknown,
): Promise<boolean> => {
  if (fault === undefined) return false;
  if (fault === 'unavailable') {
    await reply.code(503).send({ error: 'SOURCE_UNAVAILABLE' });
    return true;
  }
  if (fault === 'empty') {
    await reply.code(200).send(emptyBody);
    return true;
  }
  await sleep(o.timeoutFaultMs);
  await reply.code(504).send({ error: 'SOURCE_TIMEOUT' });
  return true;
};
