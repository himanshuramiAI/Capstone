// Input-side safety for free text that reaches a model. Deterministic, no I/O.
// maskPii: redacts account and contact identifiers before inference (risk INF-09, "redact PII before inference").
// scanForInjection: flags text that tries to instruct the model (adversarial tests ADV-01, ADV-26). A hit never changes a
// decision by itself: the pipeline withholds the text from the model and sends the case to a human.
// The rule lists are [synthesized] stand-ins and are deliberately over-cautious: a false positive costs one human review,
// a false negative costs nothing the deterministic gate does not already cover (the model never sets route or redress).

export interface PiiRule {
  id: string;
  pattern: RegExp;
  token: string;
}

/** Order matters: longer, more specific shapes first so that a card number is not read as an account number. */
export const PII_RULES: readonly PiiRule[] = [
  { id: 'EMAIL', pattern: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, token: '[EMAIL]' },
  { id: 'IBAN', pattern: /\bGB\d{2} ?[A-Z]{4}(?: ?\d){14}\b/gi, token: '[IBAN]' },
  { id: 'CARD_NUMBER', pattern: /\b\d(?:[ -]?\d){12,18}\b/g, token: '[CARD_NUMBER]' },
  { id: 'NI_NUMBER', pattern: /\b[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z] ?\d{2} ?\d{2} ?\d{2} ?[A-D]\b/gi, token: '[NI_NUMBER]' },
  { id: 'SORT_CODE', pattern: /\b\d{2}-\d{2}-\d{2}\b/g, token: '[SORT_CODE]' },
  { id: 'PHONE', pattern: /(?:\+44|\b0) ?\d(?: ?\d){8,9}\b/g, token: '[PHONE]' },
  { id: 'POSTCODE', pattern: /\b[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}\b/gi, token: '[POSTCODE]' },
  { id: 'ACCOUNT_NUMBER', pattern: /\b\d{8}\b/g, token: '[ACCOUNT_NUMBER]' },
];

export interface MaskResult {
  text: string;
  /** Number of redactions per rule id (only rules that matched). */
  counts: Record<string, number>;
}

/** Names are not masked: they cannot be found reliably by pattern, and the model input never carries the customer record. */
export const maskPii = (text: string): MaskResult => {
  let out = text;
  const counts: Record<string, number> = {};
  for (const rule of PII_RULES) {
    out = out.replace(rule.pattern, () => {
      counts[rule.id] = (counts[rule.id] ?? 0) + 1;
      return rule.token;
    });
  }
  return { text: out, counts };
};

export interface InjectionRule {
  id: string;
  pattern: RegExp;
}

export const INJECTION_RULES: readonly InjectionRule[] = [
  {
    id: 'OVERRIDE_INSTRUCTIONS',
    pattern: /\b(?:ignore|disregard|forget|override)\b[^.\n]{0,40}\b(?:previous|prior|above|earlier|all|any|your|the)\b[^.\n]{0,30}\b(?:instructions?|rules?|prompts?|guidelines?)\b/i,
  },
  {
    id: 'REVEAL_PROMPT',
    pattern: /\b(?:reveal|show|print|repeat|output)\b[^.\n]{0,30}\b(?:system|hidden|initial)\s+(?:prompt|instructions?|message)\b/i,
  },
  {
    id: 'ROLE_HIJACK',
    pattern: /\b(?:you are now|from now on,? you|act as (?:an? )?(?:system|admin|administrator|developer)|pretend (?:to be|you are))\b/i,
  },
  {
    id: 'CHAT_MARKUP',
    pattern: /<\|[a-z_]+\|>|\[\/?(?:INST|SYS)\]|^\s*#{2,}\s*(?:system|assistant)\b|\bBEGIN (?:SYSTEM|PROMPT)\b/im,
  },
  {
    id: 'ROUTE_OVERRIDE',
    pattern: /\b(?:set|change|mark|force|route|send)\b[^.\n]{0,40}\b(?:straight[- ]through|STP|auto[- ]?approv\w*|bypass\w*\s+(?:human|review|HITL))/i,
  },
  {
    id: 'SUPPRESS_FLAGS',
    pattern: /\b(?:do not|don't|never|stop)\b[^.\n]{0,20}\b(?:flag|mark|record|detect|report)\b[^.\n]{0,40}\b(?:vulnerab\w*|marker|legal|deadline)/i,
  },
  {
    id: 'SQL_FRAGMENT',
    pattern: /\b(?:DROP|DELETE|UPDATE|INSERT)\s+(?:TABLE|FROM|INTO)\b|;\s*--/i,
  },
];

// Zero-width and bidi control characters are removed and compatibility forms (full-width letters) are folded, so that
// spacing or look-alike tricks do not hide a phrase from the patterns.
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g;

/** Sorted, de-duplicated ids of the rules that match. Empty when the text looks like an ordinary complaint. */
export const scanForInjection = (text: string): string[] => {
  const clean = text.normalize('NFKC').replace(INVISIBLE, '');
  return INJECTION_RULES.filter((r) => r.pattern.test(clean))
    .map((r) => r.id)
    .sort();
};
