// Sub-task 3: the BFF proxy allows the demo route and still refuses everything else, including batch.
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/lib/role-session', () => ({
  backendBase: () => 'http://127.0.0.1:4000',
  jsonError: (status: number, error: string) => new Response(JSON.stringify({ error }), { status }),
  readSessionToken: async () => 'token',
  sameOrigin: () => true,
}));

const { POST } = await import('../../src/app/api/[...path]/route');

const call = (path: string[]) =>
  POST(new Request('http://127.0.0.1:3000/api/' + path.join('/'), { method: 'POST', body: '{}' }), {
    params: Promise.resolve({ path }),
  });

describe('BFF allow list', () => {
  it('forwards /demo/run', async () => {
    const f = vi.fn(async () => new Response('{"queued":["CMP-GOLD-0412"]}', { status: 202 }));
    vi.stubGlobal('fetch', f);
    const res = await call(['demo', 'run']);
    expect(res.status).toBe(202);
    expect(String((f.mock.calls[0] as unknown[])[0])).toBe('http://127.0.0.1:4000/v1/demo/run');
    vi.unstubAllGlobals();
  });

  it('forwards POST /complaints (intake from the UI)', async () => {
    const f = vi.fn(
      async () => new Response('{"complaint_id":"CMP-1","status":"RECEIVED"}', { status: 202 }),
    );
    vi.stubGlobal('fetch', f);
    const res = await call(['complaints']);
    expect(res.status).toBe(202);
    expect(String((f.mock.calls[0] as unknown[])[0])).toBe('http://127.0.0.1:4000/v1/complaints');
    vi.unstubAllGlobals();
  });

  it('still refuses batch and unknown roots with 404', async () => {
    for (const root of ['batch', 'auth', 'healthz', 'admin']) {
      expect((await call([root, 'run'])).status, root).toBe(404);
    }
  });
});
