'use client';
// Human Validation Panel (T099). Buttons are hidden below the case's required authority as a convenience only: the server
// re-checks authority on every approve and override, and its refusal is shown here with the authority it names.
import { useEffect, useState } from 'react';
import { Button, InlineNotification, Select, SelectItem, TextArea, TextInput } from '@carbon/react';
import { DI_BANDS, authorityLevel, type Authority } from '@clearview/shared/enums';
import { runLetterChecklist } from '@clearview/shared/letter-checklist';
import { ApiFailure, type ComplaintDetail } from '../lib/api-client';
import { label } from '../lib/format';

export const OVERRIDE_NOTE_MIN = 20;
const MONEY = /^\d+\.\d{2}$/;

export interface PanelActions {
  approve: () => Promise<void>;
  retriage: (hint: string) => Promise<void>;
  escalate: (reason: string) => Promise<void>;
  override: (b: {
    di_band: string;
    direct_loss: string;
    interest_amount?: string;
    justification_note: string;
  }) => Promise<void>;
  preview: (b: {
    di_band: string;
    direct_loss: string;
    interest_amount?: string;
  }) => Promise<{ total_redress: string; required_authority: Authority }>;
  saveLetter: (body: string) => Promise<void>;
}

export interface HumanValidationPanelProps {
  detail: ComplaintDetail;
  role: Authority;
  actions: PanelActions;
}

const OPEN_STATUSES = new Set(['HITL_PENDING', 'IN_REVIEW']);

/** Convenience visibility only; never a control. */
export const canSeeApprove = (role: Authority, required: Authority | undefined): boolean =>
  required !== undefined && authorityLevel(role) >= authorityLevel(required);

export const failureMessage = (e: unknown): string => {
  if (e instanceof ApiFailure) {
    if (e.code === 'INSUFFICIENT_AUTHORITY')
      return `Refused: this case needs ${label(e.requiredAuthority)} approval.`;
    if (e.code === 'LETTER_COMPLIANCE_FAIL')
      return 'Refused: the letter fails a mandatory check (C1, C3 or C8). Edit the letter and save it first.';
    if (e.code === 'RETRIAGE_LIMIT_REACHED')
      return 'Refused: this case has already been re-triaged twice. Escalate it instead.';
    if (e.code === 'INVALID_STATE') return 'This case is no longer open for review.';
    if (e.code === 'INVALID_REQUEST') return 'The request was not valid. Check the fields and try again.';
  }
  return 'The action could not be completed.';
};

/** Live BR-09 preview on the editor text. Facts the browser cannot know (SRC due time, VULN-12) are left neutral: the server re-checks on save. */
export const previewChecklist = (d: ComplaintDetail, body: string) => {
  const r = d.redress;
  if (!d.letter || !r || !d.policy) return undefined;
  const now = new Date().toISOString();
  return runLetterChecklist(
    { type: d.letter.letter_type, body },
    {
      direct_loss: r.direct_loss,
      di_amount: r.di_amount,
      interest_amount: r.interest_amount,
      total_redress: r.total_redress,
    },
    {
      complaint_id: d.complaint_id,
      outcome: d.policy.outcome as 'UPHELD' | 'PARTIALLY_UPHELD' | 'NOT_UPHELD',
      vulnerable: d.vulnerable,
      has_vuln_12: false,
      dispatch_at: now,
      src_due_at: now,
      marker_ids: [],
    },
  );
};

function Feedback({ message, kind }: { message: string | undefined; kind: 'error' | 'success' }) {
  return message ? (
    <InlineNotification kind={kind} lowContrast hideCloseButton title={message} role="alert" />
  ) : null;
}

export function HumanValidationPanel({ detail, role, actions }: HumanValidationPanelProps) {
  const open = OPEN_STATUSES.has(detail.status);
  const required = detail.required_authority;
  const showApprove = open && canSeeApprove(role, required);

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string }>();
  const run = async (fn: () => Promise<void>, done: string) => {
    setBusy(true);
    setMsg(undefined);
    try {
      await fn();
      setMsg({ kind: 'success', text: done });
    } catch (e) {
      setMsg({ kind: 'error', text: failureMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const [hint, setHint] = useState('');
  const [reason, setReason] = useState('');
  const [band, setBand] = useState<string>(detail.redress?.di_band ?? 'NONE');
  const [loss, setLoss] = useState(detail.redress?.direct_loss ?? '0.00');
  const [interest, setInterest] = useState(detail.redress?.interest_amount ?? '0.00');
  const [note, setNote] = useState('');
  const [preview, setPreview] = useState<{ total_redress: string; required_authority: Authority }>();
  const [body, setBody] = useState(detail.letter?.body ?? '');

  useEffect(() => setBody(detail.letter?.body ?? ''), [detail.letter?.body, detail.letter?.version]);

  const amountsOk = MONEY.test(loss) && MONEY.test(interest);
  useEffect(() => {
    if (!open || !amountsOk) {
      setPreview(undefined);
      return;
    }
    let live = true;
    actions
      .preview({ di_band: band, direct_loss: loss, interest_amount: interest })
      .then((p) => live && setPreview(p))
      .catch(() => live && setPreview(undefined));
    return () => {
      live = false;
    };
    // `actions` is rebuilt on each page render; the inputs drive the preview.
  }, [open, amountsOk, band, loss, interest]);

  if (!open) {
    return (
      <p className="cv-muted" data-testid="panel-closed">
        This case is {label(detail.status)}; no reviewer actions are available.
      </p>
    );
  }

  const checklist = previewChecklist(detail, body);
  const noteOk = note.trim().length >= OVERRIDE_NOTE_MIN;

  return (
    <div data-testid="human-validation-panel">
      <Feedback message={msg?.text} kind={msg?.kind ?? 'error'} />

      <section className="cv-section" aria-label="Approval">
        {showApprove ? (
          <Button
            kind="primary"
            disabled={busy}
            onClick={() => run(actions.approve, 'Approved and dispatched.')}
          >
            Approve and dispatch
          </Button>
        ) : (
          <p className="cv-muted" data-testid="approve-hidden">
            Approval needs {label(required)} or above. You are signed in as {label(role)}.
          </p>
        )}
      </section>

      <section className="cv-section" aria-label="Request agent re-triage">
        <TextInput
          id="retriage-hint"
          labelText="Re-triage note (required)"
          value={hint}
          maxLength={2000}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setHint(e.target.value)}
        />
        <Button
          kind="secondary"
          disabled={busy || hint.trim().length === 0}
          onClick={() => run(() => actions.retriage(hint.trim()), 'Re-triage requested.')}
        >
          Request agent re-triage
        </Button>
      </section>

      <section className="cv-section" aria-label="Escalate to Investigations">
        <TextInput
          id="escalate-reason"
          labelText="Escalation reason (required)"
          value={reason}
          maxLength={2000}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setReason(e.target.value)}
        />
        <Button
          kind="danger--tertiary"
          disabled={busy || reason.trim().length === 0}
          onClick={() => run(() => actions.escalate(reason.trim()), 'Escalated to Investigations.')}
        >
          Escalate to Investigations
        </Button>
      </section>

      <section className="cv-section" aria-label="Redress override">
        <h4>Redress override</h4>
        <div className="cv-grid-2">
          <Select
            id="override-band"
            labelText="Distress and inconvenience band"
            value={band}
            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setBand(e.target.value)}
          >
            {DI_BANDS.map((b) => (
              <SelectItem key={b} value={b} text={label(b)} />
            ))}
          </Select>
          <TextInput
            id="override-loss"
            labelText="Direct loss (£)"
            value={loss}
            invalid={!MONEY.test(loss)}
            invalidText="Use pounds and pence, for example 35.00"
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setLoss(e.target.value)}
          />
          <TextInput
            id="override-interest"
            labelText="Interest or adjustment (£)"
            value={interest}
            invalid={!MONEY.test(interest)}
            invalidText="Use pounds and pence, for example 0.00"
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setInterest(e.target.value)}
          />
        </div>
        <p data-testid="override-preview" aria-live="polite">
          {preview
            ? `New total £${preview.total_redress}. Approval would need ${label(preview.required_authority)}.`
            : 'Enter valid amounts to see the resulting total and required authority.'}
        </p>
        <TextArea
          id="override-note"
          labelText={`Justification note (at least ${OVERRIDE_NOTE_MIN} characters)`}
          value={note}
          maxLength={2000}
          invalid={note.length > 0 && !noteOk}
          invalidText={`The note needs at least ${OVERRIDE_NOTE_MIN} characters.`}
          onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setNote(e.target.value)}
        />
        <Button
          kind="tertiary"
          disabled={busy || !amountsOk || !noteOk}
          onClick={() =>
            run(
              () =>
                actions
                  .override({
                    di_band: band,
                    direct_loss: loss,
                    interest_amount: interest,
                    justification_note: note.trim(),
                  })
                  .then(() => setNote('')),
              'Redress override saved.',
            )
          }
        >
          Save override
        </Button>
      </section>

      <section className="cv-section" aria-label="Letter editor">
        <h4>Letter editor</h4>
        <TextArea
          id="letter-editor"
          labelText="Letter text"
          rows={14}
          value={body}
          maxLength={20_000}
          onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setBody(e.target.value)}
        />
        {checklist ? (
          <ul aria-label="Live letter checks" data-testid="live-checklist">
            {checklist.checks.map((c) => (
              <li key={c.check_id} data-testid={`live-${c.check_id}`}>
                {c.check_id}: {c.passed ? 'pass' : 'fail'} {c.detail}
              </li>
            ))}
          </ul>
        ) : null}
        <p className="cv-muted">
          Preview only. The server re-runs every check when you save, and approval is blocked while C1, C3 or
          C8 fails.
        </p>
        <Button
          kind="tertiary"
          disabled={busy || body.trim().length === 0 || body === detail.letter?.body}
          onClick={() => run(() => actions.saveLetter(body), 'Letter saved as a new version.')}
        >
          Save letter
        </Button>
      </section>
    </div>
  );
}
