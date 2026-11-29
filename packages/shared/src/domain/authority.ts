// BR-05 delegated authority. Enforced server-side on every approve or override.
import {
  AUTHORITIES,
  authorityLevel,
  type ApprovalBasis,
  type Authority,
} from './enums.ts';

export interface AuthorityInput {
  total_pence: bigint;
  legal_threat: boolean;
  vulnerable: boolean;
}

const bandFor = (pence: bigint): Authority => {
  if (pence <= 5000n) return 'ANALYST';
  if (pence <= 25000n) return 'TEAM_LEAD';
  if (pence <= 100000n) return 'MANAGER';
  return 'INTERNAL_OMBUDSMAN';
};

const max = (a: Authority, b: Authority): Authority => (authorityLevel(a) >= authorityLevel(b) ? a : b);

export const requiredAuthority = (i: AuthorityInput): Authority => {
  let level = bandFor(i.total_pence);
  if (i.vulnerable) level = max(level, 'TEAM_LEAD');
  if (i.legal_threat) level = 'INTERNAL_OMBUDSMAN';
  return level;
};

export type ApproveDecision =
  | { allowed: true; approval_basis: ApprovalBasis }
  | { allowed: false; reason: 'INSUFFICIENT_AUTHORITY'; required_authority: Authority }
  | { allowed: false; reason: 'INVALID_ROLE' };

const BASIS: Readonly<Record<Authority, ApprovalBasis>> = {
  ANALYST: 'HUMAN_ANALYST',
  TEAM_LEAD: 'HUMAN_TEAM_LEAD',
  MANAGER: 'HUMAN_MANAGER',
  INTERNAL_OMBUDSMAN: 'HUMAN_INTERNAL_OMBUDSMAN',
};

/** A human may approve only at or above the required level. SYSTEM_STP_AUTO is never a human role. */
export const canApprove = (actor: Authority, required: Authority): ApproveDecision => {
  if (!AUTHORITIES.includes(actor)) return { allowed: false, reason: 'INVALID_ROLE' };
  if (authorityLevel(actor) < authorityLevel(required)) {
    return { allowed: false, reason: 'INSUFFICIENT_AUTHORITY', required_authority: required };
  }
  return { allowed: true, approval_basis: BASIS[actor] };
};
