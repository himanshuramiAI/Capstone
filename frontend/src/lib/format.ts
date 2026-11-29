// Presentation helpers. No arithmetic on money: amounts arrive as two-decimal strings and are only prefixed for display.

export const gbp = (amount: string | undefined): string => (amount === undefined ? '—' : `£${amount}`);

/** '0.9123' becomes '91.23%' by moving the decimal point in the string, never through floating point. */
export const percent = (confidence: string | undefined): string => {
  if (!confidence) return '—';
  const m = /^([01])\.(\d{4})$/.exec(confidence);
  if (!m) return confidence;
  const whole = `${Number(m[1] + m[2]!.slice(0, 2))}`;
  return `${whole}.${m[2]!.slice(2)}%`;
};

/** Seconds to a human duration such as "47h 59m" or "overdue 2h 05m". */
export const duration = (seconds: number | undefined): string => {
  if (seconds === undefined) return '—';
  const abs = Math.abs(seconds);
  const h = Math.floor(abs / 3600);
  const m = Math.floor((abs % 3600) / 60);
  const text = `${h}h ${String(m).padStart(2, '0')}m`;
  return seconds < 0 ? `overdue ${text}` : text;
};

export const label = (v: string | undefined): string =>
  v
    ? v
        .replaceAll('_', ' ')
        .toLowerCase()
        .replace(/^\w/, (c) => c.toUpperCase())
    : '—';

export const PIPELINE_BUDGET_MS = 120_000;

export const WEIGHTS = [
  { key: 'triage_confidence', name: 'Triage confidence', weight: '25%' },
  { key: 'evidence_completeness', name: 'Evidence completeness', weight: '25%' },
  { key: 'policy_confidence', name: 'Policy confidence', weight: '30%' },
  { key: 'draft_compliance_score', name: 'Draft compliance score', weight: '20%' },
] as const;

export const GATE_LABELS: Readonly<Record<string, string>> = {
  G1: 'Composite confidence at least 0.9000',
  G2: 'Total redress at most £150.00',
  G3: 'No vulnerability marker',
  G4: 'No legal threat',
  G5: 'FCA deadline more than 48 hours away',
  G6: 'Outcome allowed for straight-through',
  G7: 'No agent, audit or dispatch failure',
  G8: 'Letter checks C1, C3 and C8 pass',
};

export const AGENT_NAMES: Readonly<Record<string, string>> = {
  'AGT-01': 'Triage',
  'AGT-02': 'Evidence',
  'AGT-03': 'Policy and redress',
  'AGT-04': 'Draft letter',
  'ORC-01': 'Orchestrator gate',
};
