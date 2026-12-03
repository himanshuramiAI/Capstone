'use client';
// Workbench home (T095): five KPI cards refreshed every 10 s, then the filterable, sortable, server-paginated complaint table.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ComplaintTable } from '../components/ComplaintTable';
import { DEMO_CASES, DemoRunPanel } from '../components/DemoRunPanel';
import { IntakePanel } from '../components/IntakePanel';
import { KpiPanel } from '../components/KpiCards';
import { api, type ComplaintSummary, type ListQuery } from '../lib/api-client';
import { AppHeader, useSession } from './providers';

export default function HomePage() {
  const { session, loading } = useSession();
  const [query, setQuery] = useState<ListQuery>({
    page: 1,
    page_size: 25,
    sort: 'received_at',
    order: 'desc',
  });
  const list = useQuery({
    queryKey: ['list', query, session?.role],
    queryFn: () => api.list(query),
    enabled: !!session,
    refetchInterval: 10_000,
  });

  const qc = useQueryClient();
  // Status of each demo case. Polled fast while any of them is still being processed so a started case flips to its status.
  const demo = useQuery({
    queryKey: ['demo-statuses', session?.role],
    queryFn: async () => {
      const m: Record<string, ComplaintSummary['status']> = {};
      await Promise.all(
        DEMO_CASES.map(async (c) => {
          try {
            m[c.id] = (await api.detail(c.id)).status;
          } catch {
            /* a missing case simply has no status */
          }
        }),
      );
      return m;
    },
    enabled: !!session,
    refetchInterval: 3_000,
  });
  const runDemo = async (ids: string[]) => {
    await api.runDemo(ids);
    await qc.invalidateQueries({ queryKey: ['demo-statuses'] });
    await qc.invalidateQueries({ queryKey: ['summary'] });
  };
  // After filing complaints from the UI, refresh the list and KPIs so the new RECEIVED cases appear.
  const intakeDone = () => {
    void qc.invalidateQueries({ queryKey: ['list'] });
    void qc.invalidateQueries({ queryKey: ['summary'] });
  };

  return (
    <div className="cv-shell">
      <AppHeader />
      <main className="cv-main">
        {!session ? (
          <p data-testid="choose-role">
            {loading ? 'Loading…' : 'Choose a role above to open the workbench.'}
          </p>
        ) : (
          <>
            <KpiPanel />
            <IntakePanel onSubmit={api.submitComplaint} onDone={intakeDone} />
            <DemoRunPanel role={session.role} statuses={demo.data ?? {}} onRun={runDemo} />
            {list.isError ? <p role="alert">The complaint list could not be loaded.</p> : null}
            <ComplaintTable
              items={list.data?.items ?? []}
              total={list.data?.total ?? 0}
              query={query}
              onQuery={setQuery}
            />
          </>
        )}
      </main>
    </div>
  );
}
