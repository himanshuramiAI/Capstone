// T045 (part 1): MCP-T02 context-broker-hybrid-query.
import { describe, expect, it } from 'vitest';
import { buildIndex } from '../../src/mcp/context-broker/index-builder.ts';
import { contextBrokerHandlers } from '../../src/mcp/context-broker/server.ts';

const TOKEN = 'mcp-service-token-0123456789';
const index = buildIndex();
const h = contextBrokerHandlers({ getIndex: () => index, serviceToken: TOKEN });
const q = (over: Record<string, unknown> = {}, bearer: string | null = TOKEN) =>
  h.hybrid_query(bearer ?? undefined, { query_text: 'duplicate overdraft fee charged twice', collections: ['PRECEDENTS'], caller_id: 'AGT-03', ...over });

type Hit = { doc_id: string; vector_score: number; graph_score: number; combined_score: number; synthetic: boolean; collection: string };

describe('MCP-T02 contract', () => {
  it.each(['PREC-2025-0412', 'PREC-2025-1189', 'PREC-2026-0094'])('gold precedent %s is retrievable by id', async (id) => {
    const r = await q({ filters: { precedent_id: id } });
    expect(r.status).toBe('OK');
    expect((r.hits as Hit[])[0]!.doc_id).toBe(id);
  });

  it('scores are reproducible for identical input', async () => {
    const strip = (r: Record<string, unknown>) => ({ ...r, latency_ms: undefined });
    expect(strip(await q())).toEqual(strip(await q()));
  });

  it('combined_score equals 0.6 vector plus 0.4 graph, half-up to four places', async () => {
    const r = await q({ top_k: 20, min_similarity: 0 });
    const hits = r.hits as Hit[];
    expect(hits.length).toBeGreaterThan(0);
    for (const x of hits) {
      const v = Math.round(x.vector_score * 10000);
      const g = Math.round(x.graph_score * 10000);
      expect(Math.round(x.combined_score * 10000)).toBe(Math.floor((12 * v + 8 * g + 10) / 20));
    }
  });

  it('every precedent hit is synthetic and hits are ordered by combined score', async () => {
    const hits = (await q({ top_k: 20, min_similarity: 0 })).hits as Hit[];
    expect(hits.every((x) => x.collection !== 'PRECEDENTS' || x.synthetic)).toBe(true);
    const scores = hits.map((x) => x.combined_score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });

  it('a duplicate-fee query finds a duplicate-fee precedent first', async () => {
    const hits = (await q({ filters: { issue_category: 'DUPLICATE_CHARGES_FEES' } })).hits as Array<Hit & { attributes?: { issue_category?: string } }>;
    expect(hits[0]!.attributes?.issue_category).toBe('DUPLICATE_CHARGES_FEES');
  });

  it('searches the other collections and returns an index_version', async () => {
    const r = await q({ query_text: 'refer the complaint to the Financial Ombudsman Service', collections: ['LETTER_LANGUAGE', 'DISP_RULES'], min_similarity: 0 });
    expect((r.hits as Hit[]).length).toBeGreaterThan(0);
    expect(r.index_version).toMatch(/^[0-9a-f]{64}$/);
    expect(r.index_version).toBe(index.index_version);
  });

  it('an unavailable index is UNAVAILABLE', async () => {
    const down = contextBrokerHandlers({
      getIndex: () => {
        throw new Error('no index');
      },
      serviceToken: TOKEN,
    });
    const r = await down.hybrid_query(TOKEN, { query_text: 'x', collections: ['PRECEDENTS'], caller_id: 'AGT-03' });
    expect(r.status).toBe('UNAVAILABLE');
  });

  it('invalid arguments are INVALID_REQUEST; a bad token or caller is DENIED', async () => {
    expect((await q({ query_text: '' })).status).toBe('INVALID_REQUEST');
    expect((await q({ top_k: 21 })).status).toBe('INVALID_REQUEST');
    expect((await q({ filters: { sql: 'x' } })).status).toBe('INVALID_REQUEST');
    expect((await q({}, null)).status).toBe('DENIED');
    expect((await q({ caller_id: 'AGT-02' })).status).toBe('DENIED');
    expect((await q({ caller_id: undefined })).status).toBe('DENIED');
  });
});
