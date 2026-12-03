// T108: runs every seeded complaint through the real pipeline (synthetic oracle model) with bounded concurrency, then reads the results
// and the ground truth back through the read-only `eval_ro` connection only. Nothing here writes to application tables:
// the pipeline writes through its own `app_rw` executor, the evaluation reads through `eval_ro` (SELECT grants only).
import { AuditStore } from '../persistence/audit-store.ts';
import type { OrchestratorDeps } from '../orchestrator/context.ts';
import { runPipeline } from '../orchestrator/pipeline.ts';
import type { SqlExecutor } from '../persistence/sql.ts';
import type { Actual, CaseTiming, EvaluationData, Truth } from './report.ts';

export interface RunInput {
  deps: OrchestratorDeps;
  /** Connected as `eval_ro`. */
  evalSql: SqlExecutor;
  complaintIds: readonly string[];
  concurrency?: number;
}

export const runPipelines = async (
  deps: OrchestratorDeps,
  ids: readonly string[],
  concurrency: number,
): Promise<CaseTiming[]> => {
  const timings: CaseTiming[] = [];
  let next = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const id = ids[next++];
      if (id === undefined) return;
      const r = await runPipeline(deps, id);
      timings.push({ complaint_id: id, elapsed_ms: r.elapsed_ms });
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  return timings;
};

export const readTruth = (sql: SqlExecutor): Promise<Truth[]> =>
  sql.query<Truth>(
    `SELECT complaint_id, issue_category::text AS issue_category, priority::text AS priority, vulnerability_markers,
            text_markers, legal_threat, deadline_alert, expected_total_redress::text AS expected_total_redress,
            expected_route::text AS expected_route, expected_required_authority::text AS expected_required_authority,
            expected_outcome::text AS expected_outcome
     FROM ground_truth.expected ORDER BY complaint_id`,
  );

export const readActual = async (sql: SqlExecutor): Promise<Actual[]> => {
  const complaints = await sql.query<Omit<Actual, 'outcome' | 'triage_markers' | 'all_markers'>>(
    `SELECT c.complaint_id, c.channel::text AS channel, cu.tier::text AS customer_tier,
            c.composite_confidence::text AS composite_confidence,
            c.issue_category::text AS issue_category, c.priority::text AS priority, c.deadline_alert, c.legal_threat,
            c.route::text AS route, c.total_redress::text AS total_redress, c.required_authority::text AS required_authority,
            c.status::text AS status
     FROM complaints c JOIN customers cu ON cu.customer_id = c.customer_id ORDER BY c.complaint_id`,
  );
  const outcomes = await sql.query<{ complaint_id: string; outcome: string }>(
    `SELECT DISTINCT ON (complaint_id) complaint_id, outcome::text AS outcome
     FROM policy_assessments ORDER BY complaint_id, created_at DESC, assessment_id DESC`,
  );
  const markers = await sql.query<{ complaint_id: string; marker_id: string; source: string }>(
    'SELECT complaint_id, marker_id, source::text AS source FROM complaint_markers',
  );
  const outcomeOf = new Map(outcomes.map((o) => [o.complaint_id, o.outcome]));
  return complaints.map((c) => {
    const mine = markers.filter((m) => m.complaint_id === c.complaint_id);
    return {
      ...c,
      outcome: outcomeOf.get(c.complaint_id) ?? null,
      triage_markers: mine.filter((m) => m.source === 'TRIAGE').map((m) => m.marker_id),
      all_markers: [...new Set(mine.map((m) => m.marker_id))],
    };
  });
};

export const runEvaluation = async (i: RunInput): Promise<EvaluationData> => {
  const timings = await runPipelines(i.deps, i.complaintIds, i.concurrency ?? 4);
  const audit = new AuditStore(i.evalSql);
  const chains: EvaluationData['chains'] = [];
  for (const id of i.complaintIds) chains.push({ complaint_id: id, events: await audit.events(id) });
  return { truth: await readTruth(i.evalSql), actual: await readActual(i.evalSql), timings, chains };
};
