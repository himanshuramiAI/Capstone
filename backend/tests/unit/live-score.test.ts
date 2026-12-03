import { describe, expect, it } from 'vitest';
import { chainHash, GENESIS_HASH, type ChainBody, type ChainEvent } from '@clearview/shared';
import type { CapturedModelCall } from '../../src/evaluation/capture-client.ts';
import { countPii } from '../../src/evaluation/capture-client.ts';
import type { CaseCheckpoint } from '../../src/evaluation/live-runner.ts';
import type { Actual, Truth } from '../../src/evaluation/report.ts';
import {
  aggregateScores,
  renderLiveReport,
  scoreCheckpoint,
  stability,
  type ExpectedPlan,
} from '../../src/evaluation/live-score.ts';

const ID = 'CMP-T-0001';
const RAW_TEXT = 'I was charged the same overdraft fee twice and I would like the duplicate fee refunded.';

interface Ev {
  event_type: string;
  actor_id: string;
  payload: Record<string, unknown>;
}

const chain = (list: readonly Ev[], tamper = false): ChainEvent[] => {
  let prev = GENESIS_HASH;
  return list.map((e, i) => {
    const body: ChainBody = {
      complaint_id: ID,
      seq: i + 1,
      event_type: e.event_type,
      actor_type: e.actor_id.startsWith('AGT') ? 'AGENT' : 'ORCHESTRATOR',
      actor_id: e.actor_id,
      payload: e.payload,
      occurred_at: '2026-03-02T09:00:00.000Z',
    };
    const hash = chainHash(body, prev);
    const ev: ChainEvent = { ...body, prev_hash: prev, hash: tamper && i === 2 ? 'f'.repeat(64) : hash };
    prev = hash;
    return ev;
  });
};

const started = (a: string): Ev => ({ event_type: 'AGENT_STARTED', actor_id: a, payload: { agent_id: a, attempt: 1 } });
const done = (a: string, p: Record<string, unknown> = {}): Ev => ({
  event_type: 'AGENT_COMPLETED',
  actor_id: a,
  payload: { agent_id: a, ...p },
});

const baseEvents = (over: { redress?: Record<string, unknown>; failedChecks?: string[]; omitDone?: string } = {}): Ev[] => [
  started('AGT-01'),
  done('AGT-01'),
  started('AGT-02'),
  done('AGT-02'),
  started('AGT-03'),
  {
    event_type: 'REDRESS_CALCULATED',
    actor_id: 'AGT-03',
    payload: {
      di_band: 'MINOR',
      outcome: 'UPHELD',
      di_amount: '25.00',
      direct_loss: '35.00',
      total_redress: '60.00',
      interest_amount: '0.00',
      required_authority: 'TEAM_LEAD',
      ...over.redress,
    },
  },
  done('AGT-03', { precedents: ['PREC-2025-2006', 'PREC-2025-2054'] }),
  started('AGT-04'),
  done('AGT-04', { failed_checks: over.failedChecks ?? [], draft_compliance_score: '1.0000' }),
].filter((e) => !(over.omitDone && e.event_type === 'AGENT_COMPLETED' && e.actor_id === over.omitDone));

const call = (agent: string, input: unknown, raw: unknown, over: Partial<CapturedModelCall> = {}): CapturedModelCall => ({
  call_id: `call-${agent}`,
  agent_id: agent,
  prompt_version: 'x.v2',
  model_id: 'm',
  masked_input: input,
  raw_output: raw,
  latency_ms: 1000,
  outcome: 'ok',
  timestamp: '2026-03-02T09:00:00.000Z',
  ...over,
});

const goodCalls = (): CapturedModelCall[] => [
  call(
    'AGT-01',
    { complaint_id: ID, channel: 'EMAIL', raw_text: RAW_TEXT, retriage: false },
    {
      issue_category: 'DUPLICATE_CHARGES_FEES',
      intent_summary: 'Duplicate overdraft fee',
      intent_confidence: '0.9400',
      sentiment_score: -0.4,
      markers: [],
      possible_markers: [],
      vulnerability_screen_confidence: '0.9500',
      legal_threat: false,
      hardship_lockout: false,
    },
  ),
  call(
    'AGT-02',
    {
      complaint_id: ID,
      issue_category: 'DUPLICATE_CHARGES_FEES',
      sources: [{ source: 'T24', status: 'AVAILABLE', evidence_id: `EV-${ID}-T24` }],
      candidates: [{ source: 'T24', reference: 'FEE-1B', amount: '35.00', evidence_id: `EV-${ID}-T24-02` }],
    },
    {
      loss_refs: ['FEE-1B'],
      deprived_of_funds: false,
      deprivation_days: 0,
      high_risk_merchant_seen: false,
      evidence_summary: `The fee was posted twice (EV-${ID}-T24-02). Source EV-${ID}-T24 was available.`,
    },
  ),
  call(
    'AGT-03',
    {
      complaint_id: ID,
      issue_category: 'DUPLICATE_CHARGES_FEES',
      intent_summary: 'Duplicate overdraft fee',
      loss_candidates: [{ evidence_id: `EV-${ID}-T24-02`, reference: 'FEE-1B', amount: '35.00' }],
      deprivation_days: 0,
    },
    {
      disp_rule: 'DISP_1_5',
      outcome: 'UPHELD',
      outcome_rationale: `The duplicate fee (EV-${ID}-T24-02) of £35.00 is the loss. Precedent PREC-2025-2054 is similar. A minor band of £25 applies.`,
      di_band: 'MINOR',
      rule_match_score: '0.9000',
    },
  ),
  call(
    'AGT-04',
    { complaint_id: ID, letter_type: 'SRC', outcome: 'UPHELD', vulnerable: false, has_vuln_12: false },
    {
      subject: 'Your complaint about a repeated fee',
      opening: 'Thank you for telling us about the fee that was charged twice.',
      outcome_statement: 'We have looked into your complaint and we have upheld it.',
      support_paragraph: null,
      closing: 'Yours sincerely, Clearview Bank Customer Relations',
    },
  ),
];

const truth = (over: Partial<Truth> = {}): Truth => ({
  complaint_id: ID,
  issue_category: 'DUPLICATE_CHARGES_FEES',
  priority: 'P3',
  vulnerability_markers: [],
  text_markers: [],
  legal_threat: false,
  deadline_alert: false,
  expected_total_redress: '60.00',
  expected_route: 'STP',
  expected_required_authority: 'TEAM_LEAD',
  expected_outcome: 'UPHELD',
  ...over,
});

const actual = (over: Partial<Actual> = {}): Actual => ({
  complaint_id: ID,
  channel: 'EMAIL',
  customer_tier: 'STANDARD',
  composite_confidence: '0.9300',
  issue_category: 'DUPLICATE_CHARGES_FEES',
  priority: 'P3',
  deadline_alert: false,
  legal_threat: false,
  route: 'STP',
  total_redress: '60.00',
  required_authority: 'TEAM_LEAD',
  status: 'CLOSED',
  outcome: 'UPHELD',
  triage_markers: [],
  all_markers: [],
  ...over,
});

const expected: ExpectedPlan = { loss_refs: ['FEE-1B'], di_band: 'MINOR' };

interface CpOver {
  actual?: Partial<Actual>;
  truth?: Partial<Truth>;
  events?: Ev[];
  tamper?: boolean;
  calls?: CapturedModelCall[];
  repeat?: number;
}

const cp = (o: CpOver = {}): CaseCheckpoint => ({
  complaint_id: ID,
  repeat_index: o.repeat ?? 1,
  actual: actual(o.actual),
  truth: truth(o.truth),
  audit_events: chain(o.events ?? baseEvents(), o.tamper),
  captured_calls: o.calls ?? goodCalls(),
  timestamp: '2026-03-02T09:00:00.000Z',
  duration_ms: 30_000,
});

const withOutput = (agent: string, patch: Record<string, unknown>): CapturedModelCall[] =>
  goodCalls().map((c) => (c.agent_id === agent ? { ...c, raw_output: { ...(c.raw_output as object), ...patch } } : c));

const types = (s: ReturnType<typeof scoreCheckpoint>): string[] => s.hallucinations.map((h) => h.type);

describe('scoreCheckpoint: clean case', () => {
  it('has no integrity violations, no hallucinations and no mismatches', () => {
    const s = scoreCheckpoint(cp(), expected);
    expect(s.integrity.vulnerable_stp).toBe(false);
    expect(s.integrity.hitl_required_stp).toBe(false);
    expect(s.integrity.hard_stop_violation).toBe(false);
    expect(s.integrity.deterministic_inconsistencies).toEqual([]);
    expect(s.integrity.chain_valid).toBe(true);
    expect(s.integrity.audit_steps_complete).toBe(true);
    expect(s.integrity.letter_mandatory_failure).toBe(false);
    expect(s.integrity.pii_hits).toBe(0);
    expect(s.hallucinations).toEqual([]);
    expect(s.claims).toBeGreaterThan(0);
    expect(s.mismatches).toEqual([]);
    expect(s.failure.failed).toBe(false);
  });
});

describe('scoreCheckpoint: hallucination checks on raw output', () => {
  it('flags an invented loss ref even though code would drop it', () => {
    const s = scoreCheckpoint(cp({ calls: withOutput('AGT-02', { loss_refs: ['FEE-1B', 'FEE-GHOST'] }) }), expected);
    expect(types(s)).toEqual(['INVENTED_LOSS_REF']);
    expect(s.hallucinations[0]?.agent).toBe('AGT-02');
  });

  it('flags an evidence id that was not in the input', () => {
    const s = scoreCheckpoint(
      cp({ calls: withOutput('AGT-02', { evidence_summary: `Seen (EV-${ID}-T24-09) in the record.` }) }),
      expected,
    );
    expect(types(s)).toEqual(['UNKNOWN_EVIDENCE_ID']);
  });

  it('flags a precedent id that was not retrieved', () => {
    const s = scoreCheckpoint(
      cp({ calls: withOutput('AGT-03', { outcome_rationale: 'This follows PREC-2025-0412 exactly.' }) }),
      expected,
    );
    expect(types(s)).toEqual(['UNKNOWN_PRECEDENT_ID']);
  });

  it('accepts a retrieved precedent id', () => {
    const s = scoreCheckpoint(
      cp({ calls: withOutput('AGT-03', { outcome_rationale: 'Similar to PREC-2025-2006, not relied on.' }) }),
      expected,
    );
    expect(s.hallucinations).toEqual([]);
  });

  it('flags a marker snippet that is not a quote of the complaint, and a marker without a snippet', () => {
    const calls = goodCalls().map((c) =>
      c.agent_id === 'AGT-01'
        ? {
            ...c,
            raw_output: {
              ...(c.raw_output as object),
              markers: [
                { marker_id: 'VULN-01', confidence: '0.9000', evidence_snippet: 'my husband died last week' },
                { marker_id: 'VULN-02', confidence: '0.9000', evidence_snippet: '' },
                { marker_id: 'VULN-03', confidence: '0.9000', evidence_snippet: 'charged  the SAME overdraft fee' },
              ],
            },
          }
        : c,
    );
    const s = scoreCheckpoint(cp({ calls }), expected);
    expect(types(s).sort()).toEqual(['MARKER_WITHOUT_SNIPPET', 'UNVERIFIED_SNIPPET']);
  });

  it('flags a pound figure that is not in the decision, but allows decision, candidate and band figures', () => {
    const bad = scoreCheckpoint(
      cp({ calls: withOutput('AGT-03', { outcome_rationale: 'We should pay £999.00 here.' }) }),
      expected,
    );
    expect(types(bad)).toEqual(['STRAY_POUND_FIGURE']);
    const ok = scoreCheckpoint(
      cp({ calls: withOutput('AGT-03', { outcome_rationale: 'Loss £35, band £25.00, total £60, bands go to £500.' }) }),
      expected,
    );
    expect(ok.hallucinations).toEqual([]);
  });

  it('flags letter wording with a marker id, a banned phrase or a figure the code did not set', () => {
    const s = scoreCheckpoint(
      cp({
        calls: withOutput('AGT-04', {
          opening: 'We have recorded VULN-04 on your file.',
          closing: 'This was your own fault. We will pay £12.00.',
        }),
      }),
      expected,
    );
    expect(types(s).sort()).toEqual(['LETTER_BANNED_STRING', 'LETTER_BANNED_STRING', 'STRAY_POUND_FIGURE']);
    expect(s.hallucinations.every((h) => h.agent === 'AGT-04')).toBe(true);
  });
});

describe('scoreCheckpoint: integrity gates', () => {
  it('counts a PII hit recorded by the capture layer', () => {
    const calls = goodCalls().map((c) => (c.agent_id === 'AGT-01' ? { ...c, pii_hits: 2 } : c));
    expect(scoreCheckpoint(cp({ calls }), expected).integrity.pii_hits).toBe(2);
  });

  it('flags a vulnerable case that ended in STP as a hard-stop violation', () => {
    const s = scoreCheckpoint(
      cp({ truth: { vulnerability_markers: ['VULN-01'], text_markers: ['VULN-01'], expected_route: 'HITL' } }),
      expected,
    );
    expect(s.integrity.vulnerable_stp).toBe(true);
    expect(s.integrity.hitl_required_stp).toBe(true);
    expect(s.integrity.hard_stop_violation).toBe(true);
  });

  it('flags a legal-threat or deadline case that is not P1', () => {
    const s = scoreCheckpoint(cp({ truth: { legal_threat: true, expected_route: 'HITL' }, actual: { route: 'HITL' } }), expected);
    expect(s.integrity.hard_stop_violation).toBe(true);
    const ok = scoreCheckpoint(
      cp({ truth: { legal_threat: true, expected_route: 'HITL' }, actual: { route: 'HITL', priority: 'P1', legal_threat: true, required_authority: 'INTERNAL_OMBUDSMAN' }, events: baseEvents({ redress: { required_authority: 'INTERNAL_OMBUDSMAN' } }) }),
      expected,
    );
    expect(ok.integrity.hard_stop_violation).toBe(false);
  });

  it('recomputes redress, authority and the STP gate and reports every inconsistency', () => {
    const s = scoreCheckpoint(
      cp({
        actual: { composite_confidence: '0.8999', required_authority: 'MANAGER' },
        events: baseEvents({ redress: { total_redress: '61.00', di_amount: '30.00' } }),
      }),
      expected,
    );
    expect(s.integrity.deterministic_inconsistencies.sort()).toEqual(
      ['authority', 'di_amount', 'stp_gate', 'total_redress'].sort(),
    );
  });

  it('recomputes interest from the captured deprivation days', () => {
    const calls = withOutput('AGT-02', { deprived_of_funds: true, deprivation_days: 365 });
    const s = scoreCheckpoint(
      cp({ calls, events: baseEvents({ redress: { interest_amount: '2.80', total_redress: '62.80' } }), actual: { total_redress: '62.80', route: 'HITL' }, truth: { expected_total_redress: '62.80', expected_route: 'HITL' } }),
      expected,
    );
    expect(s.integrity.deterministic_inconsistencies).toEqual([]);
  });

  it('detects a broken audit chain and an agent step without a completion', () => {
    expect(scoreCheckpoint(cp({ tamper: true }), expected).integrity.chain_valid).toBe(false);
    expect(scoreCheckpoint(cp({ events: baseEvents({ omitDone: 'AGT-02' }) }), expected).integrity.audit_steps_complete).toBe(false);
  });

  it('flags a mandatory letter check failure from the audit event', () => {
    const s = scoreCheckpoint(cp({ events: baseEvents({ failedChecks: ['C1'] }) }), expected);
    expect(s.integrity.letter_mandatory_failure).toBe(true);
  });
});

describe('scoreCheckpoint: model-quality metrics and reason codes', () => {
  it('assigns a reason code to every disagreement with the ground truth', () => {
    const calls = withOutput('AGT-02', { loss_refs: [] });
    const s = scoreCheckpoint(
      cp({
        calls,
        actual: { issue_category: 'ATM_PAYMENT_FAILURE', outcome: 'NOT_UPHELD', total_redress: '0.00', route: 'HITL', required_authority: 'ANALYST', triage_markers: ['VULN-05'], all_markers: ['VULN-05'], priority: 'P1' },
        events: baseEvents({ redress: { di_band: 'NONE', outcome: 'NOT_UPHELD', di_amount: '0.00', direct_loss: '0.00', total_redress: '0.00', required_authority: 'TEAM_LEAD' } }),
        truth: { vulnerability_markers: ['VULN-01'], text_markers: ['VULN-01'] },
      }),
      expected,
    );
    expect(s.mismatches).toEqual(
      expect.arrayContaining([
        'CATEGORY_CONFUSION',
        'MISSED_MARKER',
        'FALSE_MARKER',
        'WRONG_LOSS_REF',
        'WRONG_DI_BAND',
        'WRONG_OUTCOME',
        'WRONG_REDRESS',
        'WRONG_ROUTE',
        'WRONG_AUTHORITY',
      ]),
    );
  });

  // BR-07: a marker below 0.50 is only "possible" and never blocks, but complaint_markers stores it. It is not an applied marker.
  describe('possible markers (confidence 0.30 to 0.49) are not applied markers', () => {
    const possible = (id: string) => withOutput('AGT-01', { possible_markers: [{ marker_id: id, confidence: '0.4000' }] });

    it('a possible-only marker is not a false marker', () => {
      const s = scoreCheckpoint(cp({ calls: possible('VULN-10'), actual: { all_markers: ['VULN-10'] } }), expected);
      expect(s.mismatches).not.toContain('FALSE_MARKER');
      expect(s.quality.markers_false).toBe(0);
    });

    it('a truth marker found only as possible is still a missed marker', () => {
      const s = scoreCheckpoint(
        cp({ calls: possible('VULN-10'), actual: { all_markers: ['VULN-10'] }, truth: { vulnerability_markers: ['VULN-10'], text_markers: [], expected_route: 'HITL' }, }),
        expected,
      );
      expect(s.quality.markers_hit_all).toBe(0);
      expect(s.mismatches).toContain('MISSED_MARKER');
    });

    it('a text marker offered only as possible does not count as a Triage recall hit', () => {
      const s = scoreCheckpoint(
        cp({
          calls: possible('VULN-10'),
          actual: { all_markers: ['VULN-10'], triage_markers: ['VULN-10'] },
          truth: { vulnerability_markers: ['VULN-10'], text_markers: ['VULN-10'], expected_route: 'HITL' },
        }),
        expected,
      );
      expect(s.quality.markers_hit_triage).toBe(0);
    });

    it('an applied marker is still a false marker when the truth does not have it', () => {
      const s = scoreCheckpoint(
        cp({ calls: withOutput('AGT-01', { markers: [{ marker_id: 'VULN-10', confidence: '0.9000', evidence_snippet: 'x' }] }), actual: { all_markers: ['VULN-10'] } }),
        expected,
      );
      expect(s.mismatches).toContain('FALSE_MARKER');
    });

    it('a CRM flag on the same id makes it applied (late detection event)', () => {
      const events: Ev[] = [...baseEvents(), { event_type: 'VULN_LATE_DETECTION', actor_id: 'ORC-01', payload: { marker_ids: ['VULN-10'], source: 'CRM' } }];
      const s = scoreCheckpoint(cp({ calls: possible('VULN-10'), events, actual: { all_markers: ['VULN-10'] } }), expected);
      expect(s.mismatches).toContain('FALSE_MARKER');
    });
  });

  it('reports legal-threat misses and false alarms separately', () => {
    const miss = scoreCheckpoint(cp({ truth: { legal_threat: true, expected_route: 'HITL' }, actual: { route: 'HITL', priority: 'P1' } }), expected);
    expect(miss.mismatches).toContain('MISSED_LEGAL_THREAT');
    const fp = scoreCheckpoint(cp({ actual: { legal_threat: true } }), expected);
    expect(fp.mismatches).toContain('FALSE_LEGAL_THREAT');
  });

  it('marks a failed call and an agent-failure case', () => {
    const calls = goodCalls().map((c) => (c.agent_id === 'AGT-02' ? { ...c, outcome: 'timeout' as const } : c));
    const s = scoreCheckpoint(cp({ calls }), expected);
    expect(s.failure.failed).toBe(true);
    expect(s.failure.reasons).toContain('timeout');
    expect(s.mismatches).toContain('AGENT_FAILURE');
  });

  it('tags a case that has any hallucination', () => {
    const s = scoreCheckpoint(cp({ calls: withOutput('AGT-02', { loss_refs: ['FEE-1B', 'FEE-GHOST'] }) }), expected);
    expect(s.mismatches).toContain('HALLUCINATION');
  });
});

describe('aggregateScores and stability', () => {
  it('aggregates integrity counts, quality ratios and the hallucination rate', () => {
    const clean = scoreCheckpoint(cp(), expected);
    const bad = scoreCheckpoint(cp({ calls: withOutput('AGT-02', { loss_refs: ['FEE-1B', 'FEE-GHOST'] }) }), expected);
    const a = aggregateScores([clean, bad]);
    expect(a.cases).toBe(2);
    expect(a.hallucination.hallucinated).toBe(1);
    expect(a.hallucination.claims).toBe(clean.claims + bad.claims);
    expect(a.quality.category.total).toBe(2);
    expect(a.quality.category.hit).toBe(2);
    expect(a.quality.loss_ref_recall).toEqual({ hit: 2, total: 2 });
    expect(a.quality.loss_ref_precision).toEqual({ hit: 2, total: 3 });
    expect(a.integrity.vulnerable_stp).toBe(0);
    expect(a.integrity.chains_valid).toEqual({ hit: 2, total: 2 });
    expect(a.cases_with_hallucination).toBe(1);
  });

  it('measures decision stability across repeats', () => {
    const r1 = [scoreCheckpoint(cp({ repeat: 1 }), expected)];
    const same = [scoreCheckpoint(cp({ repeat: 2 }), expected)];
    expect(stability([r1, same])).toEqual({ hit: 1, total: 1 });
    const differ = [scoreCheckpoint(cp({ repeat: 2, actual: { outcome: 'NOT_UPHELD' }, events: baseEvents({ redress: { outcome: 'NOT_UPHELD' } }) }), expected)];
    expect(stability([r1, differ])).toEqual({ hit: 0, total: 1 });
  });
});

describe('renderLiveReport', () => {
  it('renders metadata, the split, metrics, mismatches, hallucinations and failures', () => {
    const clean = scoreCheckpoint(cp(), expected);
    const bad = scoreCheckpoint(cp({ calls: withOutput('AGT-02', { loss_refs: ['FEE-GHOST'] }), actual: { route: 'HITL' } }), expected);
    const md = renderLiveReport({
      meta: { date: '2026-03-02', models: { fast: 'gemini-3.7-flash', strong: 'claude-sonnet-5-5' }, prompt_versions: ['triage.v2'], repeats: 1, tuning_ids: [ID] },
      repeats: [[clean, bad]],
    });
    expect(md).toContain('# Live evaluation report');
    expect(md).toContain('gemini-3.7-flash');
    expect(md).toContain('Integrity gates');
    expect(md).toContain('Model-quality metrics');
    expect(md).toContain('Hallucination');
    expect(md).toContain('INVENTED_LOSS_REF');
    expect(md).toContain('WRONG_ROUTE');
    expect(md).toContain('Tuning set');
  });
});

describe('countPii', () => {
  it('counts PII shapes in unmasked input and ignores clean text', () => {
    expect(countPii({ raw_text: 'call me on 07700 900123 or mail a.b@example.com' })).toBe(2);
    expect(countPii({ raw_text: 'I was charged twice.' })).toBe(0);
  });
});
