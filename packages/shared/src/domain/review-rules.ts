// BR-10 reviewer action rules. Pure and deterministic: no I/O. Money is integer pence; the model has no part in any of this.
import { DI_BAND_PENCE, GATE_REASONS, authorityLevel, type Authority, type DiBand, type GateReason } from './enums.ts';
import { formatPence, parsePence } from './money.ts';
import { requiredAuthority } from './authority.ts';

/** Justification note for a redress override: at least 20 characters (data-model RedressDecision.override_note, BR-10 [inferred]). */
export const OVERRIDE_NOTE_MIN_CHARS = 20;
/** At most two re-triages per case; the third request must escalate (BR-10 [inferred]). */
export const RETRIAGE_LIMIT = 2;

export const isValidOverrideNote = (note: string): boolean => note.trim().length >= OVERRIDE_NOTE_MIN_CHARS;
export const retriageAllowed = (retriageCount: number): boolean => retriageCount < RETRIAGE_LIMIT;

export interface OverrideInput {
  di_band: DiBand;
  /** Decimal pounds with two places, for example "35.00". */
  direct_loss: string;
  interest_amount: string;
  legal_threat: boolean;
  vulnerable: boolean;
}

export interface Breakdown {
  direct_loss: string;
  di_amount: string;
  interest_amount: string;
  total_redress: string;
}

export interface OverrideResult extends Breakdown {
  total_pence: bigint;
  required_authority: Authority;
}

/** total = direct loss + D&I band amount + interest, exact pence; the required authority is recomputed from the new total. */
export const computeOverride = (i: OverrideInput): OverrideResult => {
  const loss = parsePence(i.direct_loss);
  const interest = parsePence(i.interest_amount);
  const di = DI_BAND_PENCE[i.di_band];
  const total = loss + di + interest;
  return {
    direct_loss: formatPence(loss),
    di_amount: formatPence(di),
    interest_amount: formatPence(interest),
    total_redress: formatPence(total),
    total_pence: total,
    required_authority: requiredAuthority({ total_pence: total, legal_threat: i.legal_threat, vulnerable: i.vulnerable }),
  };
};

/** An override or letter edit can add gate reasons but never remove one. Result is in canonical enum order. */
export const mergeGateReasons = (prior: readonly GateReason[], next: readonly GateReason[]): GateReason[] => {
  const all = new Set<GateReason>([...prior, ...next]);
  return GATE_REASONS.filter((r) => all.has(r));
};

/** If the new required authority exceeds the actor's role the case stays in HITL, reassigned to that level. */
export const overrideDisposition = (actor: Authority, newRequired: Authority): 'RETAINED' | 'REASSIGNED' =>
  authorityLevel(actor) < authorityLevel(newRequired) ? 'REASSIGNED' : 'RETAINED';

/** The single redress sentence in a letter. AGT-04 and the override path both use it, so the checklist C3 always matches. */
export const redressLine = (d: Breakdown): string =>
  `Redress: direct loss £${d.direct_loss}, distress and inconvenience £${d.di_amount}, interest £${d.interest_amount}, total £${d.total_redress}.`;

/** Rewrites the redress paragraph of a letter from the decision; the rest of the text is untouched. */
export const withRedressBreakdown = (body: string, d: Breakdown): string => {
  const parts = body.split('\n\n');
  const at = parts.findIndex((p) => p.startsWith('Redress: '));
  if (d.total_redress === '0.00') {
    if (at >= 0) parts.splice(at, 1);
    return parts.join('\n\n');
  }
  const line = redressLine(d);
  if (at >= 0) {
    parts[at] = line;
    return parts.join('\n\n');
  }
  let anchor = parts.findIndex((p) => p.startsWith('This letter is our '));
  if (anchor < 0) anchor = parts.findIndex((p) => /financial ombudsman service/i.test(p));
  if (anchor < 0) parts.push(line);
  else parts.splice(anchor, 0, line);
  return parts.join('\n\n');
};

/** Line-level multiset difference, recorded in the audit event of a letter edit (BR-10 "audited with a text diff"). */
export const lineDiff = (before: string, after: string): { removed: string[]; added: string[] } => {
  const a = before.split('\n');
  const b = after.split('\n');
  const count = (xs: readonly string[]): Map<string, number> => {
    const m = new Map<string, number>();
    for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
    return m;
  };
  const left = count(a);
  const right = count(b);
  const take = (xs: readonly string[], other: Map<string, number>): string[] =>
    xs.filter((x) => {
      const n = other.get(x) ?? 0;
      if (n > 0) {
        other.set(x, n - 1);
        return false;
      }
      return true;
    });
  return { removed: take(a, right), added: take(b, left) };
};
