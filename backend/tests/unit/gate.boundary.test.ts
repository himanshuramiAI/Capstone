import { describe, expect, it } from 'vitest';
import { deadlineStatus, evaluateGate, type GateInput, type GateReason } from '@clearview/shared';

const base = (over: Partial<GateInput> = {}): GateInput => ({
  components: {
    triage_confidence: 10000,
    evidence_completeness: 10000,
    policy_confidence: 10000,
    draft_compliance_score: 10000,
  },
  total_redress_pence: 6000n,
  applied_marker_count: 0,
  legal_threat: false,
  hardship_lockout: false,
  deadline_status: 'OK',
  outcome: 'UPHELD',
  agent_failure: false,
  audit_failure: false,
  dispatch_failure: false,
  letter_mandatory_failure: false,
  not_upheld_stp_enabled: false,
  evaluated_at: '2026-03-02T09:00:00.000Z',
  ...over,
});

/** Components whose weighted sum is exactly `target` ten-thousandths (all four equal). */
const flat = (v: number) => ({
  triage_confidence: v,
  evidence_completeness: v,
  policy_confidence: v,
  draft_compliance_score: v,
});

describe('BR-04 boundary: composite confidence (G1)', () => {
  it('0.8999 routes HITL with LOW_CONFIDENCE', () => {
    const d = evaluateGate(base({ components: flat(8999) }));
    expect(d.composite_confidence).toBe(8999);
    expect(d.route).toBe('HITL');
    expect(d.gate_reasons).toEqual(['LOW_CONFIDENCE']);
  });

  it('0.9000 passes G1 and routes STP', () => {
    const d = evaluateGate(base({ components: flat(9000) }));
    expect(d.composite_confidence).toBe(9000);
    expect(d.route).toBe('STP');
    expect(d.gate_reasons).toEqual([]);
  });

  it('rounds half-up to four places before comparing (0.89995 becomes 0.9000)', () => {
    // 0.25*t + 0.25*e + 0.30*p + 0.20*d with sum*100 giving a trailing 50: 8999*25+8999*25+9000*30+9000*20 = 899950+... compute
    const comps = {
      triage_confidence: 8999,
      evidence_completeness: 9000,
      policy_confidence: 9000,
      draft_compliance_score: 9000,
    };
    // 25*8999 + 25*9000 + 30*9000 + 20*9000 = 224975 + 675000 = 899975 ; /100 = 8999.75 -> 9000
    const d = evaluateGate(base({ components: comps }));
    expect(d.composite_confidence).toBe(9000);
    expect(d.route).toBe('STP');
  });

  it('weights are 0.25, 0.25, 0.30, 0.20', () => {
    const d = evaluateGate(
      base({
        components: {
          triage_confidence: 10000,
          evidence_completeness: 0,
          policy_confidence: 0,
          draft_compliance_score: 0,
        },
      }),
    );
    expect(d.composite_confidence).toBe(2500);
  });

  it('a missing component counts as 0', () => {
    const d = evaluateGate(base({ components: { triage_confidence: 10000, evidence_completeness: 10000 } }));
    expect(d.composite_confidence).toBe(5000);
    expect(d.components.policy_confidence).toBe(0);
    expect(d.components.draft_compliance_score).toBe(0);
    expect(d.gate_reasons).toContain('LOW_CONFIDENCE');
  });
});

describe('BR-04 boundary: redress (G2)', () => {
  it('GBP 150.00 passes G2', () => {
    const d = evaluateGate(base({ total_redress_pence: 15000n }));
    expect(d.conditions.G2.passed).toBe(true);
    expect(d.route).toBe('STP');
  });

  it('GBP 150.01 fails G2 with REDRESS_OVER_150', () => {
    const d = evaluateGate(base({ total_redress_pence: 15001n }));
    expect(d.conditions.G2.passed).toBe(false);
    expect(d.gate_reasons).toEqual(['REDRESS_OVER_150']);
    expect(d.route).toBe('HITL');
  });
});

describe('BR-04 hard stops (G3, G4, G5)', () => {
  it('one vulnerability marker with otherwise perfect scores fails G3', () => {
    const d = evaluateGate(base({ applied_marker_count: 1 }));
    expect(d.composite_confidence).toBe(10000);
    expect(d.route).toBe('HITL');
    expect(d.gate_reasons).toEqual(['VULNERABILITY']);
    expect(d.p1_triggers).toEqual(['VULNERABILITY']);
  });

  it('deadline remaining 48h00m passes G5 and 47h59m fails with DEADLINE_ALERT', () => {
    const due = '2026-04-27T09:00:00Z';
    const ok = evaluateGate(base({ deadline_status: statusWithRemaining(due, 48 * 3600_000) }));
    expect(ok.conditions.G5.passed).toBe(true);
    const alert = evaluateGate(base({ deadline_status: statusWithRemaining(due, 48 * 3600_000 - 60_000) }));
    expect(alert.conditions.G5.passed).toBe(false);
    expect(alert.gate_reasons).toEqual(['DEADLINE_ALERT']);
    expect(alert.p1_triggers).toEqual(['DEADLINE_UNDER_48H']);
  });

  it('a breached deadline fails G5 the same way', () => {
    const d = evaluateGate(base({ deadline_status: 'BREACHED' }));
    expect(d.gate_reasons).toEqual(['DEADLINE_ALERT']);
  });

  it('legal threat fails G4 and is a P1 trigger', () => {
    const d = evaluateGate(base({ legal_threat: true }));
    expect(d.gate_reasons).toEqual(['LEGAL_THREAT']);
    expect(d.p1_triggers).toEqual(['LEGAL_THREAT']);
  });

  it('hardship lockout is recorded as a P1 trigger but is not a gate condition', () => {
    const d = evaluateGate(base({ hardship_lockout: true }));
    expect(d.p1_triggers).toEqual(['HARDSHIP_LOCKOUT']);
  });

  it('no confidence or amount can override a hard stop', () => {
    const d = evaluateGate(base({ components: flat(10000), total_redress_pence: 0n, legal_threat: true, applied_marker_count: 2 }));
    expect(d.route).toBe('HITL');
    expect(d.gate_reasons).toEqual(['VULNERABILITY', 'LEGAL_THREAT']);
  });
});

describe('each of G1 to G8 failing alone yields exactly its reason code', () => {
  const cases: Array<[string, Partial<GateInput>, GateReason[]]> = [
    ['G1', { components: flat(8999) }, ['LOW_CONFIDENCE']],
    ['G2', { total_redress_pence: 15001n }, ['REDRESS_OVER_150']],
    ['G3', { applied_marker_count: 3 }, ['VULNERABILITY']],
    ['G4', { legal_threat: true }, ['LEGAL_THREAT']],
    ['G5', { deadline_status: 'ALERT' }, ['DEADLINE_ALERT']],
    ['G6', { outcome: 'NOT_UPHELD' }, ['NOT_UPHELD_REVIEW']],
    ['G6 partial', { outcome: 'PARTIALLY_UPHELD' }, ['NOT_UPHELD_REVIEW']],
    ['G7 agent', { agent_failure: true }, ['AGENT_FAILURE']],
    ['G7 audit', { audit_failure: true }, ['AUDIT_FAILURE']],
    ['G7 dispatch', { dispatch_failure: true }, ['DISPATCH_FAILED']],
    ['G8', { letter_mandatory_failure: true }, ['LETTER_COMPLIANCE_FAIL']],
  ];
  it.each(cases)('%s', (_n, over, reasons) => {
    const d = evaluateGate(base(over));
    expect(d.route).toBe('HITL');
    expect(d.gate_reasons).toEqual(reasons);
  });

  it('every failed condition is recorded, in G1..G8 order', () => {
    const d = evaluateGate(
      base({
        components: flat(5000),
        total_redress_pence: 99999n,
        applied_marker_count: 1,
        legal_threat: true,
        deadline_status: 'ALERT',
        outcome: 'NOT_UPHELD',
        agent_failure: true,
        audit_failure: true,
        dispatch_failure: true,
        letter_mandatory_failure: true,
      }),
    );
    expect(d.gate_reasons).toEqual([
      'LOW_CONFIDENCE',
      'REDRESS_OVER_150',
      'VULNERABILITY',
      'LEGAL_THREAT',
      'DEADLINE_ALERT',
      'NOT_UPHELD_REVIEW',
      'AGENT_FAILURE',
      'AUDIT_FAILURE',
      'DISPATCH_FAILED',
      'LETTER_COMPLIANCE_FAIL',
    ]);
    for (const k of ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8'] as const) {
      expect(d.conditions[k].passed).toBe(false);
    }
  });

  it('gate_reasons is empty if and only if route is STP', () => {
    expect(evaluateGate(base()).gate_reasons).toEqual([]);
    expect(evaluateGate(base()).route).toBe('STP');
    expect(evaluateGate(base({ legal_threat: true })).gate_reasons.length).toBeGreaterThan(0);
  });
});

describe('NC-3: NOT_UPHELD routing is a single switch', () => {
  it('defaults to HITL for NOT_UPHELD and PARTIALLY_UPHELD', () => {
    expect(evaluateGate(base({ outcome: 'NOT_UPHELD' })).route).toBe('HITL');
    expect(evaluateGate(base({ outcome: 'PARTIALLY_UPHELD' })).route).toBe('HITL');
  });

  it('flipping NOT_UPHELD_STP_ENABLED is the only change needed to open STP', () => {
    const closed = evaluateGate(base({ outcome: 'NOT_UPHELD' }));
    const open = evaluateGate(base({ outcome: 'NOT_UPHELD', not_upheld_stp_enabled: true }));
    expect(closed.route).toBe('HITL');
    expect(open.route).toBe('STP');
  });

  it('a missing outcome never passes G6', () => {
    expect(evaluateGate(base({ outcome: undefined })).gate_reasons).toEqual(['NOT_UPHELD_REVIEW']);
  });
});

describe('the model can never set route', () => {
  it('a route smuggled into the input is ignored', () => {
    const input = { ...base({ legal_threat: true }), route: 'STP' } as unknown as GateInput;
    expect(evaluateGate(input).route).toBe('HITL');
  });

  it('echoes components, total and evaluated_at', () => {
    const d = evaluateGate(base());
    expect(d.total_redress).toBe('60.00');
    expect(d.evaluated_at).toBe('2026-03-02T09:00:00.000Z');
    expect(d.components.triage_confidence).toBe(10000);
  });
});

// exercises the real deadlineStatus with a given remaining time
function statusWithRemaining(dueIso: string, remainingMs: number) {
  return deadlineStatus(dueIso, new Date(Date.parse(dueIso) - remainingMs).toISOString());
}
