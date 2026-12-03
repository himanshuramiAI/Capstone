// ORC-01: sequences AGT-01..04, audits before every next step, persists through the state machine, evaluates the final gate
// (code only) and dispatches STP cases. The model never sets route, SLA, redress, authority or the STP gate.
import {
  PrecedentIndexUnavailableError,
  isMarkerId,
  runEvidence,
  runPolicy,
  runTriage,
  type EvidenceResult,
  type PolicyResult,
  type TriageResult,
} from '@clearview/agents';
import {
  confidenceFromDecimalString,
  confidenceToString,
  sentimentLabel,
  splitMarkers,
  type CaseStatus,
  type GateReason,
  type MarkerProposal,
} from '@clearview/shared';
import {
  addMarkers,
  moveTo,
  parkForAuditFailure,
  parkedForAuditFailure,
  saveApproval,
  saveTriage,
} from '../persistence/complaints.ts';
import { insertEvidence } from '../persistence/evidence.ts';
import { approveDecision, insertAssessment, insertDecision, latestDecision } from '../persistence/policy.ts';
import { dispatchLetter } from './dispatch.ts';
import { gatePayload, computeGate, persistGate } from './gate-service.ts';
import { storeDraft, makeDraft } from './draft-step.ts';
import { routeToHitl } from './hitl.ts';
import { loadFacts } from './facts.ts';
import { reassess } from './priority-service.ts';
import { AGENT_TIMEOUTS_MS } from './timeouts.ts';
import {
  AuditUnavailableError,
  ORC,
  TOTAL_BUDGET_MS,
  agentActor,
  emit,
  monotonic,
  raceTimeout,
  sleepFor,
  type AgentId,
  type OrchestratorDeps,
} from './context.ts';

export interface PipelineOptions {
  /** Reviewer guidance for a re-triage run (data-model.md `retriage_hint`). */
  retriage_hint?: string | undefined;
  /**
   * Demo only: pause this long after each agent's AGENT_STARTED is audited and before the agent runs, so the monitor shows RUNNING.
   * Excluded from latency_ms. Not applied to retries. Unset or 0 means no pause.
   */
  step_pause_ms?: number | undefined;
}

export type PipelineOutcome = 'DISPATCHED' | 'HITL' | 'PARKED';

export interface PipelineResult {
  complaint_id: string;
  outcome: PipelineOutcome;
  status: CaseStatus;
  elapsed_ms: number;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

interface Run {
  d: OrchestratorDeps;
  id: string;
  t0: number;
  stepPauseMs?: number | undefined;
  /** Evidence output carried to the Policy step of the same run. */
  evidence?: EvidenceResult;
}

const remainingMs = (r: Run): number => (r.d.totalBudgetMs ?? TOTAL_BUDGET_MS) - (monotonic(r.d) - r.t0);

/** One attempt plus at most one retry, the retry only when the whole-pipeline budget still allows it. */
const attempt = async <T>(
  r: Run,
  agent: AgentId,
  run: (timeoutMs: number) => Promise<T>,
): Promise<{ value: T; latency_ms: number } | undefined> => {
  const timeout = r.d.agentTimeoutMs?.[agent] ?? AGENT_TIMEOUTS_MS[agent];
  for (let n = 1; n <= 2; n += 1) {
    if (remainingMs(r) < timeout && n > 1) return undefined;
    if (remainingMs(r) <= 0) return undefined;
    await emit(r.d, r.id, 'AGENT_STARTED', agentActor(agent), { agent_id: agent, attempt: n });
    if (n === 1 && r.stepPauseMs) await sleepFor(r.d, r.stepPauseMs);
    const started = monotonic(r.d);
    try {
      const value = await raceTimeout(run(timeout), timeout);
      return { value, latency_ms: Math.round(monotonic(r.d) - started) };
    } catch (e) {
      const cls = e instanceof PrecedentIndexUnavailableError ? 'PRECEDENT_INDEX_UNAVAILABLE' : e instanceof Error ? e.name : 'ERROR';
      r.d.log?.('agent_failed', { complaint_id: r.id, agent_id: agent, attempt: n, error_class: cls });
      await emit(r.d, r.id, 'AGENT_FAILED', agentActor(agent), {
        agent_id: agent,
        attempt: n,
        error_class: cls,
        latency_ms: Math.round(monotonic(r.d) - started),
      });
    }
  }
  return undefined;
};

const failToHitl = async (r: Run, reasons: readonly GateReason[]): Promise<PipelineOutcome> => {
  await routeToHitl(r.d, r.id, reasons);
  return 'HITL';
};

const toProposals = (t: TriageResult): MarkerProposal[] => [
  ...t.output.markers.map((m) => ({ marker_id: m.marker_id, confidence: confidenceFromDecimalString(m.confidence), source: 'TRIAGE' as const })),
  ...t.output.possible_markers.map((m) => ({ marker_id: m.marker_id, confidence: confidenceFromDecimalString(m.confidence), source: 'TRIAGE' as const })),
];

const stepTriage = async (r: Run, hint: string | undefined): Promise<boolean> => {
  const f = await loadFacts(r.d.sql, r.id);
  const nowIso = r.d.clock.now().toISOString();
  const out = await attempt(r, 'AGT-01', (timeoutMs) =>
    runTriage(
      r.d.agents,
      { complaint_id: r.id, customer_id: f.c.customer_id, channel: f.c.channel, raw_text: f.c.raw_text, as_of: nowIso, retriage_hint: hint },
      timeoutMs,
    ),
  );
  if (!out) return false;
  const t: TriageResult = out.value;
  const proposals = toProposals(t);
  const split = splitMarkers(proposals);
  const intent = confidenceFromDecimalString(t.output.intent_confidence);
  const screen = confidenceFromDecimalString(t.output.vulnerability_screen_confidence);
  const triageConfidence = Math.min(intent, screen);

  await emit(r.d, r.id, 'AGENT_COMPLETED', agentActor('AGT-01'), {
    agent_id: 'AGT-01',
    latency_ms: out.latency_ms,
    model_id: t.model_id,
    issue_category: t.output.issue_category,
    triage_confidence: confidenceToString(triageConfidence),
  });
  await r.d.sql.transaction(async (tx) => {
    await saveTriage(tx, r.id, {
      issue_category: t.output.issue_category,
      intent_summary: t.output.intent_summary,
      sentiment_score: t.output.sentiment_score,
      sentiment_label: sentimentLabel(Number(t.output.sentiment_score.toFixed(2))),
      legal_threat: t.output.legal_threat,
      hardship_lockout: t.output.hardship_lockout,
      repeat_within_90d: t.repeat_within_90d,
      triage_confidence: triageConfidence,
    });
    await addMarkers(tx, r.id, [...split.applied, ...split.possible]);
    await moveTo(tx, r.id, 'TRIAGED');
  });

  if (t.output.legal_threat) await emit(r.d, r.id, 'LEGAL_THREAT_FLAGGED', ORC, { source: 'TRIAGE' });
  if (split.applied.length > 0) {
    await emit(r.d, r.id, 'VULNERABILITY_DETECTED', ORC, { marker_ids: [...new Set(split.applied.map((m) => m.marker_id))].sort(), source: 'TRIAGE' });
  }
  await reassess(r.d, r.id);
  return true;
};

const stepEvidence = async (r: Run): Promise<boolean> => {
  const f = await loadFacts(r.d.sql, r.id);
  if (!f.c.issue_category) throw new Error('triage output missing');
  const nowIso = r.d.clock.now().toISOString();
  const out = await attempt(r, 'AGT-02', (timeoutMs) =>
    runEvidence(
      r.d.agents,
      {
        complaint_id: r.id,
        customer_id: f.c.customer_id,
        channel: f.c.channel,
        transcript_ref: f.c.transcript_ref ?? undefined,
        issue_category: f.c.issue_category!,
        received_at: f.c.received_at,
        as_of: nowIso,
        triage_marker_ids: f.applied,
      },
      timeoutMs,
    ),
  );
  if (!out) return false;
  const e: EvidenceResult = out.value;

  for (const rec of e.evidence_records.filter((x) => x.reference === undefined)) {
    await emit(r.d, r.id, 'SOURCE_QUERIED', agentActor('AGT-02'), {
      source: rec.source,
      status: rec.status,
      latency_ms: rec.latency_ms,
      window_limited: rec.window_limited,
      evidence_id: rec.evidence_id,
    });
  }
  const newCrm = e.crm_vulnerability_flags.filter((m) => !f.applied.includes(m));
  if (e.late_vulnerability_detected) {
    await emit(r.d, r.id, 'VULN_LATE_DETECTION', ORC, { marker_ids: newCrm, source: 'CRM' });
  }
  await emit(r.d, r.id, 'AGENT_COMPLETED', agentActor('AGT-02'), {
    agent_id: 'AGT-02',
    latency_ms: out.latency_ms,
    model_id: e.model_id,
    evidence_completeness: confidenceToString(e.evidence_completeness),
    source_status: e.source_status,
    window_limited: e.window_limited,
    loss_candidates: e.loss_candidates.length,
  });
  await r.d.sql.transaction(async (tx) => {
    await insertEvidence(tx, r.id, e.evidence_records);
    await addMarkers(
      tx,
      r.id,
      e.crm_vulnerability_flags.filter(isMarkerId).map((m) => ({ marker_id: m, confidence: 10000, source: 'CRM' as const })),
    );
    await moveTo(tx, r.id, 'EVIDENCED');
  });
  r.evidence = e;
  await reassess(r.d, r.id);
  return true;
};

const stepPolicy = async (r: Run): Promise<boolean> => {
  const f = await loadFacts(r.d.sql, r.id);
  const e = r.evidence;
  if (!e || !f.c.issue_category || !f.c.intent_summary) throw new Error('evidence output missing');
  const out = await attempt(r, 'AGT-03', (timeoutMs) =>
    runPolicy(
      r.d.agents,
      {
        complaint_id: r.id,
        issue_category: f.c.issue_category!,
        intent_summary: f.c.intent_summary!,
        loss_candidates: e.loss_candidates,
        deprived_of_funds: e.deprived_of_funds,
        deprivation_days: e.deprivation_days,
        legal_threat: f.c.legal_threat,
        vulnerable: f.vulnerable,
      },
      timeoutMs,
    ),
  );
  if (!out) return false;
  const p: PolicyResult = out.value;
  const run = pad2(f.c.retriage_count + 1);

  await emit(r.d, r.id, 'REDRESS_CALCULATED', agentActor('AGT-03'), {
    outcome: p.outcome,
    di_band: p.di_band,
    direct_loss: p.direct_loss,
    di_amount: p.di_amount,
    interest_amount: p.interest_amount,
    total_redress: p.total_redress,
    required_authority: p.required_authority,
  });
  await emit(r.d, r.id, 'AGENT_COMPLETED', agentActor('AGT-03'), {
    agent_id: 'AGT-03',
    latency_ms: out.latency_ms,
    model_id: p.model_id,
    index_version: p.index_version,
    policy_confidence: confidenceToString(p.policy_confidence),
    disp_rule: p.disp_rule,
    precedents: p.precedent_matches.map((m) => m.precedent_id),
  });
  await r.d.sql.transaction(async (tx) => {
    await insertAssessment(tx, {
      assessment_id: `PA-${r.id}-${run}`,
      complaint_id: r.id,
      disp_rule: p.disp_rule,
      outcome: p.outcome,
      outcome_rationale: p.outcome_rationale,
      precedent_matches: p.precedent_matches.map((m) => ({ precedent_id: m.precedent_id, similarity: confidenceToString(m.similarity), synthetic: m.synthetic })),
      rule_match_score: confidenceToString(p.rule_match_score),
      policy_confidence: confidenceToString(p.policy_confidence),
      model_id: p.model_id,
      index_version: p.index_version,
    });
    await insertDecision(tx, {
      decision_id: `RD-${r.id}-${run}`,
      complaint_id: r.id,
      direct_loss: p.direct_loss,
      di_band: p.di_band,
      di_amount: p.di_amount,
      deprivation_days: p.deprivation_days,
      interest_amount: p.interest_amount,
      total_redress: p.total_redress,
      required_authority: p.required_authority,
    });
    await moveTo(tx, r.id, 'POLICY_ASSESSED');
  });
  await reassess(r.d, r.id);
  return true;
};

const stepDraft = async (r: Run): Promise<boolean> => {
  const nowIso = r.d.clock.now().toISOString();
  const out = await attempt(r, 'AGT-04', async () => makeDraft(r.d, r.id, nowIso));
  if (!out) return false;
  const o = out.value;
  await emit(r.d, r.id, 'AGENT_COMPLETED', agentActor('AGT-04'), {
    agent_id: 'AGT-04',
    latency_ms: out.latency_ms,
    model_id: o.result.model_id,
    letter_id: o.letter_id,
    version: o.version,
    letter_type: o.result.letter_type,
    draft_compliance_score: confidenceToString(o.result.draft_compliance_score),
    failed_checks: o.result.checklist.checks.filter((k) => !k.passed).map((k) => k.check_id),
  });
  await r.d.sql.transaction(async (tx) => {
    await storeDraft(tx, r.id, o, 'AGT-04');
    await moveTo(tx, r.id, 'DRAFTED');
  });
  return true;
};

const finalGate = async (r: Run): Promise<PipelineOutcome> => {
  await reassess(r.d, r.id);
  const gate = await computeGate(r.d, r.id);
  await emit(r.d, r.id, 'GATE_EVALUATED', ORC, { ...gatePayload(gate), trigger: 'FINAL_GATE' });
  await r.d.sql.transaction(async (tx) => {
    await moveTo(tx, r.id, 'GATE_EVALUATED');
  });
  await persistGate(r.d, r.id, gate);

  if (gate.decision.route === 'HITL') return failToHitl(r, gate.decision.gate_reasons);

  await emit(r.d, r.id, 'STP_APPROVED', ORC, { approval_basis: 'SYSTEM_STP_AUTO', composite_confidence: confidenceToString(gate.decision.composite_confidence) });
  await r.d.sql.transaction((tx) => moveTo(tx, r.id, 'STP_APPROVED'));
  const result = await dispatchLetter(r.d, r.id, 'STP');
  if (result === 'REROUTED_TO_HITL') return 'HITL';
  const decision = await latestDecision(r.d.sql, r.id);
  await r.d.sql.transaction(async (tx) => {
    await saveApproval(tx, r.id, 'SYSTEM_STP_AUTO');
    if (decision) await approveDecision(tx, decision.decision_id, 'SYSTEM_STP_AUTO', 'ORC-01');
  });
  return 'DISPATCHED';
};

/** Audit failure: park durably (route NULL + AUDIT_FAILURE), then try to complete recovery once. */
const handleAuditFailure = async (d: OrchestratorDeps, id: string): Promise<PipelineOutcome> => {
  d.log?.('audit_unavailable', { complaint_id: id });
  try {
    await d.sql.transaction((tx) => parkForAuditFailure(tx, id));
  } catch {
    /* the case stays where it is; the sweep re-evaluates it */
  }
  const recovered = await recoverAuditFailures(d, [id]);
  return recovered.includes(id) ? 'HITL' : 'PARKED';
};

/**
 * Moves cases parked by an audit failure into HITL_PENDING with reason AUDIT_FAILURE once MCP-T04 accepts events again.
 * No automatic dispatch can follow: the review row is the only way forward.
 */
export const recoverAuditFailures = async (d: OrchestratorDeps, only?: readonly string[]): Promise<string[]> => {
  const parked = await d.sql.transaction((tx) => parkedForAuditFailure(tx));
  const recovered: string[] = [];
  for (const id of parked) {
    if (only && !only.includes(id)) continue;
    try {
      await routeToHitl(d, id, ['AUDIT_FAILURE']);
      recovered.push(id);
    } catch (e) {
      if (!(e instanceof AuditUnavailableError)) throw e;
    }
  }
  return recovered;
};

export const runPipeline = async (d: OrchestratorDeps, id: string, opts: PipelineOptions = {}): Promise<PipelineResult> => {
  const r: Run = { d, id, t0: monotonic(d), stepPauseMs: opts.step_pause_ms };
  const finish = async (outcome: PipelineOutcome): Promise<PipelineResult> => {
    const f = await loadFacts(d.sql, id);
    return { complaint_id: id, outcome, status: f.c.status, elapsed_ms: Math.round(monotonic(d) - r.t0) };
  };
  try {
    const f = await loadFacts(d.sql, id);
    if (f.c.status === 'RECEIVED') {
      await emit(d, id, 'COMPLAINT_RECEIVED', ORC, { channel: f.c.channel, received_at: f.c.received_at });
    } else if (f.c.status !== 'RETRIAGE_REQUESTED') {
      // RETRIAGE_REQUESTED was already audited by the reviewer action (retriage.ts) before this run starts.
      throw new Error('complaint is not awaiting the pipeline');
    }

    if (!(await stepTriage(r, opts.retriage_hint))) return finish(await failToHitl(r, ['AGENT_FAILURE']));
    if (!(await stepEvidence(r))) return finish(await failToHitl(r, ['AGENT_FAILURE']));
    if (!(await stepPolicy(r))) return finish(await failToHitl(r, ['AGENT_FAILURE']));
    if (!(await stepDraft(r))) return finish(await failToHitl(r, ['AGENT_FAILURE']));
    return finish(await finalGate(r));
  } catch (e) {
    if (e instanceof AuditUnavailableError) return finish(await handleAuditFailure(d, id));
    d.log?.('pipeline_error', { complaint_id: id, error_class: e instanceof Error ? e.name : 'ERROR' });
    try {
      return finish(await failToHitl(r, ['AGENT_FAILURE']));
    } catch (inner) {
      if (inner instanceof AuditUnavailableError) return finish(await handleAuditFailure(d, id));
      throw inner;
    }
  }
};
