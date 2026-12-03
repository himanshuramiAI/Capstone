// Complaint repository (role app_rw). Every status change goes through the domain state machine.
// Timestamps are read back as ISO-8601 UTC strings and NUMERIC columns as decimal strings (no binary floats).
import {
  transition,
  type Authority,
  type ApprovalBasis,
  type CaseStatus,
  type Channel,
  type GateReason,
  type IssueCategory,
  type MarkerId,
  type MarkerSource,
  type P1Trigger,
  type Priority,
  type Route,
  type Sentiment,
} from '@clearview/shared';
import { pgEnumArray, type Tx } from './sql.ts';

const ts = (c: string): string => `to_char(${c} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

export interface ComplaintRow {
  complaint_id: string;
  customer_id: string;
  channel: Channel;
  received_at: string;
  raw_text: string;
  transcript_ref: string | null;
  issue_category: IssueCategory | null;
  intent_summary: string | null;
  sentiment_score: string | null;
  sentiment_label: Sentiment | null;
  priority: Priority | null;
  p1_triggers: P1Trigger[];
  sla_due_at: string | null;
  src_due_at: string | null;
  fca_final_response_due_at: string | null;
  deadline_alert: boolean;
  legal_threat: boolean;
  hardship_lockout: boolean;
  repeat_within_90d: boolean;
  status: CaseStatus;
  route: Route | null;
  gate_reasons: GateReason[];
  composite_confidence: string | null;
  triage_confidence: string | null;
  total_redress: string | null;
  required_authority: Authority | null;
  approval_basis: ApprovalBasis | null;
  retriage_count: number;
}

export const COMPLAINT_COLS = `complaint_id, customer_id, channel, ${ts('received_at')} AS received_at, raw_text, transcript_ref, issue_category,
  intent_summary, sentiment_score::text AS sentiment_score, sentiment_label, priority, p1_triggers,
  ${ts('sla_due_at')} AS sla_due_at, ${ts('src_due_at')} AS src_due_at, ${ts('fca_final_response_due_at')} AS fca_final_response_due_at,
  deadline_alert, legal_threat, hardship_lockout, repeat_within_90d, status, route, gate_reasons,
  composite_confidence::text AS composite_confidence, triage_confidence::text AS triage_confidence, total_redress::text AS total_redress, required_authority, approval_basis, retriage_count`;

export const getComplaint = async (tx: Tx, id: string): Promise<ComplaintRow | undefined> =>
  (await tx.query<ComplaintRow>(`SELECT ${COMPLAINT_COLS} FROM complaints WHERE complaint_id = $1`, [id]))[0];

export const receivedComplaintIds = async (tx: Tx, limit: number, exclude: readonly string[] = []): Promise<string[]> =>
  (
    await tx.query<{ complaint_id: string }>(
      `SELECT complaint_id FROM complaints WHERE status = 'RECEIVED'
         AND (cardinality($2::text[]) = 0 OR complaint_id != ALL($2::text[]))
         ORDER BY received_at, complaint_id LIMIT $1`,
      [limit, exclude],
    )
  ).map((r) => r.complaint_id);

/** Returns which of the requested ids currently have status = 'RECEIVED'. */
export const receivedFromIds = async (tx: Tx, ids: readonly string[]): Promise<string[]> =>
  (
    await tx.query<{ complaint_id: string }>(
      `SELECT complaint_id FROM complaints WHERE complaint_id = ANY($1::text[]) AND status = 'RECEIVED' ORDER BY received_at, complaint_id`,
      [ids],
    )
  ).map((r) => r.complaint_id);

/** Cases the deadline sweep re-evaluates: everything past intake that is not terminal. */
export const activeComplaintIds = async (tx: Tx): Promise<string[]> =>
  (
    await tx.query<{ complaint_id: string }>(
      `SELECT complaint_id FROM complaints WHERE status NOT IN ('RECEIVED','DISPATCHED','ESCALATED','PIPELINE_FAILED') ORDER BY complaint_id`,
    )
  ).map((r) => r.complaint_id);

export interface NewComplaint {
  complaint_id: string;
  customer_id: string;
  channel: Channel;
  received_at: string;
  raw_text: string;
  transcript_ref?: string | undefined;
}

export const customerExists = async (tx: Tx, customerId: string): Promise<boolean> =>
  (await tx.query('SELECT 1 FROM customers WHERE customer_id = $1', [customerId])).length > 0;

export const insertComplaint = async (tx: Tx, c: NewComplaint): Promise<void> => {
  await tx.query(
    `INSERT INTO complaints(complaint_id, customer_id, channel, received_at, raw_text, transcript_ref)
     VALUES ($1,$2,$3::"Channel",$4,$5,$6)`,
    [c.complaint_id, c.customer_id, c.channel, c.received_at, c.raw_text, c.transcript_ref ?? null],
  );
};

/** Applies a legal status change; throws (and changes nothing) when the transition is not allowed. */
export const moveTo = async (tx: Tx, id: string, to: CaseStatus): Promise<CaseStatus> => {
  const rows = await tx.query<{ status: CaseStatus }>('SELECT status FROM complaints WHERE complaint_id = $1 FOR UPDATE', [id]);
  const from = rows[0]?.status;
  if (!from) throw new Error('complaint not found');
  transition(from, to);
  await tx.query('UPDATE complaints SET status = $2::"CaseStatus", updated_at = now() WHERE complaint_id = $1', [id, to]);
  return to;
};

export interface TriagePatch {
  issue_category: IssueCategory;
  intent_summary: string;
  sentiment_score: number;
  sentiment_label: Sentiment;
  legal_threat: boolean;
  hardship_lockout: boolean;
  repeat_within_90d: boolean;
  /** Integer ten-thousandths: min(intent_confidence, vulnerability_screen_confidence). */
  triage_confidence: number;
}

export const saveTriage = async (tx: Tx, id: string, p: TriagePatch): Promise<void> => {
  await tx.query(
    `UPDATE complaints SET issue_category = $2::"IssueCategory", intent_summary = $3, sentiment_score = $4,
       sentiment_label = $5::"Sentiment", legal_threat = legal_threat OR $6, hardship_lockout = hardship_lockout OR $7,
       repeat_within_90d = $8, triage_confidence = $9, updated_at = now() WHERE complaint_id = $1`,
    [
      id, p.issue_category, p.intent_summary, p.sentiment_score.toFixed(2), p.sentiment_label, p.legal_threat, p.hardship_lockout,
      p.repeat_within_90d, (p.triage_confidence / 10000).toFixed(4),
    ],
  );
};

export interface PriorityPatch {
  priority: Priority;
  p1_triggers: P1Trigger[];
  sla_due_at: string;
  src_due_at: string;
  fca_final_response_due_at: string;
  deadline_alert: boolean;
}

/** Priority is upgrade-only; the database trigger rejects a downgrade as a second line of defence. */
export const savePriority = async (tx: Tx, id: string, p: PriorityPatch): Promise<void> => {
  await tx.query(
    `UPDATE complaints SET priority = $2::"Priority", p1_triggers = $3::text[], sla_due_at = $4, src_due_at = $5,
       fca_final_response_due_at = $6, deadline_alert = $7, updated_at = now() WHERE complaint_id = $1`,
    [id, p.priority, p.p1_triggers, p.sla_due_at, p.src_due_at, p.fca_final_response_due_at, p.deadline_alert],
  );
};

export interface GatePatch {
  route: Route;
  gate_reasons: GateReason[];
  composite_confidence: string;
  total_redress: string;
  required_authority: Authority;
}

export const saveGate = async (tx: Tx, id: string, g: GatePatch): Promise<void> => {
  await tx.query(
    `UPDATE complaints SET route = $2::"Route", gate_reasons = $3::"GateReason"[], composite_confidence = $4,
       total_redress = $5, required_authority = $6::"Authority", updated_at = now() WHERE complaint_id = $1`,
    [id, g.route, pgEnumArray(g.gate_reasons), g.composite_confidence, g.total_redress, g.required_authority],
  );
};

/** Sets the HITL route and its reasons without touching the stored confidence (agent failure, dispatch failure, audit failure). */
export const saveHitlRoute = async (tx: Tx, id: string, reasons: readonly GateReason[], authority: Authority): Promise<void> => {
  await tx.query(
    `UPDATE complaints SET route = 'HITL', gate_reasons = $2::"GateReason"[], required_authority = $3::"Authority", updated_at = now()
     WHERE complaint_id = $1`,
    [id, pgEnumArray(reasons), authority],
  );
};

/** Durable "audit pending" marker: route NULL plus gate reason AUDIT_FAILURE while the case is not yet in HITL_PENDING. */
export const parkForAuditFailure = async (tx: Tx, id: string): Promise<void> => {
  await tx.query(
    `UPDATE complaints SET route = NULL, gate_reasons = ARRAY['AUDIT_FAILURE']::"GateReason"[], updated_at = now() WHERE complaint_id = $1`,
    [id],
  );
};

export const parkedForAuditFailure = async (tx: Tx): Promise<string[]> =>
  (
    await tx.query<{ complaint_id: string }>(
      `SELECT complaint_id FROM complaints WHERE route IS NULL AND 'AUDIT_FAILURE' = ANY(gate_reasons)
         AND status NOT IN ('HITL_PENDING','DISPATCHED','ESCALATED','PIPELINE_FAILED') ORDER BY complaint_id`,
    )
  ).map((r) => r.complaint_id);

export const saveApproval = async (tx: Tx, id: string, basis: ApprovalBasis): Promise<void> => {
  await tx.query('UPDATE complaints SET approval_basis = $2::"ApprovalBasis", updated_at = now() WHERE complaint_id = $1', [id, basis]);
};

export const bumpRetriage = async (tx: Tx, id: string): Promise<void> => {
  await tx.query('UPDATE complaints SET retriage_count = retriage_count + 1, updated_at = now() WHERE complaint_id = $1', [id]);
};

export interface MarkerRow {
  marker_id: MarkerId;
  /** Integer ten-thousandths. */
  confidence: number;
  source: MarkerSource;
}

export const addMarkers = async (tx: Tx, id: string, markers: readonly MarkerRow[]): Promise<void> => {
  for (const m of markers) {
    await tx.query(
      `INSERT INTO complaint_markers(complaint_id, marker_id, confidence, source) VALUES ($1,$2,$3,$4::"MarkerSource")
       ON CONFLICT (complaint_id, marker_id, source) DO NOTHING`,
      [id, m.marker_id, (m.confidence / 10000).toFixed(4), m.source],
    );
  }
};

export const listMarkers = async (tx: Tx, id: string): Promise<MarkerRow[]> =>
  (
    await tx.query<{ marker_id: MarkerId; confidence: string; source: MarkerSource }>(
      'SELECT marker_id, confidence::text AS confidence, source FROM complaint_markers WHERE complaint_id = $1 ORDER BY marker_id, source',
      [id],
    )
  ).map((r) => ({ marker_id: r.marker_id, confidence: Math.round(Number(r.confidence) * 10000), source: r.source }));

export const customerOf = async (
  tx: Tx,
  customerId: string,
): Promise<{ customer_id: string; preferred_channel: string; crm_vulnerability_flags: MarkerId[] } | undefined> =>
  (await tx.query<{ customer_id: string; preferred_channel: string; crm_vulnerability_flags: MarkerId[] }>(
    'SELECT customer_id, preferred_channel, crm_vulnerability_flags FROM customers WHERE customer_id = $1',
    [customerId],
  ))[0];
