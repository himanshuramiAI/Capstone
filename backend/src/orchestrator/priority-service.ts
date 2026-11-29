// Priority and deadline re-evaluation (BR-01, BR-02). Upgrade-only; clocks are recomputed from `received_at` on every upgrade.
// Runs at intake, after each agent step, at the final gate, on each case read and from the five-minute sweep.
import {
  STP_MAX_REDRESS_PENCE,
  assignPriority,
  computeClocks,
  deadlineStatus,
  parsePence,
  type DeadlineStatus,
  type Priority,
} from '@clearview/shared';
import { savePriority } from '../persistence/complaints.ts';
import { listEvidence } from '../persistence/evidence.ts';
import { latestDecision } from '../persistence/policy.ts';
import { ORC, emit, type OrchestratorDeps } from './context.ts';
import { atmDispenseFailure, loadFacts } from './facts.ts';

export interface ReassessResult {
  priority: Priority;
  previous: Priority | null;
  upgraded: boolean;
  deadline_status: DeadlineStatus;
  deadline_alert_raised: boolean;
}

const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** Deadline-alert notification to the team (best effort: a failed notification never blocks the case). */
const notifyDeadline = async (d: OrchestratorDeps, id: string): Promise<void> => {
  try {
    await d.notify({
      complaint_id: id,
      template: 'DEADLINE_ALERT',
      channel: 'EMAIL',
      recipient_ref: 'QUEUE-TEAM_LEAD',
      idempotency_key: `${id}:DEADLINE_ALERT`,
      priority: 'P1',
      caller_id: 'ORC-01',
    });
  } catch {
    /* notification is advisory */
  }
};

export const reassess = async (d: OrchestratorDeps, id: string): Promise<ReassessResult> => {
  const f = await loadFacts(d.sql, id);
  const c = f.c;
  const now = d.clock.now().toISOString();
  const holidays = d.agents.holidays;

  const decision = await latestDecision(d.sql, id);
  const evidence = await listEvidence(d.sql, id);
  const total = decision ? parsePence(decision.total_redress) : 0n;

  const fcaDue = computeClocks(c.received_at, 'P3', holidays).fca_final_response_due_at.toISOString();
  const status = deadlineStatus(fcaDue, now);
  const r = assignPriority({
    issue_category: c.issue_category ?? undefined,
    vulnerability: f.vulnerable,
    deadline_under_48h: status !== 'OK',
    legal_threat: c.legal_threat,
    hardship_lockout: c.hardship_lockout,
    atm_cash_dispense_failure: atmDispenseFailure(evidence),
    redress_over_150: total > STP_MAX_REDRESS_PENCE,
    repeat_within_90d: c.repeat_within_90d,
    prior: c.priority ?? undefined,
    prior_p1_triggers: c.p1_triggers,
  });

  const alertNow = status !== 'OK';
  const priorityChanged = c.priority !== r.priority;
  const unchanged = !priorityChanged && sameList(c.p1_triggers, r.p1_triggers) && c.deadline_alert === alertNow && c.sla_due_at !== null;
  if (unchanged) return { priority: r.priority, previous: c.priority, upgraded: false, deadline_status: status, deadline_alert_raised: false };

  const clocks = computeClocks(c.received_at, r.priority, holidays);
  const iso = (x: Date): string => x.toISOString();
  if (priorityChanged) {
    if (c.priority === null) {
      await emit(d, id, 'PRIORITY_ASSIGNED', ORC, { priority: r.priority, p1_triggers: r.p1_triggers, sla_due_at: iso(clocks.sla_due_at) });
    } else {
      await emit(d, id, 'PRIORITY_UPGRADED', ORC, {
        from: c.priority,
        to: r.priority,
        p1_triggers: r.p1_triggers,
        sla_due_at: iso(clocks.sla_due_at),
      });
    }
  }
  const raised = alertNow && !c.deadline_alert;
  if (raised) await emit(d, id, 'DEADLINE_ALERT_RAISED', ORC, { deadline_status: status, fca_final_response_due_at: iso(clocks.fca_final_response_due_at) });

  await d.sql.transaction((tx) =>
    savePriority(tx, id, {
      priority: r.priority,
      p1_triggers: r.p1_triggers,
      sla_due_at: iso(clocks.sla_due_at),
      src_due_at: iso(clocks.src_due_at),
      fca_final_response_due_at: iso(clocks.fca_final_response_due_at),
      deadline_alert: alertNow,
    }),
  );
  if (raised) await notifyDeadline(d, id);
  return {
    priority: r.priority,
    previous: c.priority,
    upgraded: priorityChanged && c.priority !== null,
    deadline_status: status,
    deadline_alert_raised: raised,
  };
};
