'use client';
// Client providers: TanStack Query and the signed-in role (read from the BFF; the token itself is never exposed).
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useState, type ReactNode } from 'react';
import type { Authority } from '@clearview/shared/enums';
import { api, type Session } from '../lib/api-client';
import { RoleSelector } from '../components/RoleSelector';

interface SessionCtx {
  session: Session | undefined;
  loading: boolean;
  signIn: (role: Authority) => Promise<void>;
}
const Ctx = createContext<SessionCtx>({ session: undefined, loading: true, signIn: async () => undefined });
export const useSession = (): SessionCtx => useContext(Ctx);

function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['session'],
    queryFn: () => api.session().catch(() => null),
    staleTime: 60_000,
  });
  const signIn = async (role: Authority) => {
    await api.signIn(role);
    await qc.invalidateQueries();
  };
  return (
    <Ctx.Provider value={{ session: q.data ?? undefined, loading: q.isLoading, signIn }}>
      {children}
    </Ctx.Provider>
  );
}

export function AppHeader() {
  const { session, signIn } = useSession();
  return (
    <header className="cv-header">
      <h1>Clearview Complaints Workbench</h1>
      <RoleSelector role={session?.role} onChange={(r) => void signIn(r)} />
    </header>
  );
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } }),
  );
  return (
    <QueryClientProvider client={client}>
      <SessionProvider>{children}</SessionProvider>
    </QueryClientProvider>
  );
}
