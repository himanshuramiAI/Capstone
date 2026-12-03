import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AuditStore } from '../persistence/audit-store.ts';
import type { OrchestratorDeps } from '../orchestrator/context.ts';
import { runPipeline, type PipelineResult } from '../orchestrator/pipeline.ts';
import type { ChainEvent } from '@clearview/shared';
import type { SqlExecutor } from '../persistence/sql.ts';
import type { Actual, Truth } from './report.ts';
import { readActual, readTruth } from './runner.ts';
import type { CapturedModelCall, CapturingModelClient } from './capture-client.ts';

/**
 * The stratified pilot (the tuning set): 3 gold cases, 4 hard stops, and 3 generated cases picked deterministically as the
 * first match in suite order for each stratum (plain STP, one text marker, two text markers; `scripts/pilot-select.ts`).
 */
export const PILOT_COMPLAINT_IDS: readonly string[] = [
  'CMP-GOLD-0412',
  'CMP-GOLD-1189',
  'CMP-GOLD-0094',
  'CMP-900001',
  'CMP-900003',
  'CMP-900004',
  'CMP-900005',
  'CMP-100002',
  'CMP-100016',
  'CMP-100067',
];

export interface CaseCheckpoint {
  complaint_id: string;
  repeat_index: number;
  actual: Actual | null;
  truth: Truth | null;
  audit_events: ChainEvent[];
  captured_calls: CapturedModelCall[];
  pipeline_res?: PipelineResult | undefined;
  timestamp: string;
  duration_ms: number;
}

export interface LiveEvalStackInstance {
  deps: OrchestratorDeps;
  evalSql: SqlExecutor;
  close: () => Promise<void>;
}

export interface LiveEvalOptions {
  deps?: OrchestratorDeps;
  evalSql?: SqlExecutor;
  createStack?: () => Promise<LiveEvalStackInstance>;
  complaintIds: readonly string[];
  capturingClient: CapturingModelClient;
  outDir?: string;
  repeat?: number;
  concurrency?: number;
  resume?: boolean;
  onProgress?: (info: {
    completed: number;
    total: number;
    complaint_id: string;
    repeat_index: number;
    status: string;
    outcome?: string;
    wall_ms: number;
    skipped: boolean;
  }) => void;
}

export interface LiveEvalSummary {
  totalCases: number;
  completedCases: number;
  skippedCases: number;
  errors: Array<{ complaint_id: string; repeat_index: number; error: string }>;
  durationMs: number;
  checkpoints: CaseCheckpoint[];
}

export const runLiveEvaluation = async (opts: LiveEvalOptions): Promise<LiveEvalSummary> => {
  const outDir = opts.outDir ?? join(process.cwd(), 'backend', 'tests', 'evaluation', 'live');
  const repeatCount = Math.max(1, opts.repeat ?? 1);
  const concurrency = Math.max(1, opts.concurrency ?? 2);
  const resume = opts.resume ?? true;

  const t0All = Date.now();
  const totalCases = repeatCount * opts.complaintIds.length;
  let completedCount = 0;
  let skippedCount = 0;
  const errors: LiveEvalSummary['errors'] = [];
  const checkpoints: CaseCheckpoint[] = [];

  for (let r = 1; r <= repeatCount; r++) {
    const runDir = join(outDir, `run-${r}`);
    mkdirSync(runDir, { recursive: true });

    // Identify which complaints in this repeat still need processing
    const pendingIds: string[] = [];
    for (const id of opts.complaintIds) {
      const checkpointPath = join(runDir, `${id}.json`);
      if (resume && existsSync(checkpointPath)) {
        try {
          const raw = readFileSync(checkpointPath, 'utf8');
          const parsed = JSON.parse(raw) as CaseCheckpoint;
          if (parsed.complaint_id === id) {
            skippedCount++;
            checkpoints.push(parsed);
            opts.onProgress?.({
              completed: skippedCount + completedCount,
              total: totalCases,
              complaint_id: id,
              repeat_index: r,
              status: parsed.actual?.status ?? 'CHECKPOINTED',
              outcome: parsed.pipeline_res?.outcome,
              wall_ms: 0,
              skipped: true,
            });
            continue;
          }
        } catch {
          // Corrupt checkpoint, re-run
        }
      }
      pendingIds.push(id);
    }

    if (pendingIds.length === 0) continue;

    // Spin up stack for this repeat or use provided deps
    const stack = opts.createStack ? await opts.createStack() : null;
    const deps = stack ? stack.deps : opts.deps;
    const evalSql = stack ? stack.evalSql : opts.evalSql;
    if (!deps || !evalSql) {
      throw new Error('runLiveEvaluation requires either createStack or both deps and evalSql');
    }

    const audit = new AuditStore(evalSql);
    const truths = await readTruth(evalSql).catch(() => [] as Truth[]);
    const truthMap = new Map<string, Truth>(truths.map((t) => [t.complaint_id, t]));

    let nextPendingIdx = 0;
    const runPending = async (): Promise<void> => {
      while (nextPendingIdx < pendingIds.length) {
        const id = pendingIds[nextPendingIdx++];
        if (!id) return;

        const checkpointPath = join(runDir, `${id}.json`);
        const t0 = Date.now();
        try {
          opts.capturingClient.clear(id);

          const pipelineRes = await runPipeline(deps, id);
          const wallMs = Date.now() - t0;

          const allActuals = await readActual(evalSql);
          const actual = allActuals.find((a) => a.complaint_id === id) ?? null;
          const events = await audit.events(id);
          const capturedCalls = opts.capturingClient.getCalls(id);

          const checkpoint: CaseCheckpoint = {
            complaint_id: id,
            repeat_index: r,
            actual,
            truth: truthMap.get(id) ?? null,
            audit_events: events,
            captured_calls: capturedCalls,
            pipeline_res: pipelineRes,
            timestamp: new Date().toISOString(),
            duration_ms: wallMs,
          };

          writeFileSync(checkpointPath, JSON.stringify(checkpoint, null, 2), 'utf8');
          checkpoints.push(checkpoint);
          completedCount++;

          opts.onProgress?.({
            completed: skippedCount + completedCount,
            total: totalCases,
            complaint_id: id,
            repeat_index: r,
            status: actual?.status ?? pipelineRes.status,
            outcome: pipelineRes.outcome,
            wall_ms: wallMs,
            skipped: false,
          });
        } catch (err: unknown) {
          const wallMs = Date.now() - t0;
          const errMsg = err instanceof Error ? err.message : String(err);
          errors.push({ complaint_id: id, repeat_index: r, error: errMsg });
          completedCount++;

          opts.onProgress?.({
            completed: skippedCount + completedCount,
            total: totalCases,
            complaint_id: id,
            repeat_index: r,
            status: 'FAILED',
            wall_ms: wallMs,
            skipped: false,
          });
        } finally {
          opts.capturingClient.clear(id);
        }
      }
    };

    try {
      await Promise.all(Array.from({ length: concurrency }, runPending));
    } finally {
      if (stack) {
        await stack.close();
      }
    }
  }

  return {
    totalCases,
    completedCases: completedCount,
    skippedCases: skippedCount,
    errors,
    durationMs: Date.now() - t0All,
    checkpoints,
  };
};
