// Dependencies the HTTP layer needs. Routes never reach into agents or MCP servers directly: they call the orchestrator.
import type { ChainEvent } from '@clearview/shared';
import type { OrchestratorDeps } from '../orchestrator/context.ts';
import type { VerifyResult } from '../persistence/audit-store.ts';

export interface AuditReader {
  events(complaintId: string): Promise<ChainEvent[]>;
  verify(complaintId: string): Promise<VerifyResult>;
}

export interface ApiDeps {
  orch: OrchestratorDeps;
  audit: AuditReader;
  /** Starts the pipeline for a complaint without blocking the request. */
  schedule: (complaintId: string) => void;
  /** Re-runs the pipeline from AGT-01 for a case in RETRIAGE_REQUESTED, with the reviewer's hint. */
  scheduleRetriage: (complaintId: string, hint: string) => void;
  /** Runs the pipeline for many complaints with bounded concurrency; resolves when all finish. */
  runBatch: (ids: readonly string[], concurrency: number) => Promise<void>;
  /** Demo run (POST /v1/demo/run): runs the given complaints in parallel, with the optional demo-only step pause. */
  runDemo: (ids: readonly string[]) => Promise<void>;
}

/** Runs `fn` over `items` with at most `limit` in flight. Errors are swallowed per item (each item audits its own failure). */
export const runBounded = async <T>(items: readonly T[], limit: number, fn: (item: T) => Promise<unknown>): Promise<void> => {
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const item = items[next++]!;
      try {
        await fn(item);
      } catch {
        /* the pipeline records its own failures */
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
};
