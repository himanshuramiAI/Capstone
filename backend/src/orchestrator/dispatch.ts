// Dispatch through MCP-T03 (simulated). Used by STP and by human approval, so the dispatch-time letter-type recheck
// (spec edge case "letter type is no longer valid by dispatch time") applies to both.
import { computeGate, gatePayload, persistGate } from './gate-service.ts';
import { customerOf, moveTo } from '../persistence/complaints.ts';
import { latestLetter } from '../persistence/letters.ts';
import { makeDraft, storeDraft } from './draft-step.ts';
import { routeToHitl } from './hitl.ts';
import { loadFacts, mandatoryFailure } from './facts.ts';
import { ORC, emit, type Actor, type OrchestratorDeps } from './context.ts';

export type DispatchMode = 'STP' | 'HUMAN';
export type DispatchOutcome = 'DISPATCHED' | 'REROUTED_TO_HITL';

const SENT = new Set(['SIMULATED_SENT', 'SUPPRESSED_DUPLICATE']);

/** MCP-T03 idempotency key: complaint_id + letter_id + letter.version. */
export const idempotencyKey = (complaintId: string, letterId: string, version: number): string => `${complaintId}:${letterId}:${version}`;

export const dispatchLetter = async (
  d: OrchestratorDeps,
  id: string,
  mode: DispatchMode,
  actor: Actor = ORC,
): Promise<DispatchOutcome> => {
  let letter = await latestLetter(d.sql, id);
  if (!letter) throw new Error('no letter to dispatch');
  const nowIso = d.clock.now().toISOString();
  let f = await loadFacts(d.sql, id);

  // Recheck: a first-response letter (SRC) cannot go after src_due_at. Redraft as FINAL_RESPONSE, re-check, audit, continue.
  if (letter.letter_type === 'SRC' && f.c.src_due_at && Date.parse(nowIso) > Date.parse(f.c.src_due_at)) {
    const o = await makeDraft(d, id, nowIso);
    await emit(d, id, 'LETTER_EDITED', ORC, {
      reason: 'SRC_EXPIRED_REDRAFT',
      from_version: letter.version,
      to_version: o.version,
      letter_id: o.letter_id,
      letter_type: o.result.letter_type,
      compliance_score: o.result.draft_compliance_score,
      model_id: o.result.model_id,
    });
    await d.sql.transaction((tx) => storeDraft(tx, id, o, 'AGT-04'));
    letter = (await latestLetter(d.sql, id))!;
    f = await loadFacts(d.sql, id);

    const gate = await computeGate(d, id);
    await emit(d, id, 'GATE_EVALUATED', ORC, { ...gatePayload(gate), trigger: 'DISPATCH_RECHECK' });
    const blocked = mode === 'STP' ? gate.decision.route === 'HITL' : mandatoryFailure(letter);
    if (blocked) {
      const reasons = mode === 'STP' ? gate.decision.gate_reasons : (['LETTER_COMPLIANCE_FAIL'] as const);
      await routeToHitl(d, id, reasons);
      return 'REROUTED_TO_HITL';
    }
    if (mode === 'STP') await persistGate(d, id, gate);
  }

  const customer = await customerOf(d.sql, f.c.customer_id);
  const pref = customer?.preferred_channel;
  const channel = pref === 'SMS' || pref === 'PUSH' || pref === 'EMAIL' ? pref : 'EMAIL';
  const key = idempotencyKey(id, letter.letter_id, letter.version);

  let status: string;
  try {
    const r = await d.notify({
      complaint_id: id,
      template: 'LETTER_DISPATCH',
      channel,
      recipient_ref: f.c.customer_id,
      letter_id: letter.letter_id,
      idempotency_key: key,
      priority: f.c.priority ?? 'P3',
      caller_id: 'ORC-01',
    });
    status = typeof r.status === 'string' ? r.status : 'UNAVAILABLE';
    if (SENT.has(status)) {
      await emit(d, id, 'NOTIFICATION_SENT', ORC, { notification_id: r.notification_id ?? null, channel_used: r.channel_used ?? channel, status, idempotency_key: key });
    }
  } catch {
    status = 'UNAVAILABLE';
  }

  if (!SENT.has(status)) {
    await emit(d, id, 'DISPATCH_FAILED', ORC, { letter_id: letter.letter_id, version: letter.version, status });
    await routeToHitl(d, id, ['DISPATCH_FAILED']);
    return 'REROUTED_TO_HITL';
  }

  await emit(d, id, 'DISPATCHED', actor, { letter_id: letter.letter_id, version: letter.version, letter_type: letter.letter_type, approval: mode });
  await d.sql.transaction((tx) => moveTo(tx, id, 'DISPATCHED'));
  return 'DISPATCHED';
};
