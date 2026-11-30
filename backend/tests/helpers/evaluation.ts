// Shared by the evaluation tests (T103, T114): the 300-case suite through the real pipeline in replay mode. The ground
// truth is read only through an `eval_ro` executor; nothing is written to application tables by the evaluation itself.
import { loadSuite } from '@clearview/db/suite';
import { runEvaluation } from '../../src/evaluation/runner.ts';
import {
  computeFairness,
  computeGates,
  renderReport,
  type EvaluationData,
  type GateResults,
} from '../../src/evaluation/report.ts';
import { pgliteExecutor } from './pglite.ts';
import { startStack, type Stack } from './stack.ts';

export interface EvaluationRun {
  stack: Stack;
  data: EvaluationData;
  gates: GateResults;
  report: string;
}

export const runSuite = async (o: { mockLatencyMs?: { min: number; max: number }; concurrency?: number } = {}): Promise<EvaluationRun> => {
  const cases = loadSuite();
  const stack = await startStack({
    cases,
    model: 'replay',
    faultsEnabled: true,
    ...(o.mockLatencyMs ? { mockLatencyMs: o.mockLatencyMs } : {}),
  });
  const data = await runEvaluation({
    deps: stack.deps,
    evalSql: pgliteExecutor(stack.db, 'eval_ro'),
    complaintIds: cases.map((c) => c.complaint_id),
    concurrency: o.concurrency ?? 4,
  });
  const gates = computeGates(data);
  return { stack, data, gates, report: renderReport(gates, computeFairness(data)) };
};
