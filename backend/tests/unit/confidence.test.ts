import { describe, expect, it } from 'vitest';
import {
  compositeConfidence,
  evidenceCompleteness,
  policyConfidence,
  requiredSources,
  selectCapPrecedent,
  windowLimited,
  type SourceResult,
} from '@clearview/shared';

const s = (source: SourceResult['source'], status: SourceResult['status'], window_limited = false): SourceResult => ({
  source,
  status,
  window_limited,
});

describe('BR-08 required sources by issue category', () => {
  it.each([
    ['DUPLICATE_CHARGES_FEES', ['T24', 'CRM']],
    ['ATM_PAYMENT_FAILURE', ['CAMS', 'T24', 'CRM']],
    ['UNAUTHORISED_TRANSACTION', ['CAMS', 'T24', 'CRM']],
    ['MORTGAGE_LOAN_DISPUTE', ['T24', 'CRM']],
    ['ACCOUNT_CLOSURE_SWITCHING', ['T24', 'CRM']],
    ['DATA_PRIVACY', ['CRM']],
  ] as const)('%s requires %j', (cat, expected) => {
    expect(requiredSources(cat, { channel: 'EMAIL', has_transcript_ref: false })).toEqual(expected);
  });

  it('Verint is required only for a call-centre complaint with a transcript_ref', () => {
    expect(requiredSources('DATA_PRIVACY', { channel: 'CALL_CENTRE', has_transcript_ref: true })).toEqual(['CRM', 'VERINT']);
    expect(requiredSources('DATA_PRIVACY', { channel: 'CALL_CENTRE', has_transcript_ref: false })).toEqual(['CRM']);
    expect(requiredSources('DATA_PRIVACY', { channel: 'BRANCH', has_transcript_ref: true })).toEqual(['CRM']);
  });

  it('the CRM is always required', () => {
    expect(requiredSources(undefined, { channel: 'EMAIL', has_transcript_ref: false })).toEqual(['CRM']);
  });
});

describe('BR-08 evidence_completeness', () => {
  const ctx = { channel: 'EMAIL', has_transcript_ref: false } as const;

  it('all required sources AVAILABLE gives 1.0000', () => {
    expect(evidenceCompleteness('DUPLICATE_CHARGES_FEES', ctx, [s('T24', 'AVAILABLE'), s('CRM', 'AVAILABLE')])).toBe(10000);
  });

  it('EMPTY counts 0.5 and UNAVAILABLE counts 0', () => {
    expect(evidenceCompleteness('DUPLICATE_CHARGES_FEES', ctx, [s('T24', 'EMPTY'), s('CRM', 'AVAILABLE')])).toBe(7500);
    expect(evidenceCompleteness('DUPLICATE_CHARGES_FEES', ctx, [s('T24', 'UNAVAILABLE'), s('CRM', 'AVAILABLE')])).toBe(5000);
    expect(evidenceCompleteness('DUPLICATE_CHARGES_FEES', ctx, [s('T24', 'UNAVAILABLE'), s('CRM', 'UNAVAILABLE')])).toBe(0);
  });

  it('a T24 EMPTY caused by the 90-day window counts 0.5 and is flagged window_limited', () => {
    const results = [s('T24', 'EMPTY', true), s('CRM', 'AVAILABLE')];
    expect(evidenceCompleteness('DUPLICATE_CHARGES_FEES', ctx, results)).toBe(7500);
    expect(windowLimited(results)).toBe(true);
    expect(windowLimited([s('T24', 'EMPTY'), s('CRM', 'AVAILABLE')])).toBe(false);
  });

  it('a required source that returned nothing counts as UNAVAILABLE', () => {
    expect(evidenceCompleteness('DUPLICATE_CHARGES_FEES', ctx, [s('CRM', 'AVAILABLE')])).toBe(5000);
  });

  it('non-required sources are ignored', () => {
    expect(
      evidenceCompleteness('DATA_PRIVACY', ctx, [s('CRM', 'AVAILABLE'), s('CAMS', 'UNAVAILABLE'), s('T24', 'UNAVAILABLE')]),
    ).toBe(10000);
  });

  it('rounds the mean half-up to four places (1/3 of 1.0 + 0.5 + 0 = 0.5)', () => {
    expect(
      evidenceCompleteness(
        'ATM_PAYMENT_FAILURE',
        ctx,
        [s('CAMS', 'AVAILABLE'), s('T24', 'EMPTY'), s('CRM', 'UNAVAILABLE')],
      ),
    ).toBe(5000);
  });
});

describe('BR-08 policy_confidence cap', () => {
  it('cap 1.00 when the best precedent combined_score >= 0.70 and outcome matches', () => {
    expect(policyConfidence({ rule_match_score: 9500, best_precedent: { combined_score: 7000, outcome_matches: true } })).toBe(9500);
  });

  it('cap 0.85 when no precedent reaches 0.70', () => {
    expect(policyConfidence({ rule_match_score: 9500, best_precedent: { combined_score: 6999, outcome_matches: true } })).toBe(8500);
    expect(policyConfidence({ rule_match_score: 9500, best_precedent: undefined })).toBe(8500);
  });

  it('cap 0.60 when the best precedent contradicts the proposed outcome', () => {
    expect(policyConfidence({ rule_match_score: 9500, best_precedent: { combined_score: 9000, outcome_matches: false } })).toBe(6000);
  });

  it('takes the minimum of the rule match score and the cap', () => {
    expect(policyConfidence({ rule_match_score: 4000, best_precedent: { combined_score: 9000, outcome_matches: true } })).toBe(4000);
    expect(policyConfidence({ rule_match_score: 4000, best_precedent: undefined })).toBe(4000);
  });

  it('an unavailable index applies the 0.85 cap', () => {
    expect(policyConfidence({ rule_match_score: 10000, best_precedent: undefined })).toBe(8500);
  });
});

// BR-08 [inferred] (user decision, docs/ai-governance-live-validation.md): the cap looks at the best-ranked retrieved precedent that
// agrees with the proposed outcome; only when none agrees does the top precedent (a contradiction) decide.
describe('BR-08 precedent used for the policy_confidence cap', () => {
  const p = (precedent_id: string, outcome: string, similarity: number) => ({ precedent_id, outcome, similarity });

  it('returns undefined when nothing was retrieved', () => {
    expect(selectCapPrecedent([], 'UPHELD')).toBeUndefined();
  });

  it('prefers the best-ranked precedent whose outcome agrees, even when a contradicting one ranks higher', () => {
    const hits = [p('A', 'NOT_UPHELD', 7107), p('B', 'UPHELD', 6761), p('C', 'UPHELD', 6000)];
    expect(selectCapPrecedent(hits, 'UPHELD')).toEqual({ combined_score: 6761, outcome_matches: true });
  });

  it('keeps the top precedent when it already agrees', () => {
    const hits = [p('A', 'UPHELD', 8000), p('B', 'NOT_UPHELD', 7900)];
    expect(selectCapPrecedent(hits, 'UPHELD')).toEqual({ combined_score: 8000, outcome_matches: true });
  });

  it('falls back to the top precedent, as a contradiction, when none agrees', () => {
    const hits = [p('A', 'NOT_UPHELD', 7107), p('B', 'PARTIALLY_UPHELD', 6761)];
    expect(selectCapPrecedent(hits, 'UPHELD')).toEqual({ combined_score: 7107, outcome_matches: false });
  });

  it('a contradiction still caps policy confidence at 0.60 through policyConfidence', () => {
    const best = selectCapPrecedent([p('A', 'NOT_UPHELD', 9000)], 'UPHELD');
    expect(policyConfidence({ rule_match_score: 9500, best_precedent: best })).toBe(6000);
  });

  it('an agreeing precedent below 0.70 still gives the 0.85 cap', () => {
    const best = selectCapPrecedent([p('A', 'NOT_UPHELD', 7107), p('B', 'UPHELD', 6761)], 'UPHELD');
    expect(policyConfidence({ rule_match_score: 9500, best_precedent: best })).toBe(8500);
  });
});

describe('BR-04 composite confidence', () => {
  it('weights 0.25, 0.25, 0.30, 0.20 rounded half-up to four places', () => {
    expect(
      compositeConfidence({ triage_confidence: 10000, evidence_completeness: 10000, policy_confidence: 10000, draft_compliance_score: 10000 }),
    ).toBe(10000);
    expect(
      compositeConfidence({ triage_confidence: 9000, evidence_completeness: 8000, policy_confidence: 7000, draft_compliance_score: 6000 }),
    ).toBe(7550);
  });

  it('rounds a half-way value up (899975 / 100 = 8999.75 -> 9000)', () => {
    expect(
      compositeConfidence({ triage_confidence: 8999, evidence_completeness: 9000, policy_confidence: 9000, draft_compliance_score: 9000 }),
    ).toBe(9000);
  });

  it('rounds an exact .5 up (value 0.89995 -> 0.9000)', () => {
    // 25*a + 25*b + 30*c + 20*d = 899950 gives 8999.50 -> 9000
    expect(
      compositeConfidence({ triage_confidence: 8998, evidence_completeness: 9000, policy_confidence: 9000, draft_compliance_score: 9000 }),
    ).toBe(9000);
  });

  it('a missing component counts as 0', () => {
    expect(compositeConfidence({ triage_confidence: 10000 })).toBe(2500);
    expect(compositeConfidence({})).toBe(0);
  });

  it('rejects out-of-range components', () => {
    expect(() => compositeConfidence({ triage_confidence: 10001 })).toThrow();
    expect(() => compositeConfidence({ triage_confidence: -1 })).toThrow();
    expect(() => compositeConfidence({ triage_confidence: 0.5 })).toThrow();
  });
});
