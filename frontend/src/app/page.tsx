'use client';
// Workbench home (T095): five KPI cards refreshed every 10 s, then the filterable, sortable, server-paginated complaint table.
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ComplaintTable } from '../components/ComplaintTable';
import { KpiPanel } from '../components/KpiCards';
import { api, type ListQuery } from '../lib/api-client';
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
