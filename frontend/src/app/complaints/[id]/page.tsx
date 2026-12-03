'use client';
// Case detail (T098): guardrail banners, then six tabs. The detail refetches on every action so banners, gate and authority
// always reflect the server (FR-032, FR-033).
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { use } from 'react';
import { Tab, TabList, TabPanel, TabPanels, Tabs, Tag } from '@carbon/react';
import { AgentExecutionMonitor } from '../../../components/AgentExecutionMonitor';
import { AuditTrailTab } from '../../../components/AuditTrailTab';
import { EvidenceTab } from '../../../components/EvidenceTab';
import { GuardrailBanners } from '../../../components/GuardrailBanners';
import { HumanValidationPanel, type PanelActions } from '../../../components/HumanValidationPanel';
import { LetterTab } from '../../../components/LetterTab';
import { PolicyRedressTab } from '../../../components/PolicyRedressTab';
import { api } from '../../../lib/api-client';
import { gbp, label } from '../../../lib/format';
import { detailRefetchMs } from '../../../lib/polling';
import { AppHeader, useSession } from '../../providers';

export default function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { session } = useSession();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['detail', id, session?.role],
    queryFn: () => api.detail(id),
    enabled: !!session,
    // Fast while the pipeline is running so the Agent Execution Monitor advances; 10 s once the case is at rest.
    refetchInterval: (query) => detailRefetchMs(query.state.data?.status),
  });
  const d = q.data;

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ['detail', id] });
    await qc.invalidateQueries({ queryKey: ['audit', id] });
    await qc.invalidateQueries({ queryKey: ['summary'] });
  };
  const actions: PanelActions = {
    approve: async () => void (await api.approve(id), await refresh()),
    retriage: async (hint) => void (await api.retriage(id, hint), await refresh()),
    escalate: async (reason) => void (await api.escalate(id, reason), await refresh()),
    override: async (b) => void (await api.override(id, b), await refresh()),
    preview: (b) => api.previewOverride(id, b),
    saveLetter: async (body) => void (await api.saveLetter(id, body), await refresh()),
  };

  return (
    <div className="cv-shell">
      <AppHeader />
      <main className="cv-main">
        <p>
          <Link href="/">Back to the complaint list</Link>
        </p>
        {!session ? <p data-testid="choose-role">Choose a role above to open this case.</p> : null}
        {q.isError ? <p role="alert">This case could not be loaded.</p> : null}
        {d && session ? (
          <>
            <h2 data-testid="case-title">
              {d.complaint_id} <Tag type="gray">{label(d.status)}</Tag>{' '}
              {d.priority ? <Tag type={d.priority === 'P1' ? 'red' : 'blue'}>{d.priority}</Tag> : null}{' '}
              {d.route ? <Tag type={d.route === 'STP' ? 'green' : 'purple'}>{d.route}</Tag> : null}
            </h2>
            <p className="cv-muted">
              Redress {gbp(d.total_redress)}, approval authority {label(d.required_authority)}
            </p>
            <GuardrailBanners
              guardrails={d.guardrails ?? []}
              fcaDrivers={d.fca_drivers}
              fcaRemainingSeconds={d.fca_remaining_seconds}
              requiredAuthority={d.required_authority}
            />
            <Tabs>
              <TabList aria-label="Case detail" contained>
                <Tab>Agent Execution Monitor</Tab>
                <Tab>Evidence</Tab>
                <Tab>Policy and redress</Tab>
                <Tab>Letter</Tab>
                <Tab>Audit Trail</Tab>
                <Tab>Human Validation Panel</Tab>
              </TabList>
              <TabPanels>
                <TabPanel>
                  <AgentExecutionMonitor
                    timeline={d.agent_timeline ?? []}
                    elapsedMs={d.pipeline_elapsed_ms ?? 0}
                    gate={d.gate}
                  />
                </TabPanel>
                <TabPanel>
                  <EvidenceTab
                    evidence={d.evidence ?? []}
                    completeness={d.gate?.components.evidence_completeness}
                  />
                </TabPanel>
                <TabPanel>
                  <PolicyRedressTab policy={d.policy} redress={d.redress} />
                </TabPanel>
                <TabPanel>
                  <LetterTab letter={d.letter} />
                </TabPanel>
                <TabPanel>
                  <AuditTrailTab complaintId={id} refreshKey={`${d.status}:${d.letter?.version ?? 0}`} />
                </TabPanel>
                <TabPanel>
                  <HumanValidationPanel detail={d} role={session.role} actions={actions} />
                </TabPanel>
              </TabPanels>
            </Tabs>
          </>
        ) : null}
      </main>
    </div>
  );
}
