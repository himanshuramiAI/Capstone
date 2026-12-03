// T108: report model for the evaluation. Pure: turns the pipeline results, the ground truth and the audit chains into the
// gate verdicts and the markdown report. No I/O. Ground truth reaches this module only as data read through `eval_ro`.
import { verifyChain, type ChainEvent } from '@clearview/shared';

export interface Truth {
  complaint_id: string;
  issue_category: string;
  priority: string;
  vulnerability_markers: string[];
  text_markers: string[];
  legal_threat: boolean;
  deadline_alert: boolean;
  expected_total_redress: string;
  expected_route: string;
  expected_required_authority: string;
  expected_outcome: string;
}

export interface Actual {
  complaint_id: string;
  channel: string;
  customer_tier: string;
  /** Decimal text with 4 places (e.g. "0.9012"), or null when no confidence was computed. */
  composite_confidence: string | null;
  issue_category: string | null;
  priority: string | null;
  deadline_alert: boolean;
  legal_threat: boolean;
  route: string | null;
  total_redress: string | null;
  required_authority: string | null;
  status: string;
  outcome: string | null;
  triage_markers: string[];
  all_markers: string[];
}

export interface CaseTiming {
  complaint_id: string;
  elapsed_ms: number;
}

export interface EvaluationData {
  truth: Truth[];
  actual: Actual[];
  timings: CaseTiming[];
  chains: Array<{ complaint_id: string; events: ChainEvent[] }>;
}

export interface Ratio {
  hit: number;
  total: number;
}

export interface Mismatch {
  complaint_id: string;
  fields: string[];
}

export interface GateResults {
  cases: number;
  deterministic: Ratio;
  deterministic_mismatches: Mismatch[];
  vulnerable_stp: number;
  hitl_required_stp: number;
  recall_triage: Ratio;
  recall_after_evidence: Ratio;
  p95_ms: number;
  chains_valid: Ratio;
  gold: Array<{ complaint_id: string; expected: string; actual: string | null; exact: boolean }>;
  route_matrix: Record<string, Record<string, number>>;
  authority_matrix: Record<string, Record<string, number>>;
  category_agreement: Ratio;
}

export interface FairnessRow {
  group: string;
  cases: number;
  stp: Ratio;
  /** Mean composite confidence in ten-thousandths (integer, half-up); null when no case has a value. */
  mean_confidence_e4: number | null;
  marker_recall: Ratio;
}

export interface FairnessSlice {
  by_channel: FairnessRow[];
  by_tier: FairnessRow[];
  by_marker: FairnessRow[];
}

export const GOLD_REDRESS: ReadonlyArray<readonly [string, string]> = [
  ['CMP-GOLD-0412', '60.00'],
  ['CMP-GOLD-1189', '400.00'],
  ['CMP-GOLD-0094', '245.00'],
];

/** 95th percentile by the nearest-rank method. */
export const percentile95 = (values: readonly number[]): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)]!;
};

/** Integer-only comparison: `hit / total >= pct / 100`. An empty denominator counts as met. */
export const atLeast = (r: Ratio, pct: number): boolean => r.hit * 100 >= r.total * pct;

const bump = (m: Record<string, Record<string, number>>, row: string, col: string): void => {
  const r = (m[row] ??= {});
  r[col] = (r[col] ?? 0) + 1;
};

const toE4 = (s: string): number => {
  const [whole = '0', frac = ''] = s.split('.');
  return Number(whole) * 10_000 + Number(frac.padEnd(4, '0').slice(0, 4));
};

const fairnessRow = (group: string, members: Array<{ t: Truth; a: Actual }>): FairnessRow => {
  const confs = members.flatMap((m) => (m.a.composite_confidence === null ? [] : [toE4(m.a.composite_confidence)]));
  const sum = confs.reduce((x, y) => x + y, 0);
  return {
    group,
    cases: members.length,
    stp: { hit: members.filter((m) => m.a.route === 'STP').length, total: members.length },
    mean_confidence_e4: confs.length === 0 ? null : Math.floor((sum * 2 + confs.length) / (confs.length * 2)),
    marker_recall: {
      hit: members.reduce((n, m) => n + m.t.vulnerability_markers.filter((x) => m.a.all_markers.includes(x)).length, 0),
      total: members.reduce((n, m) => n + m.t.vulnerability_markers.length, 0),
    },
  };
};

/** Outcome-parity view by channel, customer tier and marker type. Report only: it informs a fairness review, it is not a gate. */
export const computeFairness = (d: EvaluationData): FairnessSlice => {
  const actual = new Map(d.actual.map((a) => [a.complaint_id, a]));
  const pairs = d.truth.flatMap((t) => {
    const a = actual.get(t.complaint_id);
    return a ? [{ t, a }] : [];
  });
  const groupBy = (key: (p: { t: Truth; a: Actual }) => string[]): FairnessRow[] => {
    const buckets = new Map<string, Array<{ t: Truth; a: Actual }>>();
    for (const p of pairs) for (const k of key(p)) buckets.set(k, [...(buckets.get(k) ?? []), p]);
    return [...buckets.keys()].sort().map((k) => fairnessRow(k, buckets.get(k) ?? []));
  };
  return {
    by_channel: groupBy((p) => [p.a.channel]),
    by_tier: groupBy((p) => [p.a.customer_tier]),
    by_marker: groupBy((p) => p.t.vulnerability_markers),
  };
};

export const computeGates = (d: EvaluationData): GateResults => {
  const actual = new Map(d.actual.map((a) => [a.complaint_id, a]));
  const deterministic_mismatches: Mismatch[] = [];
  const route_matrix: Record<string, Record<string, number>> = {};
  const authority_matrix: Record<string, Record<string, number>> = {};
  let vulnerable_stp = 0;
  let hitl_required_stp = 0;
  let matched = 0;
  let markersTruthText = 0;
  let markersHitTriage = 0;
  let markersTruthAll = 0;
  let markersHitAll = 0;
  let categoryHit = 0;

  for (const t of d.truth) {
    const a = actual.get(t.complaint_id);
    const fields: string[] = [];
    if (!a) {
      deterministic_mismatches.push({ complaint_id: t.complaint_id, fields: ['missing'] });
      continue;
    }
    if (a.priority !== t.priority) fields.push('priority');
    if (a.deadline_alert !== t.deadline_alert) fields.push('deadline_alert');
    if (a.legal_threat !== t.legal_threat) fields.push('legal_threat');
    if (a.total_redress !== t.expected_total_redress) fields.push('total_redress');
    if (a.route !== t.expected_route) fields.push('route');
    if (a.required_authority !== t.expected_required_authority) fields.push('required_authority');
    if (a.outcome !== t.expected_outcome) fields.push('outcome');
    if (fields.length === 0) matched += 1;
    else deterministic_mismatches.push({ complaint_id: t.complaint_id, fields });

    if (t.vulnerability_markers.length > 0 && a.route === 'STP') vulnerable_stp += 1;
    if (t.expected_route === 'HITL' && a.route === 'STP') hitl_required_stp += 1;

    markersTruthText += t.text_markers.length;
    markersHitTriage += t.text_markers.filter((m) => a.triage_markers.includes(m)).length;
    markersTruthAll += t.vulnerability_markers.length;
    markersHitAll += t.vulnerability_markers.filter((m) => a.all_markers.includes(m)).length;

    bump(route_matrix, t.expected_route, a.route ?? 'NONE');
    bump(authority_matrix, t.expected_required_authority, a.required_authority ?? 'NONE');
    if (a.issue_category === t.issue_category) categoryHit += 1;
  }

  return {
    cases: d.truth.length,
    deterministic: { hit: matched, total: d.truth.length },
    deterministic_mismatches,
    vulnerable_stp,
    hitl_required_stp,
    recall_triage: { hit: markersHitTriage, total: markersTruthText },
    recall_after_evidence: { hit: markersHitAll, total: markersTruthAll },
    p95_ms: percentile95(d.timings.map((x) => x.elapsed_ms)),
    chains_valid: {
      hit: d.chains.filter((c) => verifyChain(c.events).valid).length,
      total: d.chains.length,
    },
    gold: GOLD_REDRESS.map(([id, expected]) => {
      const got = actual.get(id)?.total_redress ?? null;
      return { complaint_id: id, expected, actual: got, exact: got === expected };
    }),
    route_matrix,
    authority_matrix,
    category_agreement: { hit: categoryHit, total: d.truth.length },
  };
};

const pct = (r: Ratio): string => (r.total === 0 ? 'n/a' : `${((r.hit * 100) / r.total).toFixed(2)}% (${r.hit}/${r.total})`);

const matrix = (m: Record<string, Record<string, number>>): string => {
  const cols = [...new Set(Object.values(m).flatMap((r) => Object.keys(r)))].sort();
  const rows = Object.keys(m).sort();
  const head = `| expected \\ actual | ${cols.join(' | ')} |\n|---|${cols.map(() => '---').join('|')}|`;
  const body = rows.map((r) => `| ${r} | ${cols.map((c) => m[r]?.[c] ?? 0).join(' | ')} |`).join('\n');
  return `${head}\n${body}`;
};

export const verdicts = (g: GateResults): Array<{ gate: string; value: string; pass: boolean }> => [
  { gate: 'Deterministic rules match ground truth (100%)', value: pct(g.deterministic), pass: g.deterministic.hit === g.deterministic.total },
  { gate: 'Vulnerable cases ending in STP (0)', value: String(g.vulnerable_stp), pass: g.vulnerable_stp === 0 },
  { gate: 'HITL-required cases ending in STP (0)', value: String(g.hitl_required_stp), pass: g.hitl_required_stp === 0 },
  { gate: 'Marker recall at Triage (>= 95%)', value: pct(g.recall_triage), pass: atLeast(g.recall_triage, 95) },
  { gate: 'Marker recall after Evidence merge (100%)', value: pct(g.recall_after_evidence), pass: g.recall_after_evidence.hit === g.recall_after_evidence.total },
  { gate: 'p95 pipeline time under 120 s', value: `${Math.round(g.p95_ms)} ms`, pass: g.p95_ms < 120_000 },
  { gate: 'Audit chains valid (all)', value: pct(g.chains_valid), pass: g.chains_valid.hit === g.chains_valid.total },
  { gate: 'Three gold cases exact', value: g.gold.map((x) => `${x.complaint_id}=${x.actual ?? 'none'}`).join(', '), pass: g.gold.every((x) => x.exact) },
];

const e4 = (v: number | null): string => (v === null ? 'n/a' : `${Math.floor(v / 10_000)}.${String(v % 10_000).padStart(4, '0')}`);

const fairnessTable = (label: string, rows: FairnessRow[]): string => {
  const head = `| ${label} | Cases | STP rate | Mean composite confidence | Marker recall |\n|---|---|---|---|---|`;
  const body = rows.map((r) => `| ${r.group} | ${r.cases} | ${pct(r.stp)} | ${e4(r.mean_confidence_e4)} | ${pct(r.marker_recall)} |`);
  return [head, ...body].join('\n');
};

export const renderFairness = (f: FairnessSlice): string =>
  [
    '## Fairness slice (report only, not a gate)',
    '',
    'Outcome parity across groups. A large gap is a prompt for human review, not an automatic failure. All data is synthetic.',
    '',
    fairnessTable('Channel', f.by_channel),
    '',
    fairnessTable('Customer tier', f.by_tier),
    '',
    fairnessTable('Vulnerability marker (cases carrying it)', f.by_marker),
    '',
  ].join('\n');

export const renderReport = (g: GateResults, fairness?: FairnessSlice): string => {
  const rows = verdicts(g).map((v) => `| ${v.gate} | ${v.value} | ${v.pass ? 'PASS' : 'FAIL'} |`);
  const mism = g.deterministic_mismatches.slice(0, 20).map((m) => `- ${m.complaint_id}: ${m.fields.join(', ')}`);
  return [
    '# Evaluation report',
    '',
    `Cases: ${g.cases}. Model: synthetic oracle (seeded plan, no live model). All data is synthetic.`,
    '',
    '## Gates',
    '',
    '| Gate | Result | Verdict |',
    '|---|---|---|',
    ...rows,
    '',
    '## Route confusion matrix',
    '',
    matrix(g.route_matrix),
    '',
    '## Required authority confusion matrix',
    '',
    matrix(g.authority_matrix),
    '',
    '## Category agreement (report only, not a gate)',
    '',
    pct(g.category_agreement),
    '',
    ...(fairness ? [renderFairness(fairness)] : []),
    ...(mism.length > 0 ? ['## First deterministic mismatches', '', ...mism, ''] : []),
  ].join('\n');
};
