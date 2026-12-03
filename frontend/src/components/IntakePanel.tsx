'use client';
// "New complaint" panel: one single-complaint form and a multi-file JSON upload (one complaint per file, at most 10 files).
// Every complaint is filed with the existing POST /v1/complaints, one at a time, and the pipeline then runs in the background.
// The checks here are convenience only: the backend validates again, and the customer id must already exist there.
import Link from 'next/link';
import { useState } from 'react';
import { Button, Select, SelectItem, TextArea, TextInput } from '@carbon/react';
import { CHANNELS, type Channel } from '@clearview/shared/enums';
import { ApiFailure } from '../lib/api-client';
import { MAX_FILES, MAX_FILE_BYTES, validateComplaint, type ComplaintBody } from '../lib/intake';
import { label } from '../lib/format';

interface Row {
  name: string;
  state: 'pending' | 'accepted' | 'rejected';
  complaint_id?: string;
  reason?: string;
}

export interface IntakePanelProps {
  onSubmit: (body: ComplaintBody) => Promise<{ complaint_id: string }>;
  /** Called once after a form submission or an upload batch has finished, so the list and KPIs can refresh. */
  onDone?: () => void;
}

const serverReason = (e: unknown): string => {
  if (e instanceof ApiFailure) {
    if (e.status === 400) {
      return 'The server refused this complaint. Check that the customer id exists and the fields are valid.';
    }
    if (e.status === 401 || e.status === 403) return 'Your session has expired. Choose a role again.';
    if (e.status === 429) return 'Too many requests. Wait a minute and try again.';
  }
  return 'The complaint could not be submitted.';
};

const readText = (f: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('read'));
    r.readAsText(f);
  });

export function IntakePanel({ onSubmit, onDone }: IntakePanelProps) {
  const [customerId, setCustomerId] = useState('');
  const [channel, setChannel] = useState<Channel>('EMAIL');
  const [text, setText] = useState('');
  const [transcript, setTranscript] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);

  const patch = (i: number, r: Row) => setRows((cur) => cur.map((x, j) => (j === i ? r : x)));

  const file = async (body: ComplaintBody, i: number, name: string) => {
    try {
      const { complaint_id } = await onSubmit(body);
      patch(i, { name, state: 'accepted', complaint_id });
      return true;
    } catch (e) {
      patch(i, { name, state: 'rejected', reason: serverReason(e) });
      return false;
    }
  };

  const submitForm = async () => {
    setFormError(null);
    const candidate: Record<string, unknown> = {
      customer_id: customerId.trim(),
      channel,
      raw_text: text,
    };
    if (channel === 'CALL_CENTRE' && transcript.trim() !== '') candidate.transcript_ref = transcript.trim();
    const v = validateComplaint(candidate);
    if (!v.ok) {
      setFormError(v.reason);
      return;
    }
    setBusy(true);
    setRows([{ name: 'Form', state: 'pending' }]);
    const ok = await file(v.body, 0, 'Form');
    if (ok) setText('');
    setBusy(false);
    onDone?.();
  };

  const upload = async (list: FileList | null) => {
    setUploadError(null);
    const files = list ? Array.from(list) : [];
    if (files.length === 0) return;
    if (files.length > MAX_FILES) {
      setRows([]);
      setUploadError(`Choose at most ${MAX_FILES} files at a time.`);
      return;
    }
    setBusy(true);
    setRows(files.map((f) => ({ name: f.name, state: 'pending' })));
    // One at a time: clear per-file status, and the pipeline starts in the background for each accepted file.
    for (const [i, f] of files.entries()) {
      if (f.size > MAX_FILE_BYTES) {
        patch(i, {
          name: f.name,
          state: 'rejected',
          reason: `File is larger than ${MAX_FILE_BYTES / 1024} KB.`,
        });
        continue;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(await readText(f));
      } catch {
        patch(i, { name: f.name, state: 'rejected', reason: 'File is not valid JSON.' });
        continue;
      }
      const v = validateComplaint(parsed);
      if (!v.ok) {
        patch(i, { name: f.name, state: 'rejected', reason: v.reason });
        continue;
      }
      await file(v.body, i, f.name);
    }
    setBusy(false);
    onDone?.();
  };

  return (
    <section className="cv-intake" data-testid="intake-panel" aria-label="New complaint">
      <h3>New complaint</h3>
      <p className="cv-muted">
        File one complaint with the form, or upload up to {MAX_FILES} JSON files (one complaint per file). The
        customer id must already exist. Each accepted complaint is processed by the four-agent pipeline.
      </p>
      <div className="cv-intake-form">
        <TextInput
          id="intake-customer-id"
          data-testid="intake-customer-id"
          labelText="Customer id"
          placeholder="CUST-000001"
          value={customerId}
          onChange={(e) => setCustomerId(e.target.value)}
        />
        <Select
          id="intake-channel"
          data-testid="intake-channel"
          labelText="Channel"
          value={channel}
          onChange={(e) => setChannel(e.target.value as Channel)}
        >
          {CHANNELS.map((c) => (
            <SelectItem key={c} value={c} text={label(c)} />
          ))}
        </Select>
        {channel === 'CALL_CENTRE' ? (
          <TextInput
            id="intake-transcript"
            data-testid="intake-transcript"
            labelText="Transcript reference (optional)"
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
          />
        ) : null}
        <TextArea
          id="intake-text"
          data-testid="intake-text"
          labelText="Complaint text"
          rows={4}
          maxCount={10_000}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {formError ? (
          <p role="alert" data-testid="intake-form-error">
            {formError}
          </p>
        ) : null}
        <Button size="sm" data-testid="intake-submit" disabled={busy} onClick={() => void submitForm()}>
          Submit complaint
        </Button>
      </div>
      <div className="cv-intake-upload">
        <label htmlFor="intake-files">Or upload JSON files</label>
        <input
          id="intake-files"
          data-testid="intake-files"
          type="file"
          multiple
          accept=".json,application/json"
          disabled={busy}
          onChange={(e) => {
            const input = e.target;
            void upload(input.files).finally(() => {
              input.value = '';
            });
          }}
        />
        {uploadError ? (
          <p role="alert" data-testid="intake-upload-error">
            {uploadError}
          </p>
        ) : null}
      </div>
      {rows.length > 0 ? (
        <ul className="cv-intake-results" aria-live="polite">
          {rows.map((r, i) => (
            <li key={`${i}-${r.name}`} data-testid={`intake-result-${i}`}>
              <strong>{r.name}</strong> {r.state === 'pending' ? 'Submitting…' : null}
              {r.state === 'accepted' ? (
                <>
                  Accepted: <Link href={`/complaints/${r.complaint_id}`}>{r.complaint_id}</Link>
                </>
              ) : null}
              {r.state === 'rejected' ? `Rejected: ${r.reason}` : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
