// T082: reviewer journeys through the service layer over the real pipeline (synthetic oracle model): approval and dispatch, refusal,
// letter edit, failed dispatch, escalation and re-triage.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ReviewError,
  approve,
  editLetter,
  escalate,
  requestRetriage,
  type Reviewer,
} from '../../src/orchestrator/review-service.ts';
import { runPipeline } from '../../src/orchestrator/pipeline.ts';
import { latestLetter } from '../../src/persistence/letters.ts';
import { RetriageAwareModel } from '../helpers/retriage-model.ts';
import { startStack, type Stack } from '../helpers/stack.ts';

const lead: Reviewer = { id: 'REV-TEAMLEAD-01', role: 'TEAM_LEAD' };
const analyst: Reviewer = { id: 'REV-ANALYST-01', role: 'ANALYST' };
const manager: Reviewer = { id: 'REV-MANAGER-01', role: 'MANAGER' };

const status = async (s: Stack, id: string) =>
  (await s.db.query<{ status: string; approval_basis: string | null; retriage_count: number }>(
    'SELECT status, approval_basis, retriage_count FROM complaints WHERE complaint_id = $1',
    [id],
  )).rows[0]!;
const types = async (s: Stack, id: string) => (await s.auditReader.events(id)).map((e) => e.event_type);
const rejection = async (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e);

describe('review flow (happy paths)', () => {
  let stack: Stack;
  let model: RetriageAwareModel;
  beforeAll(async () => {
    model = new RetriageAwareModel();
    stack = await startStack({ model });
    for (const id of ['CMP-GOLD-0094', 'CMP-900001', 'CMP-900004', 'CMP-900003']) await runPipeline(stack.deps, id);
  }, 180_000);
  afterAll(async () => stack.close());

  it('an Analyst is refused on a TEAM_LEAD case: REFUSED row, audit event, state unchanged', async () => {
    const err = await rejection(approve(stack.deps, 'CMP-GOLD-0094', analyst));
    expect(err).toBeInstanceOf(ReviewError);
    expect(err).toMatchObject({ status: 403, code: 'INSUFFICIENT_AUTHORITY' });
    expect((await status(stack, 'CMP-GOLD-0094')).status).toBe('HITL_PENDING');
    const refused = await stack.db.query(`SELECT 1 FROM review_actions WHERE action_type = 'REFUSED'`);
    expect(refused.rows.length).toBeGreaterThanOrEqual(1);
    const events = await stack.auditReader.events('CMP-GOLD-0094');
    expect(events.some((e) => (e.payload as { action?: string }).action === 'REFUSED')).toBe(true);
  });

  it('a Team Lead approves CMP-GOLD-0094: HUMAN_APPROVED then DISPATCHED, basis HUMAN_TEAM_LEAD', async () => {
    await approve(stack.deps, 'CMP-GOLD-0094', lead);
    const row = await status(stack, 'CMP-GOLD-0094');
    expect(row).toMatchObject({ status: 'DISPATCHED', approval_basis: 'HUMAN_TEAM_LEAD' });
    const t = await types(stack, 'CMP-GOLD-0094');
    expect(t.indexOf('HUMAN_APPROVED')).toBeGreaterThan(-1);
    expect(t.indexOf('DISPATCHED')).toBeGreaterThan(t.indexOf('HUMAN_APPROVED'));
    const events = await stack.auditReader.events('CMP-GOLD-0094');
    const approved = events.find((e) => e.event_type === 'HUMAN_APPROVED')!;
    expect(approved.actor_id).toBe('REV-TEAMLEAD-01');
    expect(approved.payload).toMatchObject({ approval_basis: 'HUMAN_TEAM_LEAD' });
  });

  it('saving a letter edit creates version 2 with a diff event; a failing C1 blocks approval', async () => {
    const before = (await latestLetter(stack.deps.sql, 'CMP-900004'))!;
    const edited = before.body.replace(/If you are not happy[^\n]*\n\n/, '');
    expect(edited).not.toBe(before.body);
    const saved = await editLetter(stack.deps, 'CMP-900004', analyst, edited);
    expect(saved.version).toBe(before.version + 1);
    const events = await stack.auditReader.events('CMP-900004');
    const edit = events.filter((e) => e.event_type === 'LETTER_EDITED').pop()!;
    expect(edit.payload).toMatchObject({ reason: 'REVIEWER_EDIT', to_version: saved.version });
    expect(edit.payload).toHaveProperty('diff');
    expect((edit.payload as { failed_checks: string[] }).failed_checks).toContain('C1');

    const err = await rejection(approve(stack.deps, 'CMP-900004', manager));
    expect(err).toMatchObject({ status: 422, code: 'LETTER_COMPLIANCE_FAIL' });
    expect((await status(stack, 'CMP-900004')).status).not.toBe('DISPATCHED');
  });

  it('re-triage re-runs the pipeline from AGT-01 with the hint; the third request is refused', async () => {
    const started = await requestRetriage(stack.deps, 'CMP-900001', manager, 'Check the account history again.');
    expect(started.retriage_count).toBe(1);
    await runPipeline(stack.deps, 'CMP-900001', { retriage_hint: started.retriage_hint });
    expect(model.retriagePrompts.some((p) => p.includes('Check the account history again.'))).toBe(true);
    expect((await status(stack, 'CMP-900001')).status).toBe('HITL_PENDING');
    expect(await types(stack, 'CMP-900001')).toContain('RETRIAGE_REQUESTED');

    const second = await requestRetriage(stack.deps, 'CMP-900001', manager, 'And once more.');
    await runPipeline(stack.deps, 'CMP-900001', { retriage_hint: second.retriage_hint });
    const err = await rejection(requestRetriage(stack.deps, 'CMP-900001', manager, 'A third time.'));
    expect(err).toMatchObject({ status: 409, code: 'RETRIAGE_LIMIT_REACHED' });
    expect((await status(stack, 'CMP-900001')).retriage_count).toBe(2);
  });

  it('escalation reaches the terminal ESCALATED state with the reason in the audit trail', async () => {
    await escalate(stack.deps, 'CMP-900003', { id: 'REV-OMBUDSMAN-01', role: 'INTERNAL_OMBUDSMAN' }, 'Legal threat needs investigations.');
    expect((await status(stack, 'CMP-900003')).status).toBe('ESCALATED');
    const events = await stack.auditReader.events('CMP-900003');
    expect(events.find((e) => e.event_type === 'ESCALATED')?.payload).toMatchObject({ reason: 'Legal threat needs investigations.' });
    const err = await rejection(escalate(stack.deps, 'CMP-900003', manager, 'again'));
    expect(err).toMatchObject({ status: 409, code: 'INVALID_STATE' });
  });
});

describe('review flow (failed dispatch)', () => {
  let stack: Stack;
  beforeAll(async () => {
    stack = await startStack({ notifyFailureRate: 1 });
    await runPipeline(stack.deps, 'CMP-GOLD-0094');
  }, 120_000);
  afterAll(async () => stack.close());

  it('a dispatch failure after approval returns the case to HITL with DISPATCH_FAILED and no DISPATCHED event', async () => {
    await approve(stack.deps, 'CMP-GOLD-0094', lead);
    const row = await status(stack, 'CMP-GOLD-0094');
    expect(row.status).toBe('HITL_PENDING');
    expect(row.approval_basis).toBeNull();
    const t = await types(stack, 'CMP-GOLD-0094');
    expect(t).toContain('DISPATCH_FAILED');
    expect(t).not.toContain('DISPATCHED');
    const gate = await stack.db.query<{ gate_reasons: string[] }>('SELECT gate_reasons FROM complaints WHERE complaint_id = $1', ['CMP-GOLD-0094']);
    expect(gate.rows[0]!.gate_reasons).toContain('DISPATCH_FAILED');
  });
});
