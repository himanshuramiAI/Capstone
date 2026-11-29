// Shared orchestrator plumbing: dependency bundle, audit emission (audit-before-next-step) and small helpers.
import type { AgentDeps } from '@clearview/agents';
import type { ActorType, AuditEventType, Authority, Clock } from '@clearview/shared';
import type { AuditPort } from '../mcp/audit-logger/server.ts';
import type { SqlExecutor } from '../persistence/sql.ts';

export type AgentId = 'AGT-01' | 'AGT-02' | 'AGT-03' | 'AGT-04';

export interface OrchestratorDeps {
  /** Connected as `app_rw`. The orchestrator never touches `audit_logs` directly: it goes through `audit` (MCP-T04). */
  sql: SqlExecutor;
  audit: AuditPort;
  agents: AgentDeps;
  /** MCP-T03 `send_notification` (caller ORC-01). */
  notify: (args: Record<string, unknown>) => Promise<Record<string, unknown>>;
  clock: Clock;
  /** NC-3: the single switch that opens STP for NOT_UPHELD and PARTIALLY_UPHELD (NOT_UPHELD_STP_ENABLED). */
  notUpheldStpEnabled: boolean;
  /** Whole-pipeline budget (ms). Default 120 000. */
  totalBudgetMs?: number;
  /** Per-agent hard timeout override (ms); defaults are 20/30/30/30 s from the agent register. */
  agentTimeoutMs?: Partial<Record<AgentId, number>>;
  /** Bounded audit retry: attempts and first backoff (ms, doubled each time). */
  auditRetry?: { attempts: number; backoffMs: number };
  sleep?: (ms: number) => Promise<void>;
  /** Monotonic milliseconds used for latency and the budget. */
  monotonicMs?: () => number;
  /** Structured, secret-free diagnostics (never raw_text). */
  log?: (event: string, fields: Record<string, unknown>) => void;
}

export const TOTAL_BUDGET_MS = 120_000;

export const monotonic = (d: OrchestratorDeps): number => (d.monotonicMs ? d.monotonicMs() : performance.now());
export const sleepFor = (d: OrchestratorDeps, ms: number): Promise<void> =>
  d.sleep ? d.sleep(ms) : new Promise((r) => setTimeout(r, ms));

export interface Actor {
  type: ActorType;
  id: string;
  role?: Authority | undefined;
}

export const ORC: Actor = { type: 'ORCHESTRATOR', id: 'ORC-01' };
export const agentActor = (id: AgentId): Actor => ({ type: 'AGENT', id });
export const userActor = (id: string, role: Authority): Actor => ({ type: 'USER', id, role });

/** Raised when MCP-T04 cannot record an event after bounded retries: the step stops (HITL AUDIT_FAILURE). */
export class AuditUnavailableError extends Error {
  constructor() {
    super('audit log unavailable');
    this.name = 'AuditUnavailableError';
  }
}

/** Appends one audit event with bounded exponential backoff. Nothing proceeds past a failed append. */
export const emit = async (
  d: OrchestratorDeps,
  complaintId: string,
  type: AuditEventType,
  actor: Actor,
  payload: Record<string, unknown> = {},
): Promise<void> => {
  const { attempts, backoffMs } = d.auditRetry ?? { attempts: 3, backoffMs: 200 };
  for (let i = 0; i < attempts; i += 1) {
    try {
      await d.audit.append({
        complaint_id: complaintId,
        event_type: type,
        actor_type: actor.type,
        actor_id: actor.id,
        actor_role: actor.role,
        payload,
        occurred_at: d.clock.now().toISOString(),
      });
      return;
    } catch {
      if (i < attempts - 1) await sleepFor(d, backoffMs * 2 ** i);
    }
  }
  throw new AuditUnavailableError();
};

export const raceTimeout = <T>(p: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('AGENT_TIMEOUT')), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(t);
        reject(e instanceof Error ? e : new Error('failed'));
      },
    );
  });
