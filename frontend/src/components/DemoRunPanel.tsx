'use client';
// "Run demo cases" panel: Manager-only control that starts the pipeline for the five demo complaints (POST /v1/demo/run).
// Hiding it for other roles is convenience only: the backend enforces MANAGER or above on the route.
import Link from 'next/link';
import { Button, Tag } from '@carbon/react';
import { authorityLevel, type Authority } from '@clearview/shared/enums';
import type { ComplaintSummary } from '../lib/api-client';
import { label } from '../lib/format';

type Status = ComplaintSummary['status'];

export interface DemoCase {
  id: string;
  /** Short name of the complaint (synthetic). */
  title: string;
  /** What this case demonstrates. */
  proves: string;
}

// The five on-camera cases (titles follow db/seed/fixtures). Three are duplicate charges and fees, so the set covers three issue
// types (duplicate charges and fees, ATM and payment failure, account closure and switching), not five.
export const DEMO_CASES: readonly DemoCase[] = [
  { id: 'CMP-GOLD-0412', title: 'Duplicate charges and fees', proves: 'Straight-through processing (STP)' },
  {
    id: 'CMP-GOLD-0094',
    title: 'Duplicate charges and fees, bereaved customer',
    proves: 'Vulnerable-customer guardrail, P1, Team Lead approval',
  },
  { id: 'CMP-GOLD-1189', title: 'ATM and payment failure', proves: 'Redress over £150, Manager approval' },
  {
    id: 'CMP-900003',
    title: 'Duplicate charges and fees, legal threat',
    proves: 'Legal-threat hard stop, P1, escalation',
  },
  { id: 'CMP-900006', title: 'Account closure and switching', proves: 'Not-upheld review (NC-3)' },
];

export interface DemoRunPanelProps {
  role: Authority;
  /** Current status of each demo case, by complaint id. A case is runnable only while it is RECEIVED. */
  statuses: Readonly<Record<string, Status>>;
  onRun: (ids: string[]) => Promise<void>;
}

export function DemoRunPanel({ role, statuses, onRun }: DemoRunPanelProps) {
  if (authorityLevel(role) < authorityLevel('MANAGER')) return null;
  const runnable = DEMO_CASES.filter((c) => statuses[c.id] === 'RECEIVED').map((c) => c.id);
  return (
    <section className="cv-demo" data-testid="demo-panel" aria-label="Run demo cases">
      <h3>Run demo cases</h3>
      <p className="cv-muted">
        Starts the four-agent pipeline for the five demo complaints. A case that has already run shows its
        status.
      </p>
      <table className="cv-demo-table">
        <tbody>
          {DEMO_CASES.map((c) => {
            const s = statuses[c.id];
            return (
              <tr key={c.id} data-testid={`demo-row-${c.id}`}>
                <td>
                  <Link href={`/complaints/${c.id}`}>{c.id}</Link>
                </td>
                <td>{c.title}</td>
                <td>{c.proves}</td>
                <td>
                  {s === 'RECEIVED' ? (
                    <Button size="sm" data-testid={`demo-run-${c.id}`} onClick={() => void onRun([c.id])}>
                      Run
                    </Button>
                  ) : (
                    <Tag type="gray" data-testid={`demo-status-${c.id}`}>
                      {s ? label(s) : 'Not found'}
                    </Tag>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <Button
        kind="secondary"
        size="sm"
        data-testid="demo-run-all"
        disabled={runnable.length === 0}
        onClick={() => void onRun(runnable)}
      >
        Run all five
      </Button>
    </section>
  );
}
