// Live evaluation runner: runs complaints through the real agents on the in-process test stack
// (PGlite, mock bank APIs, MCP servers, fixed clock) against the live model gateway, capturing
// raw telemetry and checkpointing per-case results to disk.
// Usage: node --env-file=.env --import tsx scripts/live-eval.ts [--preset pilot|all] [--repeat N] [--concurrency N] [--out <dir>] [CMP-IDS...]
import { join } from 'node:path';
import { GatewayModelClient, ReplayModelClient, type ModelClient } from '@clearview/agents';
import { loadSuite } from '@clearview/db/suite';
import { CapturingModelClient } from '../backend/src/evaluation/capture-client.ts';
import {
  PILOT_COMPLAINT_IDS,
  runLiveEvaluation,
  type LiveEvalStackInstance,
} from '../backend/src/evaluation/live-runner.ts';
import { pgliteExecutor } from '../backend/tests/helpers/pglite.ts';
import { RECORDINGS_DIR, startStack } from '../backend/tests/helpers/stack.ts';

const parseArgs = () => {
  const args = process.argv.slice(2);
  let preset: 'pilot' | 'all' | undefined;
  let repeat = 1;
  let concurrency = 2;
  let outDir = join(process.cwd(), 'backend', 'tests', 'evaluation', 'live');
  let resume = true;
  const explicitIds: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--preset') {
      const val = args[++i];
      if (val === 'pilot' || val === 'all') preset = val;
      else throw new Error(`unknown preset: ${val}`);
    } else if (a === '--repeat') {
      repeat = parseInt(args[++i] ?? '1', 10);
    } else if (a === '--concurrency') {
      concurrency = parseInt(args[++i] ?? '2', 10);
    } else if (a === '--out') {
      outDir = args[++i] ?? outDir;
    } else if (a === '--no-resume') {
      resume = false;
    } else if (a === '--resume') {
      resume = true;
    } else if (a.startsWith('CMP-')) {
      explicitIds.push(a);
    } else if (a.startsWith('--')) {
      throw new Error(`unknown flag: ${a}`);
    } else {
      explicitIds.push(a);
    }
  }

  let complaintIds: readonly string[];
  if (explicitIds.length > 0) {
    complaintIds = explicitIds;
  } else if (preset === 'all') {
    complaintIds = loadSuite().map((c) => c.complaint_id);
  } else if (preset === 'pilot') {
    complaintIds = PILOT_COMPLAINT_IDS;
  } else {
    // Default to pilot preset if nothing specified
    complaintIds = PILOT_COMPLAINT_IDS;
  }

  return { complaintIds, repeat, concurrency, outDir, resume };
};

const need = (k: string): string => {
  const v = process.env[k];
  if (!v) throw new Error(`${k} is not set in environment`);
  return v;
};

const main = async (): Promise<void> => {
  const config = parseArgs();
  const mode = process.env.MODEL_MODE ?? 'gateway';

  process.stdout.write(
    `[live-eval] Starting live evaluation: ${config.complaintIds.length} complaints, repeat=${config.repeat}, concurrency=${config.concurrency}, mode=${mode}\n`,
  );
  process.stdout.write(`[live-eval] Checkpoints output directory: ${config.outDir}\n`);

  let baseModel: ModelClient;
  if (mode === 'replay') {
    baseModel = new ReplayModelClient(RECORDINGS_DIR);
  } else {
    const strong = need('MODEL_ID_STRONG');
    const url = need('MODEL_GATEWAY_URL');
    const token = need('MODEL_GATEWAY_TOKEN');
    const noTemperatureModels = (process.env.MODEL_NO_TEMPERATURE ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    baseModel = new GatewayModelClient({ url, token, modelId: strong, noTemperatureModels });
  }

  const capturing = new CapturingModelClient(baseModel);
  const fast = process.env.MODEL_ID_FAST ?? (mode === 'replay' ? 'replay-fast' : need('MODEL_ID_FAST'));
  const strong = process.env.MODEL_ID_STRONG ?? (mode === 'replay' ? 'replay-strong' : need('MODEL_ID_STRONG'));

  const createStackInstance = async (): Promise<LiveEvalStackInstance> => {
    const stack = await startStack({
      cases: loadSuite(),
      model: capturing,
      faultsEnabled: true,
      withPrecedents: true,
    });
    stack.deps.agents.models = { fast, strong };
    if (process.env.PROMPT_SET === 'v3') {
      if (mode === 'replay') throw new Error('PROMPT_SET=v3 needs MODEL_MODE=gateway');
      stack.deps.agents.prompt_set = 'v3';
    }
    return {
      deps: stack.deps,
      evalSql: pgliteExecutor(stack.db, 'eval_ro'),
      close: stack.close,
    };
  };

  const summary = await runLiveEvaluation({
    createStack: createStackInstance,
    complaintIds: config.complaintIds,
    capturingClient: capturing,
    outDir: config.outDir,
    repeat: config.repeat,
    concurrency: config.concurrency,
    resume: config.resume,
    onProgress: (info) => {
      const timing = info.skipped ? 'skipped (checkpoint)' : `${(info.wall_ms / 1000).toFixed(1)}s`;
      process.stdout.write(
        `[${info.completed}/${info.total}] ${info.complaint_id} (r${info.repeat_index}) status=${info.status} outcome=${info.outcome ?? 'N/A'} [${timing}]\n`,
      );
    },
  });

  process.stdout.write(
    `\n[live-eval] Run completed in ${(summary.durationMs / 1000).toFixed(1)}s. Total=${summary.totalCases}, Completed=${summary.completedCases}, Skipped=${summary.skippedCases}, Errors=${summary.errors.length}\n`,
  );

  if (summary.errors.length > 0) {
    process.stdout.write('[live-eval] Error summary:\n');
    for (const err of summary.errors) {
      process.stdout.write(`  - ${err.complaint_id} (r${err.repeat_index}): ${err.error}\n`);
    }
    process.exit(1);
  }
};

main().catch((err: unknown) => {
  process.stderr.write(`[live-eval] Fatal error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
