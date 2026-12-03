// Client-side checks for complaint intake. They mirror the backend zod schema in backend/src/api/routes/complaints.ts so a bad
// file is reported at once, but they are convenience only: POST /v1/complaints validates again and is the real control.
// Reasons name the field and never echo complaint text.
import { CHANNELS, type Channel } from '@clearview/shared/enums';

export const MAX_FILES = 10;
/** Same ceiling as the BFF request-body limit. */
export const MAX_FILE_BYTES = 256 * 1024;

export interface ComplaintBody {
  customer_id: string;
  channel: Channel;
  raw_text: string;
  transcript_ref?: string;
  received_at?: string;
}

export type Validation = { ok: true; body: ComplaintBody } | { ok: false; reason: string };

const ALLOWED = new Set(['customer_id', 'channel', 'raw_text', 'transcript_ref', 'received_at']);
// UTC only, as z.iso.datetime() accepts by default (no offsets).
const UTC_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

const bad = (reason: string): Validation => ({ ok: false, reason });
const isText = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v.length >= 1 && v.length <= max;

export const validateComplaint = (input: unknown): Validation => {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return bad('The file must contain one JSON object (one complaint).');
  }
  const o = input as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!ALLOWED.has(k)) return bad('Unknown field in the complaint.');
  if (!isText(o.customer_id, 64)) return bad('customer_id is required (1 to 64 characters).');
  if (typeof o.channel !== 'string' || !(CHANNELS as readonly string[]).includes(o.channel)) {
    return bad(`channel must be one of ${CHANNELS.join(', ')}.`);
  }
  if (!isText(o.raw_text, 10_000)) return bad('raw_text is required (1 to 10,000 characters).');
  if (o.transcript_ref !== undefined) {
    if (!isText(o.transcript_ref, 64)) return bad('transcript_ref must be 1 to 64 characters.');
    if (o.channel !== 'CALL_CENTRE') return bad('transcript_ref is only allowed on the CALL_CENTRE channel.');
  }
  if (o.received_at !== undefined) {
    if (
      typeof o.received_at !== 'string' ||
      !UTC_DATETIME.test(o.received_at) ||
      Number.isNaN(Date.parse(o.received_at))
    ) {
      return bad('received_at must be a UTC ISO date-time such as 2026-03-01T09:00:00Z.');
    }
  }
  return { ok: true, body: o as unknown as ComplaintBody };
};
