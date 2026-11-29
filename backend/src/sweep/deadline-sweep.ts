// T076: deadline sweep. Re-evaluates every non-terminal case against the injectable clock (BR-02): upgrades priority,
// raises DEADLINE_ALERT_RAISED once, and finishes any case parked by an audit failure.
import { activeComplaintIds } from '../persistence/complaints.ts';
import type { OrchestratorDeps } from '../orchestrator/context.ts';
import { recoverAuditFailures } from '../orchestrator/pipeline.ts';
import { reassess } from '../orchestrator/priority-service.ts';

export const SWEEP_INTERVAL_MS = 5 * 60_000;

export interface SweepResult {
  evaluated: number;
  alerts_raised: string[];
  upgraded: string[];
  recovered: string[];
}

export const runDeadlineSweep = async (d: OrchestratorDeps): Promise<SweepResult> => {
  const recovered = await recoverAuditFailures(d);
  const ids = await activeComplaintIds(d.sql);
  const out: SweepResult = { evaluated: 0, alerts_raised: [], upgraded: [], recovered };
  for (const id of ids) {
    try {
      const r = await reassess(d, id);
      out.evaluated += 1;
      if (r.deadline_alert_raised) out.alerts_raised.push(id);
      if (r.upgraded) out.upgraded.push(id);
    } catch (e) {
      // One failing case (for example an audit outage) must not stop the others; the next sweep retries it.
      d.log?.('sweep_case_failed', { complaint_id: id, error_class: e instanceof Error ? e.name : 'ERROR' });
    }
  }
  return out;
};

/** Starts the five-minute interval. The timer is unref'd so it never keeps the process alive. */
export const startDeadlineSweep = (d: OrchestratorDeps, intervalMs = SWEEP_INTERVAL_MS): { stop: () => void } => {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    void runDeadlineSweep(d)
      .catch((e: unknown) => d.log?.('sweep_failed', { error_class: e instanceof Error ? e.name : 'ERROR' }))
      .finally(() => {
        running = false;
      });
  }, intervalMs);
  timer.unref();
  return { stop: () => clearInterval(timer) };
};
