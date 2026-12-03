// @vitest-environment jsdom
// T089: component tests (Testing Library + jsdom). The guardrail banner has no close control, the Human Validation Panel hides
// approval below the required authority, and the monitor shows the running total against 120 s and gates G1 to G8.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentExecutionMonitor } from '../../src/components/AgentExecutionMonitor';
import { ComplaintTable } from '../../src/components/ComplaintTable';
import { GuardrailBanners } from '../../src/components/GuardrailBanners';
import {
  HumanValidationPanel,
  canSeeApprove,
  failureMessage,
  type PanelActions,
} from '../../src/components/HumanValidationPanel';
import { KpiCards } from '../../src/components/KpiCards';
import {
  ApiFailure,
  type AgentStep,
  type ComplaintDetail,
  type ComplaintSummary,
  type GateDecision,
} from '../../src/lib/api-client';
import { duration, gbp, percent } from '../../src/lib/format';
// jsdom has no ResizeObserver (Carbon's TextArea uses one).
globalThis.ResizeObserver ??= class {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
};

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

afterEach(cleanup);

const actions = (): PanelActions => ({
  approve: vi.fn(async () => undefined),
  retriage: vi.fn(async () => undefined),
  escalate: vi.fn(async () => undefined),
  override: vi.fn(async () => undefined),
  preview: vi.fn(async () => ({ total_redress: '400.00', required_authority: 'MANAGER' as const })),
  saveLetter: vi.fn(async () => undefined),
});

const detail = (over: Partial<ComplaintDetail> = {}): ComplaintDetail => ({
  complaint_id: 'CMP-GOLD-0094',
  customer_id: 'CUST-000094',
  received_at: '2026-03-02T08:00:00.000Z',
  channel: 'EMAIL',
  status: 'HITL_PENDING',
  vulnerable: true,
  deadline_alert: false,
  legal_threat: false,
  required_authority: 'TEAM_LEAD',
  redress: {
    direct_loss: '0.00',
    di_band: 'MODERATE',
    di_amount: '245.00',
    deprivation_days: 0,
    interest_amount: '0.00',
    total_redress: '245.00',
    required_authority: 'TEAM_LEAD',
    approval_basis: null,
  },
  policy: {
    disp_rule: 'DISP_1_4',
    outcome: 'UPHELD',
    outcome_rationale: 'x',
    precedent_matches: [],
    policy_confidence: '0.9000',
    index_version: 'v1',
  },
  letter: {
    letter_id: 'L1',
    version: 1,
    letter_type: 'FINAL_RESPONSE',
    body: 'Reference CMP-GOLD-0094. Your complaint is upheld.',
    draft_compliance_score: '1.0000',
    compliance_checks: [{ check_id: 'C1', passed: true }],
  },
  ...over,
});

describe('GuardrailBanners', () => {
  it('shows the three banners and none of them has a close or dismiss control', () => {
    render(
      <GuardrailBanners
        guardrails={['VULNERABLE_CUSTOMER', 'LEGAL_THREAT', 'FCA_DEADLINE_UNDER_48H']}
        fcaDrivers={['LIFE_EVENTS']}
        fcaRemainingSeconds={3600}
        requiredAuthority="INTERNAL_OMBUDSMAN"
      />,
    );
    expect(screen.getByTestId('banner-vulnerable')).toBeTruthy();
    expect(screen.getByTestId('banner-legal')).toBeTruthy();
    expect(screen.getByTestId('banner-deadline')).toBeTruthy();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByLabelText(/close|dismiss/i)).toBeNull();
    expect(screen.getByTestId('banner-vulnerable').textContent).toContain('Life events');
  });

  it('shows only the banners the server derived, and the breached state once the deadline has passed', () => {
    render(<GuardrailBanners guardrails={['FCA_DEADLINE_UNDER_48H']} fcaRemainingSeconds={-600} />);
    expect(screen.queryByTestId('banner-vulnerable')).toBeNull();
    expect(screen.queryByTestId('banner-legal')).toBeNull();
    expect(screen.getByTestId('banner-deadline').textContent).toContain('breached');
    expect(screen.getByTestId('banner-deadline').textContent).toContain('overdue 0h 10m');
  });
});

describe('KpiCards', () => {
  it('renders the five cards with the server values', () => {
    render(
      <KpiCards
        summary={{
          total_active_cases: 12,
          in_flight_pipeline: 3,
          p1_breach_risk: { near_breach: 2, overdue: 1 },
          avg_redress_payout: { amount: '60.00', count: 4 },
          stp_rate_percent: '41.5',
        }}
      />,
    );
    expect(screen.getByTestId('kpi-total-active').textContent).toContain('12');
    expect(screen.getByTestId('kpi-in-flight').textContent).toContain('3');
    expect(screen.getByTestId('kpi-p1-breach').textContent).toContain('2 / 1');
    expect(screen.getByTestId('kpi-avg-redress').textContent).toContain('£60.00');
    expect(screen.getByTestId('kpi-avg-redress').textContent).toContain('4 upheld decided cases');
    expect(screen.getByTestId('kpi-stp-rate').textContent).toContain('41.5%');
  });

  it('shows a dash for every card until data arrives', () => {
    render(<KpiCards summary={undefined} />);
    expect(screen.getAllByText('—')).toHaveLength(5);
  });
});

describe('ComplaintTable', () => {
  const item = (id: string, over: Partial<ComplaintSummary> = {}): ComplaintSummary => ({
    complaint_id: id,
    customer_id: 'CUST-100011',
    received_at: '2026-03-02T08:00:00.000Z',
    channel: 'EMAIL',
    status: 'HITL_PENDING',
    vulnerable: false,
    deadline_alert: false,
    legal_threat: false,
    ...over,
  });

  it('renders rows with the vulnerable flag and FCA driver, never a marker code', () => {
    render(
      <ComplaintTable
        items={[
          item('CMP-1', {
            vulnerable: true,
            fca_drivers: ['LIFE_EVENTS'],
            priority: 'P1',
            total_redress: '245.00',
            composite_confidence: '0.9123',
          }),
          item('CMP-2'),
        ]}
        total={2}
        query={{ page: 1, page_size: 25 }}
        onQuery={() => undefined}
      />,
    );
    const row = screen.getByTestId('row-CMP-1');
    expect(within(row).getByText(/Vulnerable: Life events/)).toBeTruthy();
    expect(row.textContent).toContain('£245.00');
    expect(row.textContent).toContain('91.23%');
    expect(document.body.textContent).not.toMatch(/VULN-\d\d/);
    expect(within(screen.getByTestId('row-CMP-2')).queryByText(/Vulnerable/)).toBeNull();
  });

  it('shows the customer id in a column and labels the search box for case or customer id', () => {
    const onQuery = vi.fn();
    render(
      <ComplaintTable items={[item('CMP-1', { customer_id: 'CUST-100111' })]} total={1} query={{ page: 2, page_size: 25 }} onQuery={onQuery} />,
    );
    expect(within(screen.getByTestId('row-CMP-1')).getByText('CUST-100111')).toBeTruthy();
    const box = screen.getByLabelText('Case or customer id starts with') as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'CUST-100111' } });
    expect(onQuery).toHaveBeenCalledWith(expect.objectContaining({ q: 'CUST-100111', page: 1 }));
  });

  it('reports a filter change with page reset to 1', () => {
    const onQuery = vi.fn();
    render(<ComplaintTable items={[]} total={0} query={{ page: 3, page_size: 25 }} onQuery={onQuery} />);
    const select = screen.getByLabelText('Priority') as HTMLSelectElement;
    select.value = 'P1';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onQuery).toHaveBeenCalledWith(expect.objectContaining({ priority: 'P1', page: 1 }));
  });
});

describe('AgentExecutionMonitor', () => {
  const timeline: AgentStep[] = [
    {
      agent_id: 'AGT-01',
      status: 'DONE',
      latency_ms: 1200,
      confidence: '0.9500',
      model_id: 'm-fast',
      retry_count: 0,
    },
    { agent_id: 'AGT-02', status: 'DONE', latency_ms: 800, confidence: '1.0000', retry_count: 0 },
    { agent_id: 'AGT-03', status: 'RUNNING', retry_count: 1 },
    { agent_id: 'AGT-04', status: 'PENDING', retry_count: 0 },
    { agent_id: 'ORC-01', status: 'PENDING', retry_count: 0 },
  ];
  const gate: GateDecision = {
    route: 'HITL',
    gate_reasons: ['VULNERABILITY'],
    components: {
      triage_confidence: '0.9500',
      evidence_completeness: '1.0000',
      policy_confidence: '0.9000',
      draft_compliance_score: '1.0000',
    },
    composite_confidence: '0.9575',
    total_redress: '245.00',
    conditions: ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8'].map((id) => ({
      id: id as 'G1',
      passed: id !== 'G3',
      ...(id === 'G3' ? { reason: 'VULNERABILITY' as const } : {}),
    })),
  };

  it('shows each agent, the running total against 120 s, four weighted components and gates G1 to G8', () => {
    render(<AgentExecutionMonitor timeline={timeline} elapsedMs={2000} gate={gate} />);
    expect(screen.getByText('2.0 s of 120 s')).toBeTruthy();
    for (const a of ['AGT-01', 'AGT-02', 'AGT-03', 'AGT-04', 'ORC-01'])
      expect(screen.getByTestId(`step-${a}`)).toBeTruthy();
    expect(screen.getByTestId('step-AGT-01').textContent).toContain('1200 ms');
    expect(screen.getByTestId('step-AGT-01').textContent).toContain('m-fast');
    expect(screen.getByTestId('composite').textContent).toBe('95.75%');
    for (const w of ['weight 25%', 'weight 30%', 'weight 20%'])
      expect(screen.getAllByText(new RegExp(w)).length).toBeGreaterThan(0);
    for (const g of ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8'])
      expect(screen.getByTestId(`gate-${g}`)).toBeTruthy();
    expect(screen.getByTestId('gate-G3').textContent).toContain('Fail');
    expect(screen.getByTestId('gate-G1').textContent).toContain('Pass');
  });
});

describe('HumanValidationPanel', () => {
  it('hides approval for an Analyst on a Team Lead case and says which authority is needed', () => {
    render(<HumanValidationPanel detail={detail()} role="ANALYST" actions={actions()} />);
    expect(screen.queryByRole('button', { name: /approve and dispatch/i })).toBeNull();
    expect(screen.getByTestId('approve-hidden').textContent).toContain('Team lead');
  });

  it('shows approval for a Team Lead and calls the approve action', async () => {
    const a = actions();
    render(<HumanValidationPanel detail={detail()} role="TEAM_LEAD" actions={a} />);
    screen.getByRole('button', { name: /approve and dispatch/i }).click();
    await Promise.resolve();
    expect(a.approve).toHaveBeenCalledTimes(1);
  });

  it('hides approval from a Team Lead on a legal-threat case that needs the Internal Ombudsman', () => {
    render(
      <HumanValidationPanel
        detail={detail({ required_authority: 'INTERNAL_OMBUDSMAN' })}
        role="TEAM_LEAD"
        actions={actions()}
      />,
    );
    expect(screen.queryByRole('button', { name: /approve and dispatch/i })).toBeNull();
  });

  it('keeps the override disabled until the note has 20 characters, then shows the live preview', async () => {
    render(<HumanValidationPanel detail={detail()} role="MANAGER" actions={actions()} />);
    const save = screen.getByRole('button', { name: /save override/i }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    const note = screen.getByLabelText(/justification note/i) as HTMLTextAreaElement;
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    set.call(note, 'Goodwill adjustment agreed.');
    note.dispatchEvent(new Event('input', { bubbles: true }));
    await screen.findByText(/New total £400\.00\. Approval would need Manager\./);
    expect((screen.getByRole('button', { name: /save override/i }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it('shows the live letter checks and no actions once the case is no longer open', () => {
    const { rerender } = render(
      <HumanValidationPanel detail={detail()} role="MANAGER" actions={actions()} />,
    );
    expect(screen.getByTestId('live-C1')).toBeTruthy();
    rerender(
      <HumanValidationPanel detail={detail({ status: 'DISPATCHED' })} role="MANAGER" actions={actions()} />,
    );
    expect(screen.getByTestId('panel-closed')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('maps server refusals to messages that name the required authority', () => {
    expect(failureMessage(new ApiFailure(403, 'INSUFFICIENT_AUTHORITY', 'MANAGER'))).toContain('Manager');
    expect(failureMessage(new ApiFailure(422, 'LETTER_COMPLIANCE_FAIL'))).toContain('C1, C3 or C8');
    expect(failureMessage(new ApiFailure(409, 'RETRIAGE_LIMIT_REACHED'))).toContain('Escalate');
    expect(failureMessage(new Error('boom'))).toBe('The action could not be completed.');
    expect(canSeeApprove('MANAGER', 'TEAM_LEAD')).toBe(true);
    expect(canSeeApprove('ANALYST', 'TEAM_LEAD')).toBe(false);
  });
});

describe('format helpers', () => {
  it('formats money, confidence and durations without floating point', () => {
    expect(gbp('150.01')).toBe('£150.01');
    expect(percent('0.8999')).toBe('89.99%');
    expect(percent('1.0000')).toBe('100.00%');
    expect(percent(undefined)).toBe('—');
    expect(duration(172_740)).toBe('47h 59m');
    expect(duration(-7500)).toBe('overdue 2h 05m');
  });
});
