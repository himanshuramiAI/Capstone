// Typed browser client for the BFF (T093). Types come from the generated `api-types.ts` (openapi-typescript); the loosely typed
// `evidence`, `policy`, `redress` and `human_review` objects are narrowed here. No token is handled: the BFF adds it from the cookie.
import type { Authority } from '@clearview/shared/enums';
import type { components } from './api-types';
import type { ComplaintBody } from './intake';

type S = components['schemas'];
export type ComplaintSummary = S['ComplaintSummary'];
export type AgentStep = S['AgentStep'];
export type GateDecision = S['GateDecision'];
export type Letter = S['Letter'];
export type AuditEvent = S['AuditEvent'];
export type ChainVerification = S['ChainVerification'];

export interface EvidenceItem {
  evidence_id: string;
  source: string;
  status: string;
  window_limited: boolean;
  reference?: string;
  amount?: string;
  posted_at?: string;
  description: string;
}
export interface PrecedentMatch {
  precedent_id: string;
  outcome: string;
  similarity: number;
  synthetic: boolean;
}
export interface PolicyView {
  disp_rule: string;
  outcome: string;
  outcome_rationale: string;
  precedent_matches: PrecedentMatch[];
  policy_confidence: string;
  index_version: string;
}
export interface RedressView {
  direct_loss: string;
  di_band: string;
  di_amount: string;
  deprivation_days: number;
  interest_amount: string;
  total_redress: string;
  required_authority: Authority;
  approval_basis: string | null;
  override_note?: string;
}

export interface ComplaintDetail extends Omit<S['ComplaintDetail'], 'evidence' | 'policy' | 'redress'> {
  evidence?: EvidenceItem[];
  policy?: PolicyView;
  redress?: RedressView;
}

export interface Page {
  items: ComplaintSummary[];
  page: number;
  page_size: number;
  total: number;
}
export interface Summary {
  total_active_cases: number;
  in_flight_pipeline: number;
  p1_breach_risk: { near_breach: number; overdue: number };
  avg_redress_payout: { amount: string; count: number };
  stp_rate_percent: string;
}
export interface AuditResponse {
  events: AuditEvent[];
  verification: ChainVerification;
}
export interface Session {
  role: Authority;
  reviewer_id: string;
}

/** `required_authority` is present on a refused approval so the UI can name the level needed. */
export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly requiredAuthority?: Authority,
  ) {
    super(code);
  }
}

const call = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const r = await fetch(`/api${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...init?.headers },
    cache: 'no-store',
  });
  if (!r.ok) {
    const b = (await r.json().catch(() => ({}))) as { error?: string; required_authority?: Authority };
    throw new ApiFailure(r.status, b.error ?? 'ERROR', b.required_authority);
  }
  return (r.status === 204 ? undefined : await r.json()) as T;
};

export interface ListQuery {
  status?: string;
  priority?: string;
  channel?: string;
  sentiment_label?: string;
  vulnerable?: boolean;
  fca_driver?: string;
  q?: string;
  sort?: string;
  order?: 'asc' | 'desc';
  page?: number;
  page_size?: number;
}

export const toQuery = (q: ListQuery): string => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};

const enc = encodeURIComponent;
const send = <T>(path: string, body: unknown, method = 'POST'): Promise<T> =>
  call<T>(path, { method, body: JSON.stringify(body) });

export const api = {
  session: () => call<Session>('/session'),
  signIn: (role: Authority) => send<Session>('/session', { role }),
  signOut: () => call<void>('/session', { method: 'DELETE' }),
  summary: () => call<Summary>('/summary'),
  list: (q: ListQuery) => call<Page>(`/complaints${toQuery(q)}`),
  detail: (id: string) => call<ComplaintDetail>(`/complaints/${enc(id)}`),
  audit: (id: string, eventType?: string) =>
    call<AuditResponse>(`/complaints/${enc(id)}/audit${eventType ? `?event_type=${enc(eventType)}` : ''}`),
  auditCsvUrl: (id: string) => `/api/complaints/${enc(id)}/audit?format=csv`,
  approve: (id: string) => send<ComplaintDetail>(`/reviews/${enc(id)}/approve`, {}),
  override: (
    id: string,
    b: { di_band: string; direct_loss: string; interest_amount?: string; justification_note: string },
  ) => send<ComplaintDetail>(`/reviews/${enc(id)}/override`, b),
  previewOverride: (id: string, b: { di_band: string; direct_loss: string; interest_amount?: string }) =>
    send<{ total_redress: string; required_authority: Authority }>(`/reviews/${enc(id)}/override/preview`, b),
  saveLetter: (id: string, body: string) => send<Letter>(`/reviews/${enc(id)}/letter`, { body }, 'PUT'),
  retriage: (id: string, retriage_hint: string) =>
    send<{ retriage_count: number }>(`/reviews/${enc(id)}/retriage`, { retriage_hint }),
  escalate: (id: string, reason: string) => send<ComplaintDetail>(`/reviews/${enc(id)}/escalate`, { reason }),
  /** Files one new complaint (any signed-in role). The pipeline then runs in the background. */
  submitComplaint: (b: ComplaintBody) => send<{ complaint_id: string; status: 'RECEIVED' }>('/complaints', b),
  /** Manager-only: starts the pipeline for 1 to 5 complaints that are still RECEIVED. */
  runDemo: (complaint_ids: string[]) => send<{ queued: string[] }>('/demo/run', { complaint_ids }),
};
