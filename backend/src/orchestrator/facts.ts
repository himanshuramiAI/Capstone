// Read-model helpers for the orchestrator: current case facts and the four gate components recomputed from stored data,
// so the gate can be re-run at dispatch time or after a human edit without keeping anything in memory.
import {
  appliedMarkerIds,
  confidenceFromDecimalString,
  evidenceCompleteness,
  type Components,
  type MarkerId,
  type SourceResult,
} from '@clearview/shared';
import { getComplaint, listMarkers, type ComplaintRow, type MarkerRow } from '../persistence/complaints.ts';
import { listEvidence, type EvidenceRow } from '../persistence/evidence.ts';
import { latestLetter, type LetterRow } from '../persistence/letters.ts';
import { latestAssessment } from '../persistence/policy.ts';
import type { Tx } from '../persistence/sql.ts';

export interface Facts {
  c: ComplaintRow;
  markers: MarkerRow[];
  applied: MarkerId[];
  vulnerable: boolean;
  has_vuln_12: boolean;
}

export const loadFacts = async (tx: Tx, id: string): Promise<Facts> => {
  const c = await getComplaint(tx, id);
  if (!c) throw new Error('complaint not found');
  const markers = await listMarkers(tx, id);
  const applied = appliedMarkerIds(markers);
  return { c, markers, applied, vulnerable: applied.length > 0, has_vuln_12: applied.includes('VULN-12') };
};

export const loadComponents = async (tx: Tx, c: ComplaintRow): Promise<Components> => {
  const evidence = await listEvidence(tx, c.complaint_id);
  const results: SourceResult[] = evidence
    .filter((e) => e.reference === null)
    .map((e) => ({ source: e.source, status: e.status, window_limited: e.window_limited }));
  const policy = await latestAssessment(tx, c.complaint_id);
  const letter = await latestLetter(tx, c.complaint_id);
  return {
    triage_confidence: c.triage_confidence ? confidenceFromDecimalString(c.triage_confidence) : undefined,
    evidence_completeness: c.issue_category
      ? evidenceCompleteness(c.issue_category, { channel: c.channel, has_transcript_ref: c.transcript_ref !== null }, results)
      : undefined,
    policy_confidence: policy ? confidenceFromDecimalString(policy.policy_confidence) : undefined,
    draft_compliance_score: letter ? confidenceFromDecimalString(letter.draft_compliance_score) : undefined,
  };
};

/** C1, C3 and C8 are mandatory (BR-09): any one failing sets LETTER_COMPLIANCE_FAIL. */
export const mandatoryFailure = (letter: LetterRow | undefined): boolean =>
  letter === undefined || letter.compliance_checks.some((k) => (k.check_id === 'C1' || k.check_id === 'C3' || k.check_id === 'C8') && !k.passed);

/** An ATM cash-dispense fault found in CAMS lifts the default tier (BR-01). */
export const atmDispenseFailure = (evidence: readonly EvidenceRow[]): boolean =>
  evidence.some((e) => e.source === 'CAMS' && e.reference !== null && e.description.startsWith('ATM fault'));
