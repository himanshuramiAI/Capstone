import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AgentOutputInvalidError, type CompleteRequest, type CompleteResult, type ModelClient } from '@clearview/agents';
import { CapturingModelClient } from '../../src/evaluation/capture-client.ts';
import { PILOT_COMPLAINT_IDS, runLiveEvaluation, type CaseCheckpoint } from '../../src/evaluation/live-runner.ts';
import { startStack, RECORDINGS_DIR } from '../helpers/stack.ts';
import { pgliteExecutor } from '../helpers/pglite.ts';

const TEST_OUT_DIR = fileURLToPath(new URL('./tmp-live-eval-test', import.meta.url));

class StubModelClient implements ModelClient {
  public calls: Array<CompleteRequest<unknown>> = [];
  public customHandler?: (req: CompleteRequest<unknown>) => Promise<CompleteResult<unknown>>;

  async complete<T>(req: CompleteRequest<T>): Promise<CompleteResult<T>> {
    this.calls.push(req);
    if (this.customHandler) {
      return (await this.customHandler(req)) as CompleteResult<T>;
    }
    // Default dummy responses matching agent output schemas
    if (req.agent_id === 'AGT-01') {
      const output = {
        issue_category: 'DUPLICATE_CHARGES_FEES',
        intent_summary: 'Customer reported duplicate overdraft fees',
        intent_confidence: '0.9800',
        sentiment_score: 0.5,
        markers: [],
        possible_markers: [],
        vulnerability_screen_confidence: '0.9800',
        legal_threat: false,
        hardship_lockout: false,
      };
      return { output: output as unknown as T, model_id: req.model_id ?? 'stub-fast' };
    }
    if (req.agent_id === 'AGT-02') {
      const input = req.input as { candidates?: Array<{ reference: string }> };
      const chosenRefs = input?.candidates?.map((c) => c.reference) ?? ['REF-INVENTED-999'];
      const output = {
        loss_refs: chosenRefs.concat(['REF-INVENTED-999']),
        deprived_of_funds: false,
        deprivation_days: 0,
        high_risk_merchant_seen: false,
        evidence_summary: 'Reviewed transaction records',
      };
      return { output: output as unknown as T, model_id: req.model_id ?? 'stub-fast' };
    }
    if (req.agent_id === 'AGT-03') {
      const output = {
        disp_rule: 'DISP_1_5',
        outcome: 'UPHELD',
        outcome_rationale: 'Refund duplicate fee and minor distress inconvenience',
        di_band: 'MINOR',
        rule_match_score: '0.9800',
      };
      return { output: output as unknown as T, model_id: req.model_id ?? 'stub-strong' };
    }
    if (req.agent_id === 'AGT-04') {
      const output = {
        subject: 'Your complaint resolution',
        opening: 'Thank you for contacting us about your complaint.',
        outcome_statement: 'We have upheld your complaint and processed your refund.',
        support_paragraph: null,
        closing: 'Yours sincerely',
      };
      return { output: output as unknown as T, model_id: req.model_id ?? 'stub-strong' };
    }
    throw new Error(`unknown agent ${req.agent_id}`);
  }
}

describe('CapturingModelClient decorator', () => {
  it('records calls, latency, outcome class, and masks PII in payload', async () => {
    const stub = new StubModelClient();
    const capturing = new CapturingModelClient(stub);

    const schema = z.object({ answer: z.string() });
    const req: CompleteRequest<{ answer: string }> = {
      agent_id: 'AGT-01',
      prompt_version: 'triage.v2',
      model_id: 'test-model',
      input: {
        complaint_id: 'CMP-TEST-001',
        text: 'Customer email is alice@example.com, phone 07123456789, account 12345678.',
      },
      schema,
    };

    stub.customHandler = async () => ({
      output: { answer: 'ok' },
      model_id: 'test-model',
    });

    const res = await capturing.complete(req);
    expect(res.output).toEqual({ answer: 'ok' });

    const calls = capturing.getCalls('CMP-TEST-001');
    expect(calls).toHaveLength(1);
    const call = calls[0]!;
    expect(call.agent_id).toBe('AGT-01');
    expect(call.prompt_version).toBe('triage.v2');
    expect(call.model_id).toBe('test-model');
    expect(call.outcome).toBe('ok');
    expect(call.latency_ms).toBeGreaterThanOrEqual(0);
    expect(call.raw_output).toEqual({ answer: 'ok' });

    // Verify PII was masked in masked_input
    const masked = call.masked_input as { complaint_id: string; text: string };
    expect(masked.text).toContain('[EMAIL]');
    expect(masked.text).toContain('[PHONE]');
    expect(masked.text).toContain('[ACCOUNT_NUMBER]');
    expect(masked.text).not.toContain('alice@example.com');
    expect(masked.text).not.toContain('07123456789');
    expect(masked.text).not.toContain('12345678');
  });

  it('classifies schema validation errors as invalid', async () => {
    const stub = new StubModelClient();
    const capturing = new CapturingModelClient(stub);
    stub.customHandler = async () => {
      throw new AgentOutputInvalidError('bad schema');
    };

    const req: CompleteRequest<{ answer: string }> = {
      agent_id: 'AGT-01',
      prompt_version: 'triage.v2',
      input: { complaint_id: 'CMP-TEST-002' },
      schema: z.object({ answer: z.string() }),
    };

    await expect(capturing.complete(req)).rejects.toThrow(AgentOutputInvalidError);
    const calls = capturing.getCalls('CMP-TEST-002');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.outcome).toBe('invalid');
  });

  it('classifies timeouts and HTTP errors properly and sanitises error messages', async () => {
    const stub = new StubModelClient();
    const capturing = new CapturingModelClient(stub);

    // Timeout
    stub.customHandler = async () => {
      const err = new Error('The operation was aborted due to timeout');
      err.name = 'TimeoutError';
      throw err;
    };
    await expect(
      capturing.complete({
        agent_id: 'AGT-01',
        prompt_version: 'triage.v2',
        input: { complaint_id: 'CMP-TEST-TIMEOUT' },
        schema: z.object({}),
      }),
    ).rejects.toThrow();
    expect(capturing.getCalls('CMP-TEST-TIMEOUT')[0]!.outcome).toBe('timeout');

    // HTTP Error
    stub.customHandler = async () => {
      throw new Error('gateway status 503: secret_token_xyz');
    };
    await expect(
      capturing.complete({
        agent_id: 'AGT-01',
        prompt_version: 'triage.v2',
        input: { complaint_id: 'CMP-TEST-HTTP' },
        schema: z.object({}),
      }),
    ).rejects.toThrow();
    const httpCall = capturing.getCalls('CMP-TEST-HTTP')[0]!;
    expect(httpCall.outcome).toBe('http_error');
    expect(httpCall.error_message).not.toContain('secret_token_xyz');
  });

  it('captures raw output before agent post-processing corrections', async () => {
    const stub = new StubModelClient();
    const capturing = new CapturingModelClient(stub);

    const stack = await startStack({
      model: capturing,
      faultsEnabled: false,
    });
    try {
      const { runPipeline } = await import('../../src/orchestrator/pipeline.ts');
      const _res = await runPipeline(stack.deps, 'CMP-GOLD-0412');

      const calls = capturing.getCalls('CMP-GOLD-0412');
      const agentIds = calls.map((c) => c.agent_id);
      expect(agentIds).toContain('AGT-01');
      expect(agentIds).toContain('AGT-02');
      expect(agentIds).toContain('AGT-03');
      expect(agentIds).toContain('AGT-04');

      const agt02Call = calls.find((c) => c.agent_id === 'AGT-02')!;
      expect(agt02Call).toBeDefined();
      // Raw output contains the invented loss ref exactly as returned by ModelClient
      const rawOut = agt02Call.raw_output as { loss_refs: string[]; evidence_summary: string };
      expect(rawOut.loss_refs).toContain('REF-INVENTED-999');
      // Raw summary does not have the ensureCitations suffix appended yet
      expect(rawOut.evidence_summary).toBe('Reviewed transaction records');
    } finally {
      await stack.close();
    }
  }, 30_000);
});

describe('Live evaluation runner and checkpointing', () => {
  beforeEach(() => {
    rmSync(TEST_OUT_DIR, { recursive: true, force: true });
    mkdirSync(TEST_OUT_DIR, { recursive: true });
  });

  afterEach(() => {
    rmSync(TEST_OUT_DIR, { recursive: true, force: true });
  });

  it('writes case checkpoint JSON with actual, truth, audit and captured calls', async () => {
    const stub = new StubModelClient();
    const capturing = new CapturingModelClient(stub);
    const stack = await startStack({ model: capturing });

    try {
      const summary = await runLiveEvaluation({
        deps: stack.deps,
        evalSql: pgliteExecutor(stack.db, 'eval_ro'),
        complaintIds: ['CMP-GOLD-0412'],
        capturingClient: capturing,
        outDir: TEST_OUT_DIR,
        repeat: 1,
        concurrency: 1,
      });

      expect(summary.totalCases).toBe(1);
      expect(summary.completedCases).toBe(1);
      expect(summary.skippedCases).toBe(0);

      const checkpointFile = join(TEST_OUT_DIR, 'run-1', 'CMP-GOLD-0412.json');
      expect(existsSync(checkpointFile)).toBe(true);

      const content = JSON.parse(readFileSync(checkpointFile, 'utf8')) as CaseCheckpoint;
      expect(content.complaint_id).toBe('CMP-GOLD-0412');
      expect(content.repeat_index).toBe(1);
      expect(content.actual).toBeDefined();
      expect(content.actual?.complaint_id).toBe('CMP-GOLD-0412');
      expect(content.truth).toBeDefined();
      expect(content.truth?.complaint_id).toBe('CMP-GOLD-0412');
      expect(content.audit_events.length).toBeGreaterThan(0);
      expect(content.captured_calls.length).toBeGreaterThanOrEqual(4);
    } finally {
      await stack.close();
    }
  }, 30_000);

  it('skips already-checkpointed cases on resume', async () => {
    const stub = new StubModelClient();
    const capturing = new CapturingModelClient(stub);
    const stack = await startStack({ model: capturing });

    try {
      // First run: process CMP-GOLD-0412
      await runLiveEvaluation({
        deps: stack.deps,
        evalSql: pgliteExecutor(stack.db, 'eval_ro'),
        complaintIds: ['CMP-GOLD-0412'],
        capturingClient: capturing,
        outDir: TEST_OUT_DIR,
        repeat: 1,
      });

      const initialCallCount = stub.calls.length;
      expect(initialCallCount).toBeGreaterThanOrEqual(4);

      // Second run with same outDir: should be skipped
      const summary = await runLiveEvaluation({
        deps: stack.deps,
        evalSql: pgliteExecutor(stack.db, 'eval_ro'),
        complaintIds: ['CMP-GOLD-0412'],
        capturingClient: capturing,
        outDir: TEST_OUT_DIR,
        repeat: 1,
      });

      expect(summary.skippedCases).toBe(1);
      expect(summary.completedCases).toBe(0);
      expect(stub.calls.length).toBe(initialCallCount); // No new calls made
    } finally {
      await stack.close();
    }
  }, 30_000);

  it('repeat N produces N separate result sets and checkpoints', async () => {
    const stub = new StubModelClient();
    const capturing = new CapturingModelClient(stub);

    const summary = await runLiveEvaluation({
      createStack: async () => {
        const stack = await startStack({ model: capturing, faultsEnabled: false });
        return {
          deps: stack.deps,
          evalSql: pgliteExecutor(stack.db, 'eval_ro'),
          close: stack.close,
        };
      },
      complaintIds: ['CMP-GOLD-0412'],
      capturingClient: capturing,
      outDir: TEST_OUT_DIR,
      repeat: 2,
      concurrency: 1,
    });

    expect(summary.totalCases).toBe(2);
    expect(summary.completedCases).toBe(2);

    expect(existsSync(join(TEST_OUT_DIR, 'run-1', 'CMP-GOLD-0412.json'))).toBe(true);
    expect(existsSync(join(TEST_OUT_DIR, 'run-2', 'CMP-GOLD-0412.json'))).toBe(true);
  }, 60_000);

  it('never writes anything under agents/recordings/', async () => {
    const stub = new StubModelClient();
    const capturing = new CapturingModelClient(stub);
    const stack = await startStack({ model: capturing });

    const beforeCount = existsSync(RECORDINGS_DIR) ? readdirSync(RECORDINGS_DIR).length : 0;

    try {
      await runLiveEvaluation({
        deps: stack.deps,
        evalSql: pgliteExecutor(stack.db, 'eval_ro'),
        complaintIds: ['CMP-GOLD-0412'],
        capturingClient: capturing,
        outDir: TEST_OUT_DIR,
        repeat: 1,
      });

      const afterCount = existsSync(RECORDINGS_DIR) ? readdirSync(RECORDINGS_DIR).length : 0;
      expect(afterCount).toBe(beforeCount);
    } finally {
      await stack.close();
    }
  }, 30_000);

  it('has valid pilot preset ids', () => {
    expect(PILOT_COMPLAINT_IDS).toContain('CMP-GOLD-0412');
    expect(PILOT_COMPLAINT_IDS).toContain('CMP-GOLD-1189');
    expect(PILOT_COMPLAINT_IDS).toContain('CMP-GOLD-0094');
    expect(PILOT_COMPLAINT_IDS).toContain('CMP-900001');
    expect(PILOT_COMPLAINT_IDS).toContain('CMP-900003');
    expect(PILOT_COMPLAINT_IDS).toContain('CMP-900004');
    expect(PILOT_COMPLAINT_IDS).toContain('CMP-900005');
  });
});
