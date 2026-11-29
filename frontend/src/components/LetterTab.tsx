'use client';
// Letter tab (T098): the latest letter version with its BR-09 checklist results as stored by the server.
import { Tag } from '@carbon/react';
import type { Letter } from '../lib/api-client';
import { label, percent } from '../lib/format';

export function LetterTab({ letter }: { letter?: Letter | undefined }) {
  if (!letter) return <p className="cv-muted">No letter has been drafted yet.</p>;
  return (
    <div className="cv-grid-2">
      <section aria-label="Letter">
        <h4>
          {letter.subject ?? 'Letter'}{' '}
          <Tag type="gray">{`${label(letter.letter_type)} v${letter.version}`}</Tag>
        </h4>
        <p className="cv-muted">Author {letter.author ?? '—'}</p>
        <div className="cv-letter" data-testid="letter-body">
          {letter.body}
        </div>
      </section>
      <section aria-label="Compliance checks">
        <h4>Compliance checks, score {percent(letter.draft_compliance_score)}</h4>
        <ul>
          {letter.compliance_checks.map((c) => (
            <li key={c.check_id} data-testid={`check-${c.check_id}`}>
              <Tag type={c.passed ? 'green' : 'red'}>{c.passed ? 'Pass' : 'Fail'}</Tag> {c.check_id}{' '}
              {c.detail ?? ''}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
