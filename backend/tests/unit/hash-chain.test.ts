import { describe, expect, it } from 'vitest';
import {
  GENESIS_HASH,
  canonicalJson,
  chainHash,
  verifyChain,
  type ChainEvent,
} from '@clearview/shared';

const body = (seq: number, extra: Record<string, unknown> = {}) => ({
  complaint_id: 'CMP-GOLD-0412',
  seq,
  event_type: 'AGENT_STARTED',
  actor_type: 'AGENT',
  actor_id: 'AGT-01',
  payload: { b: 2, a: 1, ...extra },
  occurred_at: '2026-03-02T09:00:00.000Z',
});

const build = (n: number): ChainEvent[] => {
  const out: ChainEvent[] = [];
  let prev = GENESIS_HASH;
  for (let i = 1; i <= n; i++) {
    const b = body(i);
    const hash = chainHash(b, prev);
    out.push({ ...b, prev_hash: prev, hash });
    prev = hash;
  }
  return out;
};

describe('canonical JSON', () => {
  it('sorts keys at every depth and emits no whitespace', () => {
    expect(canonicalJson({ b: 1, a: { d: 4, c: [3, { z: 1, y: 2 }] } })).toBe(
      '{"a":{"c":[3,{"y":2,"z":1}],"d":4},"b":1}',
    );
  });

  it('is independent of insertion order', () => {
    expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 }));
  });

  it('omits undefined object members and rejects non-finite numbers', () => {
    expect(canonicalJson({ a: 1, b: undefined })).toBe('{"a":1}');
    expect(() => canonicalJson({ a: Number.NaN })).toThrow();
  });

  it('serialises null, strings, booleans and bigint-free numbers', () => {
    expect(canonicalJson({ n: null, s: 'x"y', t: true, i: 5 })).toBe('{"i":5,"n":null,"s":"x\\"y","t":true}');
  });
});

describe('hash chain', () => {
  it('genesis prev_hash is 64 zeros', () => {
    expect(GENESIS_HASH).toBe('0'.repeat(64));
  });

  it('hash is SHA-256 hex (64 chars) and deterministic', () => {
    const h1 = chainHash(body(1), GENESIS_HASH);
    const h2 = chainHash(body(1), GENESIS_HASH);
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
    expect(h1).toBe(h2);
  });

  it('hash depends on prev_hash and on the body', () => {
    expect(chainHash(body(1), GENESIS_HASH)).not.toBe(chainHash(body(1), 'f'.repeat(64)));
    expect(chainHash(body(1), GENESIS_HASH)).not.toBe(chainHash(body(2), GENESIS_HASH));
  });

  it('an intact chain verifies', () => {
    expect(verifyChain(build(5))).toEqual({ valid: true, checked: 5 });
  });

  it('an empty chain is valid', () => {
    expect(verifyChain([])).toEqual({ valid: true, checked: 0 });
  });

  it('detects an altered event', () => {
    const chain = build(5);
    chain[2] = { ...chain[2]!, payload: { a: 999 } };
    expect(verifyChain(chain)).toEqual({ valid: false, first_broken_seq: 3 });
  });

  it('detects a removed event (gap in seq)', () => {
    const chain = build(5);
    chain.splice(2, 1);
    const r = verifyChain(chain);
    expect(r.valid).toBe(false);
    expect(r).toMatchObject({ first_broken_seq: 4 });
  });

  it('detects reordered events', () => {
    const chain = build(5);
    [chain[1], chain[2]] = [chain[2]!, chain[1]!];
    const r = verifyChain(chain);
    expect(r.valid).toBe(false);
    expect(r).toMatchObject({ first_broken_seq: 3 });
  });

  it('detects a first event whose prev_hash is not genesis', () => {
    const chain = build(2);
    chain[0] = { ...chain[0]!, prev_hash: 'a'.repeat(64) };
    expect(verifyChain(chain)).toEqual({ valid: false, first_broken_seq: 1 });
  });

  it('detects a first event that does not start at seq 1', () => {
    const chain = build(3).slice(1);
    expect(verifyChain(chain).valid).toBe(false);
  });
});
