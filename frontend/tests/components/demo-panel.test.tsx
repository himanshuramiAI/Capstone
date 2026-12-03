// @vitest-environment jsdom
// Sub-task 3: the Manager-only "Run demo cases" panel and the fast-polling rule for the case page.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DemoRunPanel, DEMO_CASES } from '../../src/components/DemoRunPanel';
import { detailRefetchMs } from '../../src/lib/polling';
import type { ComplaintSummary } from '../../src/lib/api-client';

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

afterEach(cleanup);

const statuses = (
  m: Record<string, ComplaintSummary['status']> = {},
): Record<string, ComplaintSummary['status']> => {
  const all: Record<string, ComplaintSummary['status']> = {};
  for (const c of DEMO_CASES) all[c.id] = m[c.id] ?? 'RECEIVED';
  return all;
};

describe('DemoRunPanel', () => {
  it('lists the five demo cases', () => {
    expect(DEMO_CASES.map((c) => c.id)).toEqual([
      'CMP-GOLD-0412',
      'CMP-GOLD-0094',
      'CMP-GOLD-1189',
      'CMP-900003',
      'CMP-900006',
    ]);
  });

  it('is hidden for every role below MANAGER', () => {
    for (const role of ['ANALYST', 'TEAM_LEAD'] as const) {
      render(<DemoRunPanel role={role} statuses={statuses()} onRun={vi.fn(async () => undefined)} />);
      expect(screen.queryByTestId('demo-panel')).toBeNull();
      cleanup();
    }
  });

  it('is shown for MANAGER and INTERNAL_OMBUDSMAN', () => {
    for (const role of ['MANAGER', 'INTERNAL_OMBUDSMAN'] as const) {
      render(<DemoRunPanel role={role} statuses={statuses()} onRun={vi.fn(async () => undefined)} />);
      expect(screen.getByTestId('demo-panel')).toBeTruthy();
      cleanup();
    }
  });

  it('Run starts exactly that case, and Run all five starts only the cases still RECEIVED', () => {
    const onRun = vi.fn(async () => undefined);
    render(
      <DemoRunPanel role="MANAGER" statuses={statuses({ 'CMP-GOLD-0412': 'DISPATCHED' })} onRun={onRun} />,
    );
    fireEvent.click(screen.getByTestId('demo-run-CMP-GOLD-0094'));
    expect(onRun).toHaveBeenLastCalledWith(['CMP-GOLD-0094']);
    fireEvent.click(screen.getByTestId('demo-run-all'));
    expect(onRun).toHaveBeenLastCalledWith(['CMP-GOLD-0094', 'CMP-GOLD-1189', 'CMP-900003', 'CMP-900006']);
  });

  it('shows the status instead of a Run action for a case that is already processed, so it cannot be re-run', () => {
    render(
      <DemoRunPanel
        role="MANAGER"
        statuses={statuses({ 'CMP-GOLD-0412': 'DISPATCHED', 'CMP-900003': 'HITL_PENDING' })}
        onRun={vi.fn(async () => undefined)}
      />,
    );
    expect(screen.queryByTestId('demo-run-CMP-GOLD-0412')).toBeNull();
    expect(screen.getByTestId('demo-status-CMP-GOLD-0412').textContent).toMatch(/dispatched/i);
    expect(screen.queryByTestId('demo-run-CMP-900003')).toBeNull();
    expect(screen.getByTestId('demo-status-CMP-900003').textContent).toMatch(/hitl pending/i);
    expect(screen.getByTestId('demo-run-CMP-GOLD-0094')).toBeTruthy();
  });

  it('disables Run all five once no case is RECEIVED', () => {
    const done: Record<string, ComplaintSummary['status']> = {};
    for (const c of DEMO_CASES) done[c.id] = 'HITL_PENDING';
    render(<DemoRunPanel role="MANAGER" statuses={statuses(done)} onRun={vi.fn(async () => undefined)} />);
    expect((screen.getByTestId('demo-run-all') as HTMLButtonElement).disabled).toBe(true);
  });

  it('does not use the synthetic data as a claim about intent types: each row says what it proves', () => {
    render(<DemoRunPanel role="MANAGER" statuses={statuses()} onRun={vi.fn(async () => undefined)} />);
    for (const c of DEMO_CASES) {
      expect(screen.getByTestId(`demo-row-${c.id}`).textContent).toContain(c.proves);
    }
  });
});

describe('detailRefetchMs', () => {
  it('polls fast while the pipeline is in flight', () => {
    for (const s of [
      'RECEIVED',
      'TRIAGED',
      'EVIDENCED',
      'POLICY_ASSESSED',
      'DRAFTED',
      'GATE_EVALUATED',
      'RETRIAGE_REQUESTED',
    ] as const) {
      expect(detailRefetchMs(s), s).toBe(1500);
    }
  });

  it('returns to the normal 10 s interval once the case is at rest', () => {
    for (const s of [
      'STP_APPROVED',
      'HITL_PENDING',
      'IN_REVIEW',
      'HUMAN_APPROVED',
      'DISPATCHED',
      'ESCALATED',
      'PIPELINE_FAILED',
    ] as const) {
      expect(detailRefetchMs(s), s).toBe(10_000);
    }
  });

  it('uses the normal interval before the first load', () => {
    expect(detailRefetchMs(undefined)).toBe(10_000);
  });
});
