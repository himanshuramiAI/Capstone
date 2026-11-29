import { describe, expect, it } from 'vitest';
import {
  BANNED_PHRASES,
  runLetterChecklist,
  type ChecklistCase,
  type ChecklistDecision,
  type ChecklistLetter,
} from '@clearview/shared';

const decision: ChecklistDecision = {
  direct_loss: '35.00',
  di_amount: '25.00',
  interest_amount: '0.00',
  total_redress: '60.00',
};

const goodBody = [
  'Dear Customer,',
  'Our reference for your complaint is CMP-GOLD-0412.',
  'We have upheld your complaint about the duplicate fee.',
  'Redress: direct loss £35.00, distress and inconvenience £25.00, interest £0.00, total £60.00.',
  'If you are not happy with this response you may refer your complaint to the Financial Ombudsman Service within 6 months of our final response, or if we have not responded within 8 weeks.',
  'Yours sincerely, Clearview Bank',
].join('\n');

const letter = (over: Partial<ChecklistLetter> = {}): ChecklistLetter => ({
  type: 'FINAL_RESPONSE',
  body: goodBody,
  ...over,
});

const facts = (over: Partial<ChecklistCase> = {}): ChecklistCase => ({
  complaint_id: 'CMP-GOLD-0412',
  outcome: 'UPHELD',
  vulnerable: false,
  has_vuln_12: false,
  dispatch_at: '2026-03-04T10:00:00Z',
  src_due_at: '2026-03-05T17:30:00Z',
  marker_ids: [],
  ...over,
});

const run = (l = letter(), f = facts(), d = decision) => runLetterChecklist(l, d, f);
const failed = (r: ReturnType<typeof run>) => r.checks.filter((c) => !c.passed).map((c) => c.check_id);

describe('BR-09 letter checklist: a clean letter passes everything', () => {
  it('passes C1 to C8 with score 1.0000 and no mandatory failure', () => {
    const r = run();
    expect(r.checks.map((c) => c.check_id)).toEqual(['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8']);
    expect(failed(r)).toEqual([]);
    expect(r.score).toBe(10000);
    expect(r.mandatory_failure).toBe(false);
  });
});

describe('each check failing alone', () => {
  it('C1 FOS referral rights missing (mandatory)', () => {
    const r = run(letter({ body: goodBody.replace(/Financial Ombudsman Service[^\n]*/, 'Thank you.') }));
    expect(failed(r)).toEqual(['C1']);
    expect(r.mandatory_failure).toBe(true);
  });

  it('C1 requires the 6-month and 8-week wording', () => {
    expect(failed(run(letter({ body: goodBody.replace('8 weeks', 'a while') })))).toEqual(['C1']);
    expect(failed(run(letter({ body: goodBody.replace('6 months', 'some time') })))).toEqual(['C1']);
  });

  it('C2 outcome not stated clearly', () => {
    const r = run(letter({ body: goodBody.replace('We have upheld your complaint about the duplicate fee.', 'Thank you for contacting us.') }));
    expect(failed(r)).toEqual(['C2']);
    expect(r.mandatory_failure).toBe(false);
  });

  it('C2 matches the outcome of the case', () => {
    expect(failed(run(letter(), facts({ outcome: 'NOT_UPHELD' })))).toEqual(['C2']);
    const partial = letter({ body: goodBody.replace('We have upheld', 'We have partially upheld') });
    expect(failed(run(partial, facts({ outcome: 'PARTIALLY_UPHELD' })))).toEqual([]);
  });

  it('C3 redress breakdown must equal the decision exactly (mandatory)', () => {
    const r = run(letter({ body: goodBody.replace('total £60.00', 'total £70.00') }));
    expect(failed(r)).toEqual(['C3']);
    expect(r.mandatory_failure).toBe(true);
  });

  it.each([
    ['direct loss', 'direct loss £35.00', 'direct loss £36.00'],
    ['D&I', 'distress and inconvenience £25.00', 'distress and inconvenience £200.00'],
    ['interest', 'interest £0.00', 'interest £1.00'],
  ])('C3 fails when the %s figure differs', (_n, from, to) => {
    expect(failed(run(letter({ body: goodBody.replace(from, to) })))).toEqual(['C3']);
  });

  it('C3 fails when the breakdown is absent', () => {
    expect(failed(run(letter({ body: goodBody.replace(/Redress:[^\n]*\n/, '') })))).toEqual(['C3']);
  });

  it('C3 fails when prose states any pound amount that is not in the decision', () => {
    const r = run(letter({ body: goodBody.replace('We have upheld', 'We will pay you £999.00 because we have upheld') }));
    expect(failed(r)).toEqual(['C3']);
    expect(r.mandatory_failure).toBe(true);
  });

  it('C4 SRC is valid only on or before src_due_at', () => {
    const src = letter({ type: 'SRC' });
    expect(failed(run(src, facts({ dispatch_at: '2026-03-05T17:30:00Z' })))).toEqual([]);
    expect(failed(run(src, facts({ dispatch_at: '2026-03-05T17:30:01Z' })))).toEqual(['C4']);
    expect(failed(run(letter({ type: 'FINAL_RESPONSE' }), facts({ dispatch_at: '2026-04-01T10:00:00Z' })))).toEqual([]);
  });

  it('C5 complaint reference missing', () => {
    const r = run(letter({ body: goodBody.replace('CMP-GOLD-0412', 'your case') }));
    expect(failed(r)).toEqual(['C5']);
    expect(r.mandatory_failure).toBe(false);
  });

  it('C6 banned defensive or blame wording', () => {
    expect(BANNED_PHRASES.length).toBeGreaterThan(0);
    for (const phrase of BANNED_PHRASES) {
      const r = run(letter({ body: `${goodBody}\nThis was ${phrase}.` }));
      expect(failed(r), phrase).toEqual(['C6']);
    }
  });

  it('C6 is case-insensitive', () => {
    const r = run(letter({ body: `${goodBody}\n${BANNED_PHRASES[0]!.toUpperCase()}` }));
    expect(failed(r)).toEqual(['C6']);
  });
});

describe('C7 vulnerable cases', () => {
  const vuln = (over: Partial<ChecklistCase> = {}) =>
    facts({ vulnerable: true, marker_ids: ['VULN-05'], ...over });
  const sensitive = [
    goodBody,
    'We are sorry to hear about the difficult time you are going through.',
    'You can contact us by phone, by post, in a branch or by email, whichever you prefer.',
  ].join('\n');

  it('C7 passes trivially for non-vulnerable cases', () => {
    expect(failed(run(letter(), facts()))).toEqual([]);
  });

  it('a vulnerable case needs a sensitive acknowledgement and a choice of contact method', () => {
    expect(failed(run(letter({ body: sensitive }), vuln()))).toEqual([]);
    expect(failed(run(letter({ body: goodBody }), vuln()))).toEqual(['C7']);
    expect(failed(run(letter({ body: sensitive.replace(/You can contact us[^\n]*/, '') }), vuln()))).toEqual(['C7']);
    expect(failed(run(letter({ body: sensitive.replace(/We are sorry[^\n]*\n/, '') }), vuln()))).toEqual(['C7']);
  });

  it('VULN-12: no digital-only instructions', () => {
    const digitalOnly = `${sensitive}\nPlease use our mobile app or online banking to reply.`;
    expect(failed(run(letter({ body: digitalOnly }), vuln({ has_vuln_12: true, marker_ids: ['VULN-12'] })))).toEqual(['C7']);
    expect(failed(run(letter({ body: digitalOnly }), vuln()))).toEqual([]);
  });

  it('VULN-12: a digital option alongside a non-digital choice is allowed', () => {
    const both = `${sensitive}\nYou may also use our app if you wish.`;
    expect(failed(run(letter({ body: both }), vuln({ has_vuln_12: true, marker_ids: ['VULN-12'] })))).toEqual([]);
  });

  it('plain-language rule: jargon is rejected for vulnerable cases only', () => {
    const jargon = `${sensitive}\nThis falls under DISP 1.6.2R.`;
    expect(failed(run(letter({ body: jargon }), vuln()))).toEqual(['C7']);
    expect(failed(run(letter({ body: jargon }), facts()))).toEqual([]);
  });
});

describe('C8 privacy: no internal codes, marker ids, confidence values or system names', () => {
  it.each([
    ['marker id', 'VULN-05'],
    ['marker id VULN-12', 'VULN-12'],
    ['the words vulnerable customer', 'We treated you as a vulnerable customer.'],
    ['mixed-case vulnerable customer', 'Vulnerable Customer flag applied.'],
    ['confidence value', 'composite_confidence 0.9123'],
    ['internal code', 'gate_reasons: LOW_CONFIDENCE'],
    ['system name T24', 'Checked in T24.'],
    ['system name CAMS', 'The CAMS record shows'],
    ['system name Verint', 'Verint transcript says'],
    ['Salesforce', 'Salesforce FSC notes'],
    ['agent id', 'AGT-03 decided'],
    ['approval code', 'SYSTEM_STP_AUTO'],
  ])('fails C8 (mandatory) on a %s', (_n, text) => {
    const r = run(letter({ body: `${goodBody}\n${text}` }));
    expect(failed(r)).toContain('C8');
    expect(r.mandatory_failure).toBe(true);
  });

  it('plain words that merely contain a code-like fragment pass', () => {
    expect(failed(run(letter({ body: `${goodBody}\nWe hope this resolves your concern.` })))).toEqual([]);
  });
});

describe('score and mandatory failures', () => {
  it('score is checks_passed / checks_total rounded half-up to four places', () => {
    const r = run(letter({ body: goodBody.replace('We have upheld your complaint about the duplicate fee.', 'Hello.') }));
    expect(r.score).toBe(8750); // 7/8
  });

  it('mandatory failures C1, C3 and C8 set LETTER_COMPLIANCE_FAIL; others do not', () => {
    expect(run(letter({ body: 'nothing useful' })).mandatory_failure).toBe(true);
    expect(run(letter({ body: goodBody.replace('CMP-GOLD-0412', 'ref') })).mandatory_failure).toBe(false);
  });

  it('each check carries a detail string', () => {
    for (const c of run().checks) expect(typeof c.detail).toBe('string');
  });
});
