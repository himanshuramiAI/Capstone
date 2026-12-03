// Read models for the API: ComplaintSummary and ComplaintDetail (contracts/backend-api.openapi.yaml).
// Guardrails and `can_approve` are derived from case state on every read; nothing here is stored or dismissible.
import {
  appliedMarkerIds,
  authorityLevel,
  computeClocks,
  deadlineStatus,
  deriveGuardrails,
  fcaDrivers,
  isTerminal,
  type Authority,
  type ChainEvent,
  type FcaDriver,
  type GateReason,
} from '@clearview/shared';
import type { ComplaintRow, MarkerRow } from '../persistence/complaints.ts';
import { listMarkers } from '../persistence/complaints.ts';
import { listEvidence } from '../persistence/evidence.ts';
import { latestLetter } from '../persistence/letters.ts';
import { latestAssessment, latestDecision } from '../persistence/policy.ts';
import { listReviews } from '../persistence/reviews.ts';
import { computeGate, gatePayload } from '../orchestrator/gate-service.ts';
import { getComplaint } from '../persistence/complaints.ts';
import type { ApiDeps } from './context.ts';
import { ApiError } from './errors.ts';

const GATE_REASON_FOR: Readonly<Record<string, GateReason | undefined>> = {
  G1: 'LOW_CONFIDENCE',
  G2: 'REDRESS_OVER_150',
  G3: 'VULNERABILITY',
  G4: 'LEGAL_THREAT',
  G5: 'DEADLINE_ALERT',
  G6: 'NOT_UPHELD_REVIEW',
  G8: 'LETTER_COMPLIANCE_FAIL',
};

export interface SummaryContext {
  nowIso: string;
  holidays: readonly string[];
}

/** Marker codes never leave the server in list or detail views: only a flag and the FCA drivers (data-contracts rule). */
export const toSummary = (c: ComplaintRow, markers: readonly MarkerRow[], ctx: SummaryContext): Record<string, unknown> => {
  const applied = appliedMarkerIds(markers);
  const slaRemaining = c.sla_due_at ? Math.floor((Date.parse(c.sla_due_at) - Date.parse(ctx.nowIso)) / 1000) : undefined;
  const fcaDue = c.fca_final_response_due_at ?? computeClocks(c.received_at, 'P3', ctx.holidays).fca_final_response_due_at.toISOString();
  return {
    complaint_id: c.complaint_id,
    customer_id: c.customer_id,
    received_at: c.received_at,
    channel: c.channel,
    ...(c.issue_category ? { issue_category: c.issue_category } : {}),
    ...(c.priority ? { priority: c.priority } : {}),
    status: c.status,
    ...(c.sentiment_label ? { sentiment_label: c.sentiment_label } : {}),
    vulnerable: applied.length > 0,
    fca_drivers: fcaDrivers(applied) as FcaDriver[],
    ...(c.total_redress ? { total_redress: c.total_redress } : {}),
    ...(c.route ? { route: c.route } : {}),
    ...(c.required_authority ? { required_authority: c.required_authority } : {}),
    ...(slaRemaining !== undefined ? { sla_remaining_seconds: slaRemaining } : {}),
    ...(c.composite_confidence ? { composite_confidence: c.composite_confidence } : {}),
    deadline_alert: c.deadline_alert || (!isTerminal(c.status) && deadlineStatus(fcaDue, ctx.nowIso) !== 'OK'),
    legal_threat: c.legal_threat,
  };
};

type AgentId = 'AGT-01' | 'AGT-02' | 'AGT-03' | 'AGT-04';
const AGENTS: readonly AgentId[] = ['AGT-01', 'AGT-02', 'AGT-03', 'AGT-04'];

const timeline = (events: readonly ChainEvent[]): Array<Record<string, unknown>> => {
  const steps: Array<Record<string, unknown>> = AGENTS.map((id) => {
    const mine = events.filter((e) => (e.payload as { agent_id?: string } | null)?.agent_id === id);
    const started = mine.filter((e) => e.event_type === 'AGENT_STARTED').length;
    const done = mine.find((e) => e.event_type === 'AGENT_COMPLETED');
    const failed = mine.some((e) => e.event_type === 'AGENT_FAILED');
    const p = (done?.payload ?? {}) as Record<string, unknown>;
    const conf = p.triage_confidence ?? p.evidence_completeness ?? p.policy_confidence ?? p.draft_compliance_score;
    return {
      agent_id: id,
      status: done ? 'DONE' : failed && started > 0 ? 'FAILED' : started > 0 ? 'RUNNING' : 'PENDING',
      ...(typeof p.latency_ms === 'number' ? { latency_ms: p.latency_ms } : {}),
      ...(typeof conf === 'string' ? { confidence: conf } : {}),
      ...(typeof p.model_id === 'string' ? { model_id: p.model_id } : {}),
      retry_count: Math.max(0, started - 1),
    };
  });
  const gated = events.some((e) => e.event_type === 'GATE_EVALUATED');
  steps.push({ agent_id: 'ORC-01', status: gated ? 'DONE' : events.length > 0 ? 'RUNNING' : 'PENDING', retry_count: 0 });
  return steps;
};

const gateView = (payload: Record<string, unknown>): Record<string, unknown> => {
  const conds = (payload.conditions ?? {}) as Record<string, { passed: boolean }>;
  const reasons = (payload.gate_reasons ?? []) as GateReason[];
  return {
    route: payload.route,
    gate_reasons: reasons,
    components: payload.components,
    composite_confidence: payload.composite_confidence,
    total_redress: payload.total_redress,
    conditions: Object.keys(conds)
      .sort()
      .map((id) => {
        const passed = conds[id]!.passed;
        const reason = id === 'G7' ? reasons.find((r) => r === 'AGENT_FAILURE' || r === 'AUDIT_FAILURE' || r === 'DISPATCH_FAILED') : GATE_REASON_FOR[id];
        return { id, passed, ...(!passed && reason ? { reason } : {}) };
      }),
    evaluated_at: payload.evaluated_at,
  };
};

export const canApproveNow = (role: Authority, c: ComplaintRow): boolean =>
  c.required_authority !== null &&
  (c.status === 'HITL_PENDING' || c.status === 'IN_REVIEW') &&
  authorityLevel(role) >= authorityLevel(c.required_authority);

/** Full case detail. Includes deadline re-evaluation results because the caller re-assessed before reading (FR-032). */
export const buildDetail = async (api: ApiDeps, id: string, role: Authority): Promise<Record<string, unknown>> => {
  const sql = api.orch.sql;
  const c = await getComplaint(sql, id);
  if (!c) throw new ApiError(404, 'NOT_FOUND');
  const markers = await listMarkers(sql, id);
  const events = await api.audit.events(id);
  const evidence = await listEvidence(sql, id);
  const policy = await latestAssessment(sql, id);
  const redress = await latestDecision(sql, id);
  const letter = await latestLetter(sql, id);
  const reviews = await listReviews(sql, id);
  const now = api.orch.clock.now().toISOString();
  const applied = appliedMarkerIds(markers);
  const fcaDue = c.fca_final_response_due_at ?? computeClocks(c.received_at, 'P3', api.orch.agents.holidays).fca_final_response_due_at.toISOString();

  const lastGate = [...events].reverse().find((e) => e.event_type === 'GATE_EVALUATED');
  const gate = lastGate
    ? gateView(lastGate.payload as Record<string, unknown>)
    : c.status === 'RECEIVED'
      ? undefined
      : gateView(gatePayload(await computeGate(api.orch, id)));

  const guardrails = deriveGuardrails({
    applied_marker_count: applied.length,
    legal_threat: c.legal_threat,
    deadline_status: deadlineStatus(fcaDue, now),
    status: c.status,
  });
  const steps = timeline(events);
  const elapsed = steps.reduce((n, s) => n + (typeof s.latency_ms === 'number' ? s.latency_ms : 0), 0);
  const openReview = reviews.find((r) => r.status === 'PENDING' || r.status === 'IN_REVIEW') ?? reviews[reviews.length - 1];

  return {
    ...toSummary(c, markers, { nowIso: now, holidays: api.orch.agents.holidays }),
    agent_timeline: steps,
    pipeline_elapsed_ms: elapsed,
    ...(gate ? { gate } : {}),
    guardrails,
    p1_triggers: c.p1_triggers,
    fca_final_response_due_at: fcaDue,
    fca_remaining_seconds: Math.floor((Date.parse(fcaDue) - Date.parse(now)) / 1000),
    evidence: evidence.map((e) => ({
      evidence_id: e.evidence_id,
      source: e.source,
      status: e.status,
      window_limited: e.window_limited,
      ...(e.reference ? { reference: e.reference } : {}),
      ...(e.amount ? { amount: e.amount } : {}),
      ...(e.posted_at ? { posted_at: e.posted_at } : {}),
      description: e.description,
    })),
    ...(policy
      ? {
          policy: {
            disp_rule: policy.disp_rule,
            outcome: policy.outcome,
            outcome_rationale: policy.outcome_rationale,
            precedent_matches: policy.precedent_matches,
            policy_confidence: policy.policy_confidence,
            index_version: policy.index_version,
          },
        }
      : {}),
    ...(redress
      ? {
          redress: {
            direct_loss: redress.direct_loss,
            di_band: redress.di_band,
            di_amount: redress.di_amount,
            deprivation_days: redress.deprivation_days,
            interest_amount: redress.interest_amount,
            total_redress: redress.total_redress,
            required_authority: redress.required_authority,
            approval_basis: redress.approval_basis,
            ...(redress.override_note ? { override_note: redress.override_note } : {}),
          },
        }
      : {}),
    ...(letter ? { letter } : {}),
    ...(openReview
      ? {
          human_review: {
            review_id: openReview.review_id,
            status: openReview.status,
            queue_level: openReview.queue_level,
            reasons: openReview.reasons,
            opened_at: openReview.opened_at,
            ...(openReview.reviewer_id ? { reviewer_id: openReview.reviewer_id } : {}),
          },
        }
      : {}),
    can_approve: canApproveNow(role, c),
  };
};
