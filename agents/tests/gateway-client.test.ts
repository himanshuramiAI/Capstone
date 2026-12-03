// GatewayModelClient wire format: OpenAI-compatible chat completions. fetch is stubbed; nothing leaves the machine.
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AgentOutputInvalidError } from '../src/model-client/port.ts';
import { GatewayModelClient } from '../src/model-client/gateway.ts';

const schema = z.object({ answer: z.string() }).strict();
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

interface Captured {
  url: string;
  init: RequestInit;
}
const stub = (status: number, body: unknown): Captured => {
  const captured = { url: '', init: {} } as Captured;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    captured.url = String(url);
    captured.init = init ?? {};
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return captured;
};
const reply = (content: unknown) => ({ choices: [{ message: { role: 'assistant', content } }] });
const req = { agent_id: 'AGT-01', prompt_version: 'v1', input: { complaint_id: 'CMP-1' }, schema, system_prompt: 'SYS' };
const client = (url = 'https://gateway.example/v1/chat-models') => new GatewayModelClient({ url, token: 'tok', modelId: 'cfg-model' });

describe('GatewayModelClient', () => {
  it('posts an OpenAI chat request to <base>/chat/completions with config-supplied model and temperature 0', async () => {
    const c = stub(200, reply('{"answer":"ok"}'));
    const out = await client().complete({ ...req, model_id: 'claude-sonnet-5-5' });
    expect(c.url).toBe('https://gateway.example/v1/chat-models/chat/completions');
    expect((c.init.headers as Record<string, string>).authorization).toBe('Bearer tok');
    const sent = JSON.parse(String(c.init.body));
    expect(sent).toMatchObject({ model: 'claude-sonnet-5-5', temperature: 0, response_format: { type: 'json_object' } });
    expect(sent.messages).toEqual([
      { role: 'system', content: 'SYS' },
      { role: 'user', content: '{"complaint_id":"CMP-1"}' },
    ]);
    expect(out).toEqual({ output: { answer: 'ok' }, model_id: 'claude-sonnet-5-5' });
  });

  it('falls back to the configured model id and does not double the path', async () => {
    const c = stub(200, reply('{"answer":"ok"}'));
    const out = await client('https://gateway.example/v1/chat-models/chat/completions/').complete(req);
    expect(c.url).toBe('https://gateway.example/v1/chat-models/chat/completions');
    expect(out.model_id).toBe('cfg-model');
  });

  it('accepts JSON wrapped in a code fence', async () => {
    stub(200, reply('```json\n{"answer":"fenced"}\n```'));
    expect((await client().complete(req)).output).toEqual({ answer: 'fenced' });
  });

  it('retries once without temperature when the model rejects temperature=0, and remembers it for that model', async () => {
    const sent: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      sent.push(body);
      if ('temperature' in body) {
        return new Response(JSON.stringify({ detail: 'model does not support temperature=0. Only temperature=1 is supported.' }), { status: 400 });
      }
      return new Response(JSON.stringify(reply('{"answer":"ok"}')), { status: 200 });
    }) as typeof fetch;
    const c = client();
    const first = await c.complete({ ...req, model_id: 'claude-sonnet-5-5' });
    expect(first.output).toEqual({ answer: 'ok' });
    expect(sent).toHaveLength(2);
    expect(sent[0]).toHaveProperty('temperature', 0);
    expect(sent[1]).not.toHaveProperty('temperature');
    await c.complete({ ...req, model_id: 'claude-sonnet-5-5' });
    expect(sent).toHaveLength(3);
    expect(sent[2]).not.toHaveProperty('temperature');
    await c.complete({ ...req, model_id: 'gemini-3.7-flash' });
    expect(sent[3]).toHaveProperty('temperature', 0);
  });

  it('never sends temperature for a model listed in config, so no failed first call is wasted', async () => {
    const sent: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(JSON.stringify(reply('{"answer":"ok"}')), { status: 200 });
    }) as typeof fetch;
    const c = new GatewayModelClient({
      url: 'https://gateway.example/v1/chat-models',
      token: 'tok',
      modelId: 'cfg-model',
      noTemperatureModels: ['claude-sonnet-5-5'],
    });
    await c.complete({ ...req, model_id: 'claude-sonnet-5-5' });
    await c.complete({ ...req, model_id: 'gemini-3.7-flash' });
    expect(sent).toHaveLength(2);
    expect(sent[0]).not.toHaveProperty('temperature');
    expect(sent[1]).toHaveProperty('temperature', 0);
  });

  it('does not retry a 400 that is not about temperature, and never exposes the body', async () => {
    const c = stub(400, { detail: 'bad customer text here' });
    await expect(client().complete(req)).rejects.toThrow(/^gateway status 400$/);
    expect(JSON.parse(String(c.init.body))).toHaveProperty('temperature', 0);
  });

  it.each([
    ['prose', reply('Sure, here is the answer')],
    ['wrong shape', reply('{"answer":42}')],
    ['extra key', reply('{"answer":"x","route":"STP"}')],
    ['no choices', { choices: [] }],
    ['non-string content', reply({ answer: 'x' })],
  ])('treats %s as an invalid agent output', async (_name, body) => {
    stub(200, body);
    await expect(client().complete(req)).rejects.toBeInstanceOf(AgentOutputInvalidError);
  });

  it('a non-2xx status fails with the status only, never the body', async () => {
    stub(503, { error: 'internal detail with customer text' });
    await expect(client().complete(req)).rejects.toThrow(/^gateway status 503$/);
  });

  it('refuses a non-https gateway', () => {
    expect(() => client('http://gateway.example/v1')).toThrow('model gateway must use https');
  });
});
