'use client';
// Evidence tab (T098): records grouped by source, with source status and the history-window notice.
import { Tag } from '@carbon/react';
import type { EvidenceItem } from '../lib/api-client';
import { gbp, label } from '../lib/format';

export function EvidenceTab({
  evidence,
  completeness,
}: {
  evidence: readonly EvidenceItem[];
  completeness?: string | undefined;
}) {
  const bySource = new Map<string, EvidenceItem[]>();
  for (const e of evidence) bySource.set(e.source, [...(bySource.get(e.source) ?? []), e]);
  if (bySource.size === 0) return <p className="cv-muted">No evidence has been gathered yet.</p>;
  return (
    <div>
      {completeness ? <p className="cv-muted">Evidence completeness: {completeness}</p> : null}
      {[...bySource.entries()].map(([source, items]) => {
        const head = items.find((i) => !i.reference) ?? items[0]!;
        return (
          <section
            key={source}
            className="cv-section"
            aria-label={`Evidence from ${source}`}
            data-testid={`evidence-${source}`}
          >
            <h4>
              {source}{' '}
              <Tag type={head.status === 'OK' ? 'green' : head.status === 'EMPTY' ? 'gray' : 'red'}>
                {label(head.status)}
              </Tag>
              {items.some((i) => i.window_limited) ? (
                <Tag type="warm-gray">History window limited to 90 days</Tag>
              ) : null}
            </h4>
            <ul>
              {items.map((i) => (
                <li key={i.evidence_id}>
                  {i.description}
                  {i.reference ? <span className="cv-muted"> [{i.reference}]</span> : null}
                  {i.amount ? ` ${gbp(i.amount)}` : ''}
                  {i.posted_at ? <span className="cv-muted"> {i.posted_at.slice(0, 10)}</span> : null}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
