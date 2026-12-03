// Refetch interval for the case detail. While the pipeline is in flight the Agent Execution Monitor needs to advance visibly;
// once the case is at rest the normal 10 s interval applies.
import type { ComplaintSummary } from './api-client';

type Status = ComplaintSummary['status'];

const IN_FLIGHT: ReadonlySet<Status> = new Set<Status>([
  'RECEIVED',
  'TRIAGED',
  'EVIDENCED',
  'POLICY_ASSESSED',
  'DRAFTED',
  'GATE_EVALUATED',
  'RETRIAGE_REQUESTED',
]);

export const FAST_POLL_MS = 1500;
export const NORMAL_POLL_MS = 10_000;

export const detailRefetchMs = (status: Status | undefined): number =>
  status !== undefined && IN_FLIGHT.has(status) ? FAST_POLL_MS : NORMAL_POLL_MS;
