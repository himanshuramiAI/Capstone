// The four mock bank services (T24 INT-01, CAMS INT-02, Salesforce FSC INT-03, Verint INT-04) per
// contracts/mock-bank-apis.openapi.yaml. Deterministic, read-only, bound to 127.0.0.1 only.
import Fastify, { type FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Source } from '@clearview/shared';
import { BIND_HOST } from '../config/env.ts';
import { accounts, cards, crmCustomer, scriptedFault, transactions, transcript } from './fixtures.ts';
import { applyFault, headerFault, installMockMiddleware, type MockOptions } from './middleware.ts';

export type { MockOptions } from './middleware.ts';
export type MockKind = 'T24' | 'CAMS' | 'FSC' | 'VERINT';

export const MOCK_SOURCE: Readonly<Record<MockKind, Source>> = { T24: 'T24', CAMS: 'CAMS', FSC: 'CRM', VERINT: 'VERINT' };

const id = z.string().min(1).max(64);
const customerQuery = z.object({ customer_id: id }).strict();
const txQuery = z.object({ account_id: id, from: z.iso.datetime(), to: z.iso.datetime() }).strict();
const transcriptQuery = z.object({ transcript_ref: id.optional(), customer_id: id.optional() }).strict();
const asOfHeader = z.iso.datetime();

const bad = { error: 'INVALID_REQUEST' } as const;

export const buildMock = async (kind: MockKind, o: MockOptions): Promise<FastifyInstance> => {
  const app = Fastify({ logger: false });
  installMockMiddleware(app, o);
  const source = MOCK_SOURCE[kind];

  // Scripted (seeded) faults apply only when MOCK_FAULTS_ENABLED=true; a header fault wins over a scripted one.
  const faultFor = (
    req: Parameters<typeof headerFault>[0],
    key: { customerId?: string; accountId?: string; transcriptRef?: string },
  ) =>
    headerFault(req, o) ?? (o.faultsEnabled ? scriptedFault(source, key) : undefined);

  if (kind === 'T24') {
    app.get('/accounts', async (req, reply) => {
      const q = customerQuery.safeParse(req.query);
      if (!q.success) return reply.code(400).send(bad);
      if (await applyFault(faultFor(req, { customerId: q.data.customer_id }), reply, o, { accounts: [] })) return reply;
      return accounts(q.data.customer_id);
    });
    app.get('/transactions', async (req, reply) => {
      const q = txQuery.safeParse(req.query);
      const asOf = asOfHeader.safeParse(req.headers['x-as-of']);
      if (!q.success || !asOf.success) return reply.code(400).send(bad);
      const empty = { transactions: [], window_limited: false };
      if (await applyFault(faultFor(req, { accountId: q.data.account_id }), reply, o, empty)) return reply;
      return transactions(q.data.account_id, q.data.from, q.data.to, asOf.data);
    });
  } else if (kind === 'CAMS') {
    app.get('/cards', async (req, reply) => {
      const q = customerQuery.safeParse(req.query);
      if (!q.success) return reply.code(400).send(bad);
      if (await applyFault(faultFor(req, { customerId: q.data.customer_id }), reply, o, { cards: [] })) return reply;
      return cards(q.data.customer_id);
    });
  } else if (kind === 'FSC') {
    app.get('/customers', async (req, reply) => {
      const q = customerQuery.safeParse(req.query);
      if (!q.success) return reply.code(400).send(bad);
      if (await applyFault(faultFor(req, { customerId: q.data.customer_id }), reply, o, {})) return reply;
      const rec = crmCustomer(q.data.customer_id);
      return rec ?? reply.code(404).send({ error: 'NOT_FOUND' });
    });
  } else {
    app.get('/transcripts', async (req, reply) => {
      const q = transcriptQuery.safeParse(req.query);
      if (!q.success || (!q.data.transcript_ref && !q.data.customer_id)) return reply.code(400).send(bad);
      const key = {
        ...(q.data.transcript_ref ? { transcriptRef: q.data.transcript_ref } : {}),
        ...(q.data.customer_id ? { customerId: q.data.customer_id } : {}),
      };
      if (await applyFault(faultFor(req, key), reply, o, {})) return reply;
      const rec = transcript(q.data.transcript_ref, q.data.customer_id);
      return rec ?? reply.code(404).send({ error: 'NOT_FOUND' });
    });
  }

  await app.ready();
  return app;
};

export interface MockPorts {
  T24: number;
  CAMS: number;
  FSC: number;
  VERINT: number;
}

export const startMocks = async (ports: MockPorts, o: MockOptions): Promise<{ close: () => Promise<void> }> => {
  const apps: FastifyInstance[] = [];
  for (const kind of ['T24', 'CAMS', 'FSC', 'VERINT'] as const) {
    const app = await buildMock(kind, o);
    await app.listen({ host: BIND_HOST, port: ports[kind] });
    apps.push(app);
  }
  return { close: async () => void (await Promise.all(apps.map((a) => a.close()))) };
};
