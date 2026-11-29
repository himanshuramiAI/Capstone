import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  AgentOutputInvalidError,
  RecordingMissingError,
  ReplayModelClient,
  recordingKey,
} from '../src/model-client/replay.ts';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const schema = z.object({ answer: z.string() });

const setup = (recorded?: unknown) => {
  const dir = mkdtempSync(join(tmpdir(), 'rec-'));
  const req = { agent_id: 'AGT-01', prompt_version: 'v1', input: { b: 2, a: 1 }, schema };
  if (recorded !== undefined) {
    writeFileSync(join(dir, `${recordingKey(req.agent_id, req.prompt_version, req.input)}.json`), JSON.stringify(recorded));
  }
  return { dir, req };
};

describe('ReplayModelClient', () => {
  it('returns the recorded response for an identical key', async () => {
    const { dir, req } = setup({ output: { answer: 'ok' }, model_id: 'm-fast' });
    const out = await new ReplayModelClient(dir).complete(req);
    expect(out.output).toEqual({ answer: 'ok' });
    expect(out.model_id).toBe('m-fast');
  });

  it('key is independent of input key order and depends on agent and prompt version', () => {
    expect(recordingKey('AGT-01', 'v1', { a: 1, b: 2 })).toBe(recordingKey('AGT-01', 'v1', { b: 2, a: 1 }));
    expect(recordingKey('AGT-01', 'v1', { a: 1 })).not.toBe(recordingKey('AGT-02', 'v1', { a: 1 }));
    expect(recordingKey('AGT-01', 'v1', { a: 1 })).not.toBe(recordingKey('AGT-01', 'v2', { a: 1 }));
  });

  it('a missing recording throws and never touches the network', async () => {
    const { dir, req } = setup();
    const original = globalThis.fetch;
    let called = false;
    globalThis.fetch = (() => {
      called = true;
      throw new Error('network used');
    }) as typeof fetch;
    try {
      await expect(new ReplayModelClient(dir).complete(req)).rejects.toBeInstanceOf(RecordingMissingError);
      expect(called).toBe(false);
    } finally {
      globalThis.fetch = original;
    }
  });

  it('output failing the zod schema counts as an agent failure', async () => {
    const { dir, req } = setup({ output: { answer: 42 }, model_id: 'm-fast' });
    await expect(new ReplayModelClient(dir).complete(req)).rejects.toBeInstanceOf(AgentOutputInvalidError);
  });
});
