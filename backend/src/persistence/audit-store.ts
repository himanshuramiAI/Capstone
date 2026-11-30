import {
  GENESIS_HASH,
  chainHash,
  verifyChain,
  type ActorType,
  type Authority,
  type AuditEventType,
  type ChainBody,
  type ChainEvent,
} from '@clearview/shared';
import type { SqlExecutor } from './sql.ts';

export interface AppendInput {
  complaint_id: string;
  event_type: AuditEventType;
  actor_type: ActorType;
  actor_id: string;
  actor_role?: Authority | undefined;
  payload: Record<string, unknown>;
  occurred_at: string;
}

export interface AppendResult {
  event_id: number;
  seq: number;
  prev_hash: string;
  hash: string;
}

export interface VerifyResult {
  valid: boolean;
  events_checked: number;
  first_broken_seq?: number;
}

export class RawTextInPayloadError extends Error {
  constructor() {
    super('payload must not contain raw_text');
  }
}

const containsRawText = (v: unknown): boolean => {
  if (Array.isArray(v)) return v.some(containsRawText);
  if (v && typeof v === 'object') {
    return Object.entries(v as Record<string, unknown>).some(([k, x]) => k === 'raw_text' || containsRawText(x));
  }
  return false;
};

const ISO = `to_char(occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

interface DbEvent {
  event_id: number;
  complaint_id: string;
  seq: number;
  event_type: string;
  actor_type: string;
  actor_id: string;
  actor_role: string | null;
  payload: unknown;
  occurred_iso: string;
  prev_hash: string;
  hash: string;
}

const toChainEvent = (r: DbEvent): ChainEvent => ({
  complaint_id: r.complaint_id,
  seq: r.seq,
  event_type: r.event_type,
  actor_type: r.actor_type,
  actor_id: r.actor_id,
  ...(r.actor_role ? { actor_role: r.actor_role } : {}),
  payload: r.payload,
  occurred_at: r.occurred_iso,
  prev_hash: r.prev_hash,
  hash: r.hash,
});

/** The hash-chained, append-only audit log (BR-11). Connect as `audit_writer` in production. */
export class AuditStore {
  private readonly sql: SqlExecutor;
  constructor(sql: SqlExecutor) {
    this.sql = sql;
  }

  async append(input: AppendInput): Promise<AppendResult> {
    if (containsRawText(input.payload)) throw new RawTextInPayloadError();
    const occurred_at = new Date(input.occurred_at).toISOString();
    return this.sql.transaction(async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [input.complaint_id]);
      const last = await tx.query<{ seq: number; hash: string }>(
        'SELECT seq, hash FROM audit_logs WHERE complaint_id = $1 ORDER BY seq DESC LIMIT 1',
        [input.complaint_id],
      );
      const seq = (last[0]?.seq ?? 0) + 1;
      const prev_hash = last[0]?.hash ?? GENESIS_HASH;
      const body: ChainBody = {
        complaint_id: input.complaint_id,
        seq,
        event_type: input.event_type,
        actor_type: input.actor_type,
        actor_id: input.actor_id,
        ...(input.actor_role ? { actor_role: input.actor_role } : {}),
        payload: input.payload,
        occurred_at,
      };
      const hash = chainHash(body, prev_hash);
      const rows = await tx.query<{ event_id: number }>(
        `INSERT INTO audit_logs(complaint_id, seq, event_type, actor_type, actor_id, actor_role, payload, occurred_at, prev_hash, hash)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10) RETURNING event_id`,
        [
          input.complaint_id,
          seq,
          input.event_type,
          input.actor_type,
          input.actor_id,
          input.actor_role ?? null,
          JSON.stringify(input.payload),
          occurred_at,
          prev_hash,
          hash,
        ],
      );
      return { event_id: rows[0]!.event_id, seq, prev_hash, hash };
    });
  }

  async events(complaint_id: string): Promise<ChainEvent[]> {
    const rows = await this.sql.query<DbEvent>(
      `SELECT event_id, complaint_id, seq, event_type, actor_type, actor_id, actor_role, payload,
              ${ISO} AS occurred_iso, prev_hash, hash
       FROM audit_logs WHERE complaint_id = $1 ORDER BY seq ASC, event_id ASC`,
      [complaint_id],
    );
    return rows.map(toChainEvent);
  }

  async verify(complaint_id: string): Promise<VerifyResult> {
    const events = await this.events(complaint_id);
    const r = verifyChain(events);
    return r.valid
      ? { valid: true, events_checked: events.length }
      : { valid: false, events_checked: events.length, first_broken_seq: r.first_broken_seq };
  }
}
