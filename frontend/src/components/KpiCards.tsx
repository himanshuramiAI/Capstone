'use client';
// Five KPI cards (T095). Definitions are computed server-side (data-contracts section 5); this component only shows them.
import { useQuery } from '@tanstack/react-query';
import { Tile } from '@carbon/react';
import { api, type Summary } from '../lib/api-client';
import { gbp } from '../lib/format';

export const KPI_REFRESH_MS = 10_000;

export function KpiCards({ summary }: { summary: Summary | undefined }) {
  const s = summary;
  const cards: Array<{ id: string; title: string; value: string; sub?: string }> = [
    { id: 'total-active', title: 'Total Active Cases', value: s ? String(s.total_active_cases) : '—' },
    { id: 'in-flight', title: 'In-Flight Pipeline', value: s ? String(s.in_flight_pipeline) : '—' },
    {
      id: 'p1-breach',
      title: 'P1 Breach Risk',
      value: s ? `${s.p1_breach_risk.near_breach} / ${s.p1_breach_risk.overdue}` : '—',
      sub: 'near breach / overdue',
    },
    {
      id: 'avg-redress',
      title: 'Avg Redress Payout',
      value: s ? gbp(s.avg_redress_payout.amount) : '—',
      sub: s ? `${s.avg_redress_payout.count} upheld decided cases` : undefined,
    },
    {
      id: 'stp-rate',
      title: 'STP Rate',
      value: s ? `${s.stp_rate_percent}%` : '—',
      sub: 'of cases that reached the gate',
    },
  ];
  return (
    <section className="cv-kpis" aria-label="Key indicators">
      {cards.map((c) => (
        <Tile key={c.id} className="cv-kpi" data-testid={`kpi-${c.id}`}>
          <div className="cv-muted">{c.title}</div>
          <div className="cv-kpi-value">{c.value}</div>
          {c.sub ? <div className="cv-kpi-sub">{c.sub}</div> : null}
        </Tile>
      ))}
    </section>
  );
}

/** Refreshes every 10 seconds with TanStack Query. */
export function KpiPanel() {
  const q = useQuery({ queryKey: ['summary'], queryFn: api.summary, refetchInterval: KPI_REFRESH_MS });
  return <KpiCards summary={q.data} />;
}
