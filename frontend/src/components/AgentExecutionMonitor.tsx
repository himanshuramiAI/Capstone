'use client';
// Agent Execution Monitor (T098): per-agent status, latency, confidence, model id and retries; the running total against the
// 120 s budget; composite confidence with its four weighted components; and gate conditions G1 to G8 marked pass or fail.
import {
  ProgressBar,
  StructuredListBody,
  StructuredListCell,
  StructuredListHead,
  StructuredListRow,
  StructuredListWrapper,
  Tag,
} from '@carbon/react';
import type { AgentStep, GateDecision } from '../lib/api-client';
import { AGENT_NAMES, GATE_LABELS, PIPELINE_BUDGET_MS, WEIGHTS, percent } from '../lib/format';

const STATUS_TAG = { DONE: 'green', RUNNING: 'blue', FAILED: 'red', PENDING: 'gray' } as const;

export interface AgentExecutionMonitorProps {
  timeline: readonly AgentStep[];
  elapsedMs: number;
  gate?: GateDecision | undefined;
}

export function AgentExecutionMonitor({ timeline, elapsedMs, gate }: AgentExecutionMonitorProps) {
  const over = elapsedMs > PIPELINE_BUDGET_MS;
  return (
    <div>
      <section className="cv-section" aria-label="Pipeline timing">
        <ProgressBar
          label="Running total against the 120 s budget"
          helperText={`${(elapsedMs / 1000).toFixed(1)} s of 120 s`}
          value={Math.min(elapsedMs, PIPELINE_BUDGET_MS)}
          max={PIPELINE_BUDGET_MS}
          status={over ? 'error' : 'active'}
        />
      </section>

      <section className="cv-section" aria-label="Agent steps">
        <StructuredListWrapper isCondensed aria-label="Agent steps">
          <StructuredListHead>
            <StructuredListRow head>
              <StructuredListCell head>Agent</StructuredListCell>
              <StructuredListCell head>Status</StructuredListCell>
              <StructuredListCell head>Latency</StructuredListCell>
              <StructuredListCell head>Confidence</StructuredListCell>
              <StructuredListCell head>Model</StructuredListCell>
              <StructuredListCell head>Retries</StructuredListCell>
            </StructuredListRow>
          </StructuredListHead>
          <StructuredListBody>
            {timeline.map((s) => (
              <StructuredListRow key={s.agent_id} data-testid={`step-${s.agent_id}`}>
                <StructuredListCell>{`${s.agent_id} ${AGENT_NAMES[s.agent_id] ?? ''}`}</StructuredListCell>
                <StructuredListCell>
                  <Tag type={STATUS_TAG[s.status]}>{s.status}</Tag>
                </StructuredListCell>
                <StructuredListCell>
                  {s.latency_ms === undefined ? '—' : `${s.latency_ms} ms`}
                </StructuredListCell>
                <StructuredListCell>{s.confidence ? percent(s.confidence) : '—'}</StructuredListCell>
                <StructuredListCell>{s.model_id ?? '—'}</StructuredListCell>
                <StructuredListCell>{String(s.retry_count ?? 0)}</StructuredListCell>
              </StructuredListRow>
            ))}
          </StructuredListBody>
        </StructuredListWrapper>
      </section>

      {gate ? (
        <>
          <section className="cv-section" aria-label="Composite confidence">
            <h4>
              Composite confidence <span data-testid="composite">{percent(gate.composite_confidence)}</span>{' '}
              <Tag type={gate.route === 'STP' ? 'green' : 'purple'}>{gate.route}</Tag>
            </h4>
            <StructuredListWrapper isCondensed aria-label="Weighted components">
              <StructuredListBody>
                {WEIGHTS.map((w) => (
                  <StructuredListRow key={w.key}>
                    <StructuredListCell>{`${w.name} (weight ${w.weight})`}</StructuredListCell>
                    <StructuredListCell>{percent(gate.components[w.key])}</StructuredListCell>
                  </StructuredListRow>
                ))}
              </StructuredListBody>
            </StructuredListWrapper>
          </section>

          <section className="cv-section" aria-label="Gate conditions">
            <h4>Gate conditions</h4>
            <StructuredListWrapper isCondensed aria-label="Gate conditions">
              <StructuredListBody>
                {gate.conditions.map((c) => (
                  <StructuredListRow key={c.id} data-testid={`gate-${c.id}`}>
                    <StructuredListCell>{c.id}</StructuredListCell>
                    <StructuredListCell>{GATE_LABELS[c.id] ?? c.id}</StructuredListCell>
                    <StructuredListCell>
                      <Tag type={c.passed ? 'green' : 'red'}>{c.passed ? 'Pass' : 'Fail'}</Tag>
                    </StructuredListCell>
                  </StructuredListRow>
                ))}
              </StructuredListBody>
            </StructuredListWrapper>
          </section>
        </>
      ) : null}
    </div>
  );
}
