import { describe, expect, it } from 'vitest';
import { loadEnv } from '../../src/config/env.ts';

const base = {
  JWT_SIGNING_SECRET: 'x'.repeat(32),
  MCP_SERVICE_TOKEN: 'y'.repeat(16),
  MOCK_SERVICE_TOKEN: 'z'.repeat(16),
};

describe('model configuration', () => {
  it('PROMPT_SET defaults to v2 and MODEL_NO_TEMPERATURE to an empty list', () => {
    const env = loadEnv({ ...base });
    expect(env.PROMPT_SET).toBe('v2');
    expect(env.MODEL_NO_TEMPERATURE).toEqual([]);
  });

  it('MODEL_NO_TEMPERATURE is a comma separated list of model ids, trimmed', () => {
    expect(loadEnv({ ...base, MODEL_NO_TEMPERATURE: 'claude-sonnet-5-5, claude-opus-5-5 ,' }).MODEL_NO_TEMPERATURE).toEqual([
      'claude-sonnet-5-5',
      'claude-opus-5-5',
    ]);
  });

  it('PROMPT_SET=v3 is accepted with the gateway', () => {
    expect(loadEnv({ ...base, MODEL_MODE: 'gateway', PROMPT_SET: 'v3' }).PROMPT_SET).toBe('v3');
  });

  it('PROMPT_SET=v3 is refused in replay mode (recordings exist for v2 only)', () => {
    expect(() => loadEnv({ ...base, MODEL_MODE: 'replay', PROMPT_SET: 'v3' })).toThrow(/PROMPT_SET/);
  });

  it('an unknown prompt set is refused', () => {
    expect(() => loadEnv({ ...base, PROMPT_SET: 'v9' })).toThrow();
  });
});
