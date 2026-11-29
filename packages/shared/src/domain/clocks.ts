// BR-01 SLA hours and BR-02 regulatory clocks. Pure; time comes from the caller's injectable clock.
import type { Priority } from './enums.ts';
import { addBusinessDaysCloseOfBusiness, addCalendarDays } from './calendar.ts';

const SLA_HOURS: Readonly<Record<Priority, number>> = { P1: 4, P2: 24, P3: 72 };
const HOUR_MS = 3600_000;
export const DEADLINE_ALERT_WINDOW_MS = 48 * HOUR_MS;

export interface Clocks {
  sla_due_at: Date;
  src_due_at: Date;
  fca_final_response_due_at: Date;
}

/** Recomputed from `received_at` on every priority upgrade, so an upgraded case may already be overdue. */
export const computeClocks = (receivedIso: string, priority: Priority, holidays: readonly string[]): Clocks => ({
  sla_due_at: new Date(Date.parse(receivedIso) + SLA_HOURS[priority] * HOUR_MS),
  src_due_at: addBusinessDaysCloseOfBusiness(receivedIso, 3, holidays),
  fca_final_response_due_at: addCalendarDays(receivedIso, 56),
});

export type DeadlineStatus = 'OK' | 'ALERT' | 'BREACHED';

/** ALERT when under 48 hours remain and still positive; BREACHED at zero or less. */
export const deadlineStatus = (fcaDueIso: string, asOfIso: string): DeadlineStatus => {
  const remaining = Date.parse(fcaDueIso) - Date.parse(asOfIso);
  if (remaining <= 0) return 'BREACHED';
  return remaining < DEADLINE_ALERT_WINDOW_MS ? 'ALERT' : 'OK';
};
