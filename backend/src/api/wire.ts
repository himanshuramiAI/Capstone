// Builds the ApiDeps that start the real pipeline. Used by main.ts and by integration tests.
import type { OrchestratorDeps } from '../orchestrator/context.ts';
import { runPipeline } from '../orchestrator/pipeline.ts';
import type { AuditReader } from './context.ts';
import { runBounded, type ApiDeps } from './context.ts';

export interface WireOptions {
  /** Tests await this to know when background pipelines finished. */
  onSettled?: (id: string) => void;
  /** Demo only (DEMO_STEP_PAUSE_MS): pause per agent for runs started through the demo route. Default 0 (off). */
  demoStepPauseMs?: number;
}

export const wireApi = (orch: OrchestratorDeps, audit: AuditReader, o: WireOptions = {}): ApiDeps & { idle: () => Promise<void> } => {
  const inflight = new Set<Promise<unknown>>();
  const track = (id: string, hint?: string, stepPauseMs?: number): Promise<unknown> => {
    const p = runPipeline(orch, id, { retriage_hint: hint, step_pause_ms: stepPauseMs })
      .catch((e: unknown) => orch.log?.('pipeline_crashed', { complaint_id: id, error_class: e instanceof Error ? e.name : 'ERROR' }))
      .finally(() => {
        inflight.delete(p);
        o.onSettled?.(id);
      });
    inflight.add(p);
    return p;
  };
  return {
    orch,
    audit,
    schedule: (id) => void track(id),
    scheduleRetriage: (id, hint) => void track(id, hint),
    runBatch: (ids, concurrency) => runBounded(ids, concurrency, (id) => track(id)),
    runDemo: (ids) => runBounded(ids, ids.length, (id) => track(id, undefined, o.demoStepPauseMs)),
    idle: async () => {
      while (inflight.size > 0) await Promise.allSettled([...inflight]);
    },
  };
};
