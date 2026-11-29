// MCP-T02 context-broker-hybrid-query (read-only). combined_score = 0.6 * vector + 0.4 * graph, half-up to 4 places,
// computed in integer ten-thousandths so identical input always gives identical scores.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { asText, callerAllowed, denied, hostMcp, tokenMatches, type McpStatus, type StartedMcp } from '../common.ts';
import {
  COLLECTIONS,
  cosineTenThousandths,
  vectorize,
  type BrokerIndex,
  type IndexedDoc,
} from './index-builder.ts';

export interface ContextBrokerDeps {
  /** Throws when the index cannot be loaded; the tool then answers UNAVAILABLE (the policy confidence cap applies). */
  getIndex: () => BrokerIndex;
  serviceToken: string;
}

type Out = { status: McpStatus } & Record<string, unknown>;

const ALLOWED_CALLERS = ['AGT-03', 'AGT-04'] as const;

const requestSchema = z
  .object({
    query_text: z.string().min(1).max(2000),
    collections: z.array(z.enum(COLLECTIONS)).min(1),
    filters: z
      .object({
        issue_category: z.string().max(64).optional(),
        disp_rule: z.string().max(32).optional(),
        marker_id: z.string().max(16).optional(),
        precedent_id: z.string().max(32).optional(),
      })
      .strict()
      .optional(),
    top_k: z.number().int().min(1).max(20).default(5),
    min_similarity: z.number().min(0).max(1).default(0.5),
    caller_id: z.string(),
    complaint_id: z.string().max(64).optional(),
  })
  .strict();

const CATEGORY_WORDS: ReadonlyArray<[string, RegExp]> = [
  ['DUPLICATE_CHARGES_FEES', /\b(duplicate|twice|overdraft|fee|fees|charge|charges)\b/i],
  ['ATM_PAYMENT_FAILURE', /\b(atm|cash machine|dispense|dispensed|payment failure)\b/i],
  ['UNAUTHORISED_TRANSACTION', /\b(unauthorised|unauthorized|fraud|did not make)\b/i],
  ['MORTGAGE_LOAN_DISPUTE', /\b(mortgage|loan)\b/i],
  ['ACCOUNT_CLOSURE_SWITCHING', /\b(closure|close the account|switch|switching)\b/i],
  ['DATA_PRIVACY', /\b(privacy|personal information|data protection)\b/i],
];

/** Graph nodes the query points at: filters, explicit ids and category or rule words in the text. */
const queryNodes = (text: string, f: { issue_category?: string; disp_rule?: string; marker_id?: string } | undefined): string[] => {
  const nodes = new Set<string>();
  if (f?.issue_category) nodes.add(`category:${f.issue_category}`);
  if (f?.disp_rule) nodes.add(`rule:${f.disp_rule}`);
  if (f?.marker_id) nodes.add(`marker:${f.marker_id}`);
  for (const [cat, re] of CATEGORY_WORDS) if (re.test(text)) nodes.add(`category:${cat}`);
  for (const m of text.matchAll(/\bDISP\s*1\.([456])\b/gi)) nodes.add(`rule:DISP_1_${m[1]}`);
  for (const m of text.matchAll(/\bVULN-(0[1-9]|1[0-3])\b/g)) nodes.add(`marker:${m[0]}`);
  return [...nodes];
};

const matches = (d: IndexedDoc, f: NonNullable<z.infer<typeof requestSchema>['filters']>): boolean => {
  if (f.precedent_id !== undefined && d.doc_id !== f.precedent_id) return false;
  if (f.issue_category !== undefined && d.attributes.issue_category !== f.issue_category) return false;
  if (f.disp_rule !== undefined && !d.nodes.includes(`rule:${f.disp_rule}`)) return false;
  if (f.marker_id !== undefined && !d.nodes.includes(`marker:${f.marker_id}`)) return false;
  return true;
};

const asScore = (tenThousandths: number): number => tenThousandths / 10000;

export const contextBrokerHandlers = (deps: ContextBrokerDeps) => ({
  async hybrid_query(bearer: string | undefined, args: unknown): Promise<Out> {
    const started = Date.now();
    const caller = typeof args === 'object' && args !== null ? (args as Record<string, unknown>).caller_id : undefined;
    if (!tokenMatches(bearer, deps.serviceToken) || !callerAllowed(caller, ALLOWED_CALLERS)) return denied();
    const parsed = requestSchema.safeParse(args);
    if (!parsed.success) return { status: 'INVALID_REQUEST' };
    const r = parsed.data;

    let index: BrokerIndex;
    try {
      index = deps.getIndex();
    } catch {
      return { status: 'UNAVAILABLE', hits: [], index_version: '', latency_ms: Date.now() - started };
    }

    const filters = r.filters ?? {};
    const q = vectorize(r.query_text);
    const nodes = queryNodes(r.query_text, filters);
    const minTenThousandths = Math.round(r.min_similarity * 10000);
    const byId = filters.precedent_id !== undefined;

    const scored = index.docs
      .filter((d) => r.collections.includes(d.collection) && matches(d, filters))
      .map((d) => {
        const v = cosineTenThousandths(q, d);
        const g = byId ? 10000 : nodes.length === 0 ? 0 : Math.floor((10000 * nodes.filter((n) => d.nodes.includes(n)).length + Math.floor(nodes.length / 2)) / nodes.length);
        const combined = Math.floor((12 * v + 8 * g + 10) / 20);
        return { d, v, g, combined };
      })
      // A precedent requested by id is always returned (the gold precedents must be retrievable).
      .filter((s) => byId || s.combined >= minTenThousandths)
      .sort((a, b) => b.combined - a.combined || a.d.doc_id.localeCompare(b.d.doc_id))
      .slice(0, r.top_k);

    const hits = scored.map(({ d, v, g, combined }) => ({
      doc_id: d.doc_id,
      collection: d.collection,
      title: d.title,
      snippet: d.snippet,
      graph_relations: d.relations,
      vector_score: asScore(v),
      graph_score: asScore(g),
      combined_score: asScore(combined),
      synthetic: d.collection === 'PRECEDENTS' ? true : d.synthetic,
      attributes: d.attributes,
    }));

    return {
      status: hits.length === 0 ? 'EMPTY' : 'OK',
      hits,
      index_version: index.index_version,
      latency_ms: Date.now() - started,
    };
  },
});

const anyArgs = z.record(z.string(), z.unknown());

export const buildContextBrokerServer = (deps: ContextBrokerDeps, bearer: string | undefined): McpServer => {
  const h = contextBrokerHandlers(deps);
  const server = new McpServer({ name: 'context-broker-hybrid-query', version: '0.1.0' });
  server.registerTool(
    'hybrid_query',
    { description: 'Hybrid vector and graph query over DISP rules, precedents, taxonomy and letter language.', inputSchema: anyArgs },
    async (args) => asText(await h.hybrid_query(bearer, args)),
  );
  return server;
};

export const startContextBrokerServer = (deps: ContextBrokerDeps & { port: number }): Promise<StartedMcp> =>
  hostMcp(deps.port, (bearer) => buildContextBrokerServer(deps, bearer));
