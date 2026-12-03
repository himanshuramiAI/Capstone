// @vitest-environment jsdom
// Complaint intake from the UI: one new-complaint form and a multi-file JSON upload (one complaint per file, at most 10 files).
// The client checks mirror the backend zod schema for fast feedback only; the backend (POST /v1/complaints) is the real control.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IntakePanel } from '../../src/components/IntakePanel';
import { ApiFailure } from '../../src/lib/api-client';
import { MAX_FILES, MAX_FILE_BYTES, validateComplaint } from '../../src/lib/intake';

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

// Carbon's TextArea observes its size; jsdom has no ResizeObserver.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

afterEach(cleanup);

const valid = {
  customer_id: 'CUST-000001',
  channel: 'EMAIL',
  raw_text: 'I was charged twice for the same card payment.',
};
const file = (name: string, content: unknown): File =>
  new File([typeof content === 'string' ? content : JSON.stringify(content)], name, {
    type: 'application/json',
  });

describe('validateComplaint (mirrors the backend intake schema)', () => {
  it('accepts the three required fields', () => {
    expect(validateComplaint(valid)).toEqual({ ok: true, body: valid });
  });

  it('accepts a CALL_CENTRE complaint with a transcript_ref and a UTC received_at', () => {
    const body = {
      ...valid,
      channel: 'CALL_CENTRE',
      transcript_ref: 'TR-1',
      received_at: '2026-03-01T09:00:00Z',
    };
    expect(validateComplaint(body)).toEqual({ ok: true, body });
  });

  it.each([
    ['not an object', 'text'],
    ['an array', [valid]],
    ['null', null],
    ['unknown field', { ...valid, extra: 1 }],
    ['missing customer_id', { channel: 'EMAIL', raw_text: 'x' }],
    ['empty customer_id', { ...valid, customer_id: '' }],
    ['customer_id over 64', { ...valid, customer_id: 'C'.repeat(65) }],
    ['unknown channel', { ...valid, channel: 'FAX' }],
    ['empty raw_text', { ...valid, raw_text: '' }],
    ['raw_text over 10000', { ...valid, raw_text: 'x'.repeat(10_001) }],
    ['transcript_ref on a non call-centre channel', { ...valid, transcript_ref: 'TR-1' }],
    ['non-string transcript_ref', { ...valid, channel: 'CALL_CENTRE', transcript_ref: 5 }],
    ['received_at with an offset', { ...valid, received_at: '2026-03-01T09:00:00+01:00' }],
    ['received_at not a date', { ...valid, received_at: 'yesterday' }],
  ])('rejects %s', (_name, body) => {
    expect(validateComplaint(body).ok).toBe(false);
  });

  it('names the offending field but never echoes the complaint text', () => {
    const r = validateComplaint({ ...valid, channel: 'FAX', raw_text: 'secret words' });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toMatch(/channel/);
      expect(r.reason).not.toMatch(/secret words/);
    }
  });

  it('exposes the limits: 10 files, 256 KB per file', () => {
    expect(MAX_FILES).toBe(10);
    expect(MAX_FILE_BYTES).toBe(256 * 1024);
  });
});

describe('IntakePanel: single complaint form', () => {
  it('submits the form fields and links to the new case', async () => {
    const onSubmit = vi.fn(async () => ({ complaint_id: 'CMP-abc' }));
    render(<IntakePanel onSubmit={onSubmit} />);
    fireEvent.change(screen.getByTestId('intake-customer-id'), { target: { value: 'CUST-000007' } });
    fireEvent.change(screen.getByTestId('intake-channel'), { target: { value: 'MOBILE_APP' } });
    fireEvent.change(screen.getByTestId('intake-text'), { target: { value: 'My card was declined.' } });
    fireEvent.click(screen.getByTestId('intake-submit'));
    await waitFor(() => expect(screen.getByTestId('intake-result-0')).toBeTruthy());
    expect(onSubmit).toHaveBeenCalledWith({
      customer_id: 'CUST-000007',
      channel: 'MOBILE_APP',
      raw_text: 'My card was declined.',
    });
    expect(screen.getByTestId('intake-result-0').querySelector('a')?.getAttribute('href')).toBe(
      '/complaints/CMP-abc',
    );
  });

  it('only offers the transcript reference for the call-centre channel', () => {
    render(<IntakePanel onSubmit={vi.fn()} />);
    expect(screen.queryByTestId('intake-transcript')).toBeNull();
    fireEvent.change(screen.getByTestId('intake-channel'), { target: { value: 'CALL_CENTRE' } });
    expect(screen.getByTestId('intake-transcript')).toBeTruthy();
  });

  it('does not call the server when a required field is empty', () => {
    const onSubmit = vi.fn();
    render(<IntakePanel onSubmit={onSubmit} />);
    fireEvent.click(screen.getByTestId('intake-submit'));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByTestId('intake-form-error')).toBeTruthy();
  });

  it('shows a generic reason when the server refuses (for example an unknown customer id)', async () => {
    const onSubmit = vi.fn(async () => {
      throw new ApiFailure(400, 'INVALID_REQUEST');
    });
    render(<IntakePanel onSubmit={onSubmit} />);
    fireEvent.change(screen.getByTestId('intake-customer-id'), { target: { value: 'CUST-NOPE' } });
    fireEvent.change(screen.getByTestId('intake-text'), { target: { value: 'text' } });
    fireEvent.click(screen.getByTestId('intake-submit'));
    await waitFor(() => expect(screen.getByTestId('intake-result-0')).toBeTruthy());
    const row = screen.getByTestId('intake-result-0').textContent ?? '';
    expect(row).toMatch(/rejected/i);
    expect(row).toMatch(/customer id/i);
    expect(row).not.toMatch(/text$/);
  });
});

describe('IntakePanel: JSON upload', () => {
  const upload = (files: File[]) =>
    fireEvent.change(screen.getByTestId('intake-files'), { target: { files } });

  it('accepts several .json files and allows multiple selection', () => {
    render(<IntakePanel onSubmit={vi.fn()} />);
    const input = screen.getByTestId('intake-files') as HTMLInputElement;
    expect(input.multiple).toBe(true);
    expect(input.accept).toMatch(/\.json/);
  });

  it('posts one complaint per file, in order, one at a time', async () => {
    const order: string[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const onSubmit = vi.fn(async (b: { customer_id: string }) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      order.push(b.customer_id);
      inFlight -= 1;
      return { complaint_id: `CMP-${b.customer_id}` };
    });
    render(<IntakePanel onSubmit={onSubmit} />);
    upload([
      file('a.json', { ...valid, customer_id: 'CUST-000001' }),
      file('b.json', { ...valid, customer_id: 'CUST-000002' }),
      file('c.json', { ...valid, customer_id: 'CUST-000003' }),
    ]);
    await waitFor(() => expect(screen.getAllByTestId(/^intake-result-/)).toHaveLength(3));
    await waitFor(() => expect(order).toHaveLength(3));
    expect(order).toEqual(['CUST-000001', 'CUST-000002', 'CUST-000003']);
    expect(maxInFlight).toBe(1);
    expect(screen.getByTestId('intake-result-1').textContent).toContain('b.json');
    expect(screen.getByTestId('intake-result-1').querySelector('a')?.getAttribute('href')).toBe(
      '/complaints/CMP-CUST-000002',
    );
  });

  it('refuses a selection of more than 10 files and sends nothing', async () => {
    const onSubmit = vi.fn(async () => ({ complaint_id: 'CMP-x' }));
    render(<IntakePanel onSubmit={onSubmit} />);
    upload(Array.from({ length: 11 }, (_v, i) => file(`f${i}.json`, valid)));
    await waitFor(() => expect(screen.getByTestId('intake-upload-error').textContent).toMatch(/10/));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.queryAllByTestId(/^intake-result-/)).toHaveLength(0);
  });

  it('accepts exactly 10 files', async () => {
    const onSubmit = vi.fn(async () => ({ complaint_id: 'CMP-x' }));
    render(<IntakePanel onSubmit={onSubmit} />);
    upload(Array.from({ length: 10 }, (_v, i) => file(`f${i}.json`, valid)));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(10));
  });

  it('rejects a file that is not JSON, is invalid or is too large, without calling the server for it', async () => {
    const onSubmit = vi.fn(async () => ({ complaint_id: 'CMP-ok' }));
    render(<IntakePanel onSubmit={onSubmit} />);
    const big = new File(['x'], 'big.json', { type: 'application/json' });
    Object.defineProperty(big, 'size', { value: MAX_FILE_BYTES + 1 });
    upload([
      file('bad.json', '{not json'),
      file('wrong.json', { ...valid, channel: 'FAX' }),
      big,
      file('ok.json', valid),
    ]);
    await waitFor(() => expect(screen.getAllByTestId(/^intake-result-/)).toHaveLength(4));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('intake-result-0').textContent).toMatch(/not valid JSON/i);
    expect(screen.getByTestId('intake-result-1').textContent).toMatch(/channel/);
    expect(screen.getByTestId('intake-result-2').textContent).toMatch(/256 KB/);
    expect(screen.getByTestId('intake-result-3').querySelector('a')).toBeTruthy();
  });

  it('keeps going after the server refuses one file', async () => {
    const onSubmit = vi
      .fn<(b: unknown) => Promise<{ complaint_id: string }>>()
      .mockRejectedValueOnce(new ApiFailure(400, 'INVALID_REQUEST'))
      .mockResolvedValueOnce({ complaint_id: 'CMP-2' });
    render(<IntakePanel onSubmit={onSubmit} />);
    upload([file('one.json', valid), file('two.json', valid)]);
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByTestId('intake-result-1').querySelector('a')).toBeTruthy());
    expect(screen.getByTestId('intake-result-0').textContent).toMatch(/rejected/i);
  });

  it('calls onDone once after a batch so the list and KPIs can refresh', async () => {
    const onDone = vi.fn();
    render(<IntakePanel onSubmit={vi.fn(async () => ({ complaint_id: 'CMP-1' }))} onDone={onDone} />);
    upload([file('a.json', valid), file('b.json', valid)]);
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  });
});
