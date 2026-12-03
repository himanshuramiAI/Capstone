// Read models for the Workbench list and KPI cards (T091, T092). Read-only, parameterised SQL; every identifier comes from an
// allow-list in this file, never from the request.
import { MARKER_APPLY_MIN, MARKER_FCA_DRIVER, MARKER_IDS, type FcaDriver } from '@clearview/shared';
import { COMPLAINT_COLS, type ComplaintRow, type MarkerRow } from './complaints.ts';
import type { Tx } from './sql.ts';

const CONFIDENCE_MIN = (MARKER_APPLY_MIN / 10000).toFixed(4);

export const SORT_COLUMNS = {
  received_at: 'received_at',
  priority: 'priority',
  sla_due_at: 'sla_due_at',
  total_redress: 'total_redress',
  composite_confidence: 'composite_confidence',
} as const;
export type SortField = keyof typeof SORT_COLUMNS;

export interface ListFilter {
  status?: string | undefined;
  priority?: string | undefined;
  channel?: string | undefined;
  sentiment_label?: string | undefined;
  vulnerable?: boolean | undefined;
  fca_driver?: FcaDriver | undefined;
  q?: string | undefined;
  sort: SortField;
  order: 'asc' | 'desc';
  page: number;
  page_size: number;
}

const markersFor = (driver: FcaDriver): string[] => MARKER_IDS.filter((m) => MARKER_FCA_DRIVER[m] === driver);

/** An applied marker is one with confidence at or above the BR-07 threshold. */
const APPLIED = `EXISTS (SELECT 1 FROM complaint_markers m WHERE m.complaint_id = complaints.complaint_id AND m.confidence >= $CONF)`;

export interface ListPage {
  rows: ComplaintRow[];
  markers: Map<string, MarkerRow[]>;
  total: number;
}

export const listComplaints = async (tx: Tx, f: ListFilter): Promise<ListPage> => {
  const where: string[] = [];
  const params: unknown[] = [];
  const bind = (v: unknown): string => {
    params.push(v);
    return `$${params.length}`;
  };

  if (f.status) where.push(`status = ${bind(f.status)}::"CaseStatus"`);
  if (f.priority) where.push(`priority = ${bind(f.priority)}::"Priority"`);
  if (f.channel) where.push(`channel = ${bind(f.channel)}::"Channel"`);
  if (f.sentiment_label) where.push(`sentiment_label = ${bind(f.sentiment_label)}::"Sentiment"`);
  if (f.q) {
    // Literal, case-insensitive prefix of the case id or the customer id (never a LIKE pattern).
    const p = bind(f.q);
    where.push(
      `(upper(left(complaint_id, char_length(${p}::text))) = upper(${p}::text)
        OR upper(left(customer_id, char_length(${p}::text))) = upper(${p}::text))`,
    );
  }
  if (f.vulnerable !== undefined) {
    const applied = APPLIED.replace('$CONF', bind(CONFIDENCE_MIN));
    where.push(f.vulnerable ? applied : `NOT ${applied}`);
  }
  if (f.fca_driver) {
    where.push(
      `EXISTS (SELECT 1 FROM complaint_markers m WHERE m.complaint_id = complaints.complaint_id AND m.confidence >= ${bind(CONFIDENCE_MIN)}
         AND m.marker_id = ANY(${bind(markersFor(f.fca_driver))}::text[]))`,
    );
  }
  const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const total = (await tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM complaints ${clause}`, params))[0]!.n;
  const dir = f.order === 'asc' ? 'ASC' : 'DESC';
  const limit = bind(f.page_size);
  const offset = bind((f.page - 1) * f.page_size);
  const rows = await tx.query<ComplaintRow>(
    `SELECT ${COMPLAINT_COLS} FROM complaints ${clause}
     ORDER BY complaints.${SORT_COLUMNS[f.sort]} ${dir} NULLS LAST, complaint_id ASC LIMIT ${limit} OFFSET ${offset}`,
    params,
  );

  const markers = new Map<string, MarkerRow[]>();
  if (rows.length > 0) {
    const found = await tx.query<{ complaint_id: string; marker_id: MarkerRow['marker_id']; confidence: string; source: MarkerRow['source'] }>(
      `SELECT complaint_id, marker_id, confidence::text AS confidence, source FROM complaint_markers WHERE complaint_id = ANY($1::text[])`,
      [rows.map((r) => r.complaint_id)],
    );
    for (const m of found) {
      const list = markers.get(m.complaint_id) ?? [];
      list.push({ marker_id: m.marker_id, confidence: Math.round(Number(m.confidence) * 10000), source: m.source });
      markers.set(m.complaint_id, list);
    }
  }
  return { rows, markers, total };
};

export interface KpiRaw {
  total_active_cases: number;
  in_flight_pipeline: number;
  p1_overdue: number;
  p1_near_breach: number;
  redress_pence_sum: bigint;
  redress_count: number;
  stp_count: number;
  routed_count: number;
}

const OPEN = `status NOT IN ('DISPATCHED','ESCALATED','PIPELINE_FAILED')`;

/**
 * Raw KPI counts (data-contracts section 5). `nearBreachBefore` is the instant after which less than 25% of the P1 window
 * remains, so it is computed by the caller from the injectable clock; nothing here reads the wall clock.
 */
export const kpiCounts = async (tx: Tx, nowIso: string, nearBreachBeforeIso: string, from?: string, to?: string): Promise<KpiRaw> => {
  const one = async (sql: string, params: unknown[] = []): Promise<number> => (await tx.query<{ n: number }>(sql, params))[0]!.n;

  const total_active_cases = await one(`SELECT count(*)::int AS n FROM complaints WHERE ${OPEN}`);
  const in_flight_pipeline = await one(
    `SELECT count(*)::int AS n FROM complaints
      WHERE status IN ('RECEIVED','TRIAGED','EVIDENCED','POLICY_ASSESSED','DRAFTED','GATE_EVALUATED','RETRIAGE_REQUESTED')`,
  );
  const p1_overdue = await one(`SELECT count(*)::int AS n FROM complaints WHERE priority = 'P1' AND ${OPEN} AND sla_due_at <= $1`, [nowIso]);
  const p1_near_breach = await one(
    `SELECT count(*)::int AS n FROM complaints WHERE priority = 'P1' AND ${OPEN} AND sla_due_at > $1 AND sla_due_at < $2`,
    [nowIso, nearBreachBeforeIso],
  );

  const paid = (
    await tx.query<{ pence: string; n: number }>(
      `SELECT COALESCE(sum((c.total_redress * 100)::bigint), 0)::text AS pence, count(*)::int AS n
         FROM complaints c
         JOIN LATERAL (SELECT outcome FROM policy_assessments p WHERE p.complaint_id = c.complaint_id ORDER BY p.created_at DESC, p.assessment_id DESC LIMIT 1) a ON true
        WHERE c.approval_basis IS NOT NULL AND c.total_redress IS NOT NULL AND a.outcome IN ('UPHELD','PARTIALLY_UPHELD')`,
    )
  )[0]!;

  const period: string[] = [];
  const pp: unknown[] = [];
  if (from) period.push(`received_at >= $${pp.push(from)}`);
  if (to) period.push(`received_at <= $${pp.push(to)}`);
  const extra = period.length > 0 ? ` AND ${period.join(' AND ')}` : '';
  const routed_count = await one(`SELECT count(*)::int AS n FROM complaints WHERE route IS NOT NULL${extra}`, pp);
  const stp_count = await one(`SELECT count(*)::int AS n FROM complaints WHERE route = 'STP'${extra}`, pp);

  return {
    total_active_cases,
    in_flight_pipeline,
    p1_overdue,
    p1_near_breach,
    redress_pence_sum: BigInt(paid.pence),
    redress_count: paid.n,
    stp_count,
    routed_count,
  };
};
