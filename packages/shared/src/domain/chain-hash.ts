import { createHash } from 'node:crypto';
import { canonicalJson } from './canonical-json.ts';

export const GENESIS_HASH = '0'.repeat(64);

export interface ChainBody {
  complaint_id: string;
  seq: number;
  event_type: string;
  actor_type: string;
  actor_id: string;
  actor_role?: string | undefined;
  payload: unknown;
  occurred_at: string;
}

export type ChainEvent = ChainBody & { prev_hash: string; hash: string };

/** hash = SHA-256(canonical_json(body without hash fields) || prev_hash), lower-case hex. */
export const chainHash = (body: ChainBody, prevHash: string): string =>
  createHash('sha256')
    .update(canonicalJson(body) + prevHash, 'utf8')
    .digest('hex');

export type ChainVerification =
  | { valid: true; checked: number }
  | { valid: false; first_broken_seq: number };

export const verifyChain = (events: readonly ChainEvent[]): ChainVerification => {
  let prev = GENESIS_HASH;
  for (let i = 0; i < events.length; i++) {
    const e = events[i]!;
    const { prev_hash, hash, ...body } = e;
    if (e.seq !== i + 1 || prev_hash !== prev || chainHash(body, prev_hash) !== hash) {
      return { valid: false, first_broken_seq: e.seq };
    }
    prev = hash;
  }
  return { valid: true, checked: events.length };
};
