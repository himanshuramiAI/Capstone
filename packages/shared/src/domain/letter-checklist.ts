// BR-09 letter checklist C1..C8. Deterministic, run on the final text. Score in integer ten-thousandths.
// BANNED_PHRASES and the plain-language/jargon rules are [synthesized] stand-ins (BR-12); see context-studio/letter-language.md.
import type { LetterType, Outcome } from './enums.ts';
import { roundHalfUpToConfidence } from './money.ts';

export interface ChecklistLetter {
  type: LetterType;
  body: string;
}

export interface ChecklistDecision {
  direct_loss: string;
  di_amount: string;
  interest_amount: string;
  total_redress: string;
}

export interface ChecklistCase {
  complaint_id: string;
  outcome: Outcome;
  vulnerable: boolean;
  has_vuln_12: boolean;
  dispatch_at: string;
  src_due_at: string;
  marker_ids: readonly string[];
}

export type CheckId = 'C1' | 'C2' | 'C3' | 'C4' | 'C5' | 'C6' | 'C7' | 'C8';

export interface CheckResult {
  check_id: CheckId;
  passed: boolean;
  detail: string;
}

export interface ChecklistResult {
  checks: CheckResult[];
  /** passed / total, half-up, ten-thousandths. */
  score: number;
  /** True when C1, C3 or C8 failed (gate reason LETTER_COMPLIANCE_FAIL). */
  mandatory_failure: boolean;
}

export const BANNED_PHRASES: readonly string[] = [
  'your own fault',
  'you should have known',
  'we accept no responsibility',
  'as we have already explained',
  'a misunderstanding on your part',
];

const MANDATORY: readonly CheckId[] = ['C1', 'C3', 'C8'];

const money = (label: RegExp, body: string): string | undefined =>
  new RegExp(`${label.source}\\s*£\\s*(\\d+\\.\\d{2})`, 'i').exec(body)?.[1];

const statedOutcome = (body: string): Outcome | undefined => {
  if (/\b(?:not upheld|not uphold|do not uphold|cannot uphold)\b/i.test(body)) return 'NOT_UPHELD';
  if (/\b(?:partially|partly) upheld\b/i.test(body)) return 'PARTIALLY_UPHELD';
  if (/\bupheld\b/i.test(body)) return 'UPHELD';
  return undefined;
};

const c1 = (b: string): CheckResult => {
  const ok = /financial ombudsman service/i.test(b) && /\b6 months\b/i.test(b) && /\b8 weeks\b/i.test(b);
  return { check_id: 'C1', passed: ok, detail: ok ? 'FOS referral rights stated' : 'FOS referral rights incomplete' };
};

const c2 = (b: string, f: ChecklistCase): CheckResult => {
  const stated = statedOutcome(b);
  const ok = stated === f.outcome;
  return { check_id: 'C2', passed: ok, detail: ok ? 'outcome stated' : 'outcome missing or different from the decision' };
};

const c3 = (b: string, d: ChecklistDecision): CheckResult => {
  const found = {
    direct_loss: money(/direct loss/, b),
    di_amount: money(/distress and inconvenience/, b),
    interest_amount: money(/interest/, b),
    total_redress: money(/total/, b),
  };
  // Any other pound amount in the text (for example one a model wrote into prose) is a mismatch with the decision.
  const allowed = new Set([d.direct_loss, d.di_amount, d.interest_amount, d.total_redress]);
  const stray = [...b.matchAll(/£\s*(\d+\.\d{2})/g)].some((m) => !allowed.has(m[1]!));
  const nothingStated = Object.values(found).every((v) => v === undefined);
  if (nothingStated && d.total_redress === '0.00' && !stray) {
    return { check_id: 'C3', passed: true, detail: 'no redress due and none stated' };
  }
  const ok =
    !stray &&
    found.direct_loss === d.direct_loss &&
    found.di_amount === d.di_amount &&
    found.interest_amount === d.interest_amount &&
    found.total_redress === d.total_redress;
  return { check_id: 'C3', passed: ok, detail: ok ? 'redress breakdown matches the decision' : 'redress breakdown missing or different' };
};

const c4 = (l: ChecklistLetter, f: ChecklistCase): CheckResult => {
  const ok = l.type !== 'SRC' || Date.parse(f.dispatch_at) <= Date.parse(f.src_due_at);
  return { check_id: 'C4', passed: ok, detail: ok ? 'timing valid' : 'SRC would be sent after its due time' };
};

const c5 = (b: string, f: ChecklistCase): CheckResult => {
  const ok = b.includes(f.complaint_id);
  return { check_id: 'C5', passed: ok, detail: ok ? 'reference present' : 'complaint reference missing' };
};

const c6 = (b: string): CheckResult => {
  const lower = b.toLowerCase();
  const hit = BANNED_PHRASES.find((p) => lower.includes(p));
  return { check_id: 'C6', passed: hit === undefined, detail: hit === undefined ? 'tone acceptable' : 'defensive or blame wording' };
};

const SENSITIVE = /\b(?:sorry to hear|difficult time|we understand how|we appreciate how)\b/i;
const CONTACT_CHOICES = [/\bby phone\b/i, /\bby telephone\b/i, /\bby post\b/i, /\bin a branch\b/i, /\bby email\b/i, /\bin writing\b/i];
const DIGITAL = /\b(?:app|online|website|digital|internet banking)\b/i;
const DIGITAL_OPTIONAL = /\b(?:also|if you wish|if you prefer|optional|alternatively)\b/i;
const JARGON = /\bDISP\s*\d|\bpursuant\b|\bhereinafter\b|\bnotwithstanding\b|\bFG21\/1\b|\bFCA\b/;

const c7 = (b: string, f: ChecklistCase): CheckResult => {
  if (!f.vulnerable) return { check_id: 'C7', passed: true, detail: 'not applicable' };
  const problems: string[] = [];
  if (!SENSITIVE.test(b)) problems.push('no sensitive acknowledgement');
  if (CONTACT_CHOICES.filter((r) => r.test(b)).length < 2) problems.push('no choice of contact method');
  if (JARGON.test(b)) problems.push('jargon');
  if (f.has_vuln_12) {
    const digitalOnly = b.split(/[.!?\n]+/).some((s) => DIGITAL.test(s) && !DIGITAL_OPTIONAL.test(s));
    if (digitalOnly) problems.push('digital-only instruction');
  }
  return { check_id: 'C7', passed: problems.length === 0, detail: problems.length === 0 ? 'vulnerability-sensitive' : problems.join('; ') };
};

const PRIVACY_PATTERNS: readonly RegExp[] = [
  /\bVULN-\d{2}\b/,
  /vulnerable\s+customer/i,
  /composite_confidence|\bconfidence\b\s*[:=]?\s*\d|\b[01]\.\d{4}\b/i,
  /\b[A-Z]{2,}(?:_[A-Z0-9]+)+\b/,
  /\b[a-z]+(?:_[a-z]+)+\b/,
  /\b(?:T24|CAMS|CRM)\b/,
  /\b(?:verint|salesforce)\b/i,
  /\b(?:AGT|ORC|MCP|INT|BR)-T?\d{2}\b/,
];

const c8 = (b: string): CheckResult => {
  const ok = !PRIVACY_PATTERNS.some((r) => r.test(b));
  return { check_id: 'C8', passed: ok, detail: ok ? 'no internal references' : 'internal reference in customer text' };
};

export const runLetterChecklist = (
  letter: ChecklistLetter,
  decision: ChecklistDecision,
  facts: ChecklistCase,
): ChecklistResult => {
  const b = letter.body;
  const checks = [c1(b), c2(b, facts), c3(b, decision), c4(letter, facts), c5(b, facts), c6(b), c7(b, facts), c8(b)];
  const passed = checks.filter((c) => c.passed).length;
  return {
    checks,
    score: roundHalfUpToConfidence(BigInt(passed), BigInt(checks.length)),
    mandatory_failure: checks.some((c) => !c.passed && MANDATORY.includes(c.check_id)),
  };
};
