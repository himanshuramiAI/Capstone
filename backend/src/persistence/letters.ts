// Letters are versioned and insert-only (app_rw has no UPDATE on letters). A redraft or an edit adds version n+1.
import type { LetterType } from '@clearview/shared';
import type { Tx } from './sql.ts';

export interface CheckOut {
  check_id: string;
  passed: boolean;
  detail: string;
}

export interface LetterInsert {
  letter_id: string;
  complaint_id: string;
  version: number;
  letter_type: LetterType;
  subject: string;
  body: string;
  author: string;
  compliance_checks: readonly CheckOut[];
  /** Integer ten-thousandths. */
  draft_compliance_score: number;
}

export const insertLetter = async (tx: Tx, l: LetterInsert): Promise<void> => {
  await tx.query(
    `INSERT INTO letters(letter_id, complaint_id, version, letter_type, subject, body, author, compliance_checks, draft_compliance_score)
     VALUES ($1,$2,$3,$4::"LetterType",$5,$6,$7,$8::jsonb,$9)`,
    [l.letter_id, l.complaint_id, l.version, l.letter_type, l.subject, l.body, l.author, JSON.stringify(l.compliance_checks), (l.draft_compliance_score / 10000).toFixed(4)],
  );
};

export interface LetterRow {
  letter_id: string;
  version: number;
  letter_type: LetterType;
  subject: string;
  body: string;
  author: string;
  compliance_checks: CheckOut[];
  draft_compliance_score: string;
}

export const latestLetter = async (tx: Tx, id: string): Promise<LetterRow | undefined> =>
  (
    await tx.query<LetterRow>(
      `SELECT letter_id, version, letter_type, subject, body, author, compliance_checks, draft_compliance_score::text AS draft_compliance_score
       FROM letters WHERE complaint_id = $1 ORDER BY version DESC LIMIT 1`,
      [id],
    )
  )[0];

export const letterId = (complaintId: string, version: number): string => `LET-${complaintId}-${String(version).padStart(2, '0')}`;

/** Adds version n+1 (never updates a row). Returns the stored letter. */
export const appendLetterVersion = async (tx: Tx, l: Omit<LetterInsert, 'letter_id' | 'version'>): Promise<LetterRow> => {
  const prev = await latestLetter(tx, l.complaint_id);
  const version = (prev?.version ?? 0) + 1;
  const id = letterId(l.complaint_id, version);
  await insertLetter(tx, { ...l, letter_id: id, version });
  return (await latestLetter(tx, l.complaint_id))!;
};
