// Builds the ApiDeps that start the real pipeline. Used by main.ts and by integration tests.
import type { OrchestratorDeps } from '../orchestrator/context.ts';
import { runPipeline } from '../orchestrator/pipeline.ts';
import type { AuditReader } from './context.ts';
import { runBounded, type ApiDeps } from './context.ts';

export interface WireOptions {
  /** Tests await this to know when background pipelines finished. */
  onSettled?: (id: string) => void;
}

export const wireApi = (orch: OrchestratorDeps, audit: AuditReader, o: WireOptions = {}): ApiDeps & { idle: () => Promise<void> } => {
  const inflight = new Set<Promise<unknown>>();
  const track = (id: string, hint?: string): Promise<unknown> => {
    const p = runPipeline(orch, id, { retriage_hint: hint })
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
    runBatch: (ids, concurrency) => runBounded(ids, concurrency, track),
    idle: async () => {
      while (inflight.size > 0) await Promise.allSettled([...inflight]);
    },
  };
};
