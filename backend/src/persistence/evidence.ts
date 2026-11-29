// Evidence records (one row per source plus one per traceable loss candidate). Insert-only for a given reference.
import type { Source, SourceStatus } from '@clearview/shared';
import type { Tx } from './sql.ts';

export interface EvidenceInsert {
  evidence_id: string;
  source: Source;
  status: SourceStatus;
  queried_at: string;
  latency_ms: number;
  reference?: string | undefined;
  amount?: string | undefined;
  posted_at?: string | undefined;
  description: string;
  window_limited: boolean;
  raw: Record<string, unknown>;
}

export const insertEvidence = async (tx: Tx, complaintId: string, rows: readonly EvidenceInsert[]): Promise<void> => {
  for (const e of rows) {
    await tx.query(
      `INSERT INTO evidence_records(evidence_id, complaint_id, source, status, queried_at, latency_ms, reference, amount, posted_at,
         description, window_limited, raw)
       VALUES ($1,$2,$3::"Source",$4::"SourceStatus",$5,$6,$7,$8,$9,$10,$11,$12::jsonb)
       ON CONFLICT (evidence_id) DO NOTHING`,
      [
        e.evidence_id, complaintId, e.source, e.status, e.queried_at, e.latency_ms, e.reference ?? null, e.amount ?? null,
        e.posted_at ?? null, e.description, e.window_limited, JSON.stringify(e.raw),
      ],
    );
  }
};

export interface EvidenceRow {
  evidence_id: string;
  source: Source;
  status: SourceStatus;
  queried_at: string;
  latency_ms: number;
  reference: string | null;
  amount: string | null;
  posted_at: string | null;
  description: string;
  window_limited: boolean;
}

export const listEvidence = async (tx: Tx, complaintId: string): Promise<EvidenceRow[]> =>
  tx.query<EvidenceRow>(
    `SELECT evidence_id, source, status, to_char(queried_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS queried_at, latency_ms,
            reference, amount::text AS amount, to_char(posted_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS posted_at,
            description, window_limited
     FROM evidence_records WHERE complaint_id = $1 ORDER BY evidence_id`,
    [complaintId],
  );
