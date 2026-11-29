'use client';
// Policy and redress tab (T098): DISP rule, outcome and rationale, labelled synthetic precedent matches, redress breakdown and
// the authority the redress needs.
import {
  StructuredListBody,
  StructuredListCell,
  StructuredListRow,
  StructuredListWrapper,
  Tag,
} from '@carbon/react';
import type { PolicyView, RedressView } from '../lib/api-client';
import { gbp, label, percent } from '../lib/format';

export function PolicyRedressTab({
  policy,
  redress,
}: {
  policy?: PolicyView | undefined;
  redress?: RedressView | undefined;
}) {
  if (!policy && !redress) return <p className="cv-muted">No policy assessment yet.</p>;
  return (
    <div className="cv-grid-2">
      {policy ? (
        <section aria-label="Policy assessment">
          <h4>Policy assessment</h4>
          <p>
            <Tag type="blue">{policy.disp_rule}</Tag> <Tag type="purple">{label(policy.outcome)}</Tag> Policy
            confidence {percent(policy.policy_confidence)}
          </p>
          <p>{policy.outcome_rationale}</p>
          <h5>Precedent matches (synthetic data)</h5>
          {policy.precedent_matches.length === 0 ? (
            <p className="cv-muted">None above the similarity floor.</p>
          ) : (
            <ul>
              {policy.precedent_matches.map((p) => (
                <li key={p.precedent_id}>
                  {p.precedent_id} {label(p.outcome)}, similarity {(p.similarity / 100).toFixed(2)}%{' '}
                  {p.synthetic ? <Tag type="gray">Synthetic</Tag> : null}
                </li>
              ))}
            </ul>
          )}
          <p className="cv-muted">Index {policy.index_version}</p>
        </section>
      ) : null}
      {redress ? (
        <section aria-label="Redress breakdown" data-testid="redress-breakdown">
          <h4>Redress</h4>
          <StructuredListWrapper isCondensed aria-label="Redress breakdown">
            <StructuredListBody>
              <StructuredListRow>
                <StructuredListCell>Direct loss</StructuredListCell>
                <StructuredListCell>{gbp(redress.direct_loss)}</StructuredListCell>
              </StructuredListRow>
              <StructuredListRow>
                <StructuredListCell>{`Distress and inconvenience (${label(redress.di_band)})`}</StructuredListCell>
                <StructuredListCell>{gbp(redress.di_amount)}</StructuredListCell>
              </StructuredListRow>
              <StructuredListRow>
                <StructuredListCell>{`Interest (${redress.deprivation_days} days)`}</StructuredListCell>
                <StructuredListCell>{gbp(redress.interest_amount)}</StructuredListCell>
              </StructuredListRow>
              <StructuredListRow>
                <StructuredListCell>
                  <strong>Total</strong>
                </StructuredListCell>
                <StructuredListCell>
                  <strong data-testid="total-redress">{gbp(redress.total_redress)}</strong>
                </StructuredListCell>
              </StructuredListRow>
            </StructuredListBody>
          </StructuredListWrapper>
          <p>
            Required authority <Tag type="teal">{label(redress.required_authority)}</Tag>
            {redress.approval_basis ? <Tag type="green">{label(redress.approval_basis)}</Tag> : null}
          </p>
          {redress.override_note ? <p className="cv-muted">Override note: {redress.override_note}</p> : null}
        </section>
      ) : null}
    </div>
  );
}
