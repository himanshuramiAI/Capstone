// Scores the checkpoints written by scripts/live-eval.ts and writes a markdown report next to them.
// Usage: node --import tsx scripts/live-score.ts [--dir <live dir>] [--fast <id>] [--strong <id>] [--out <report.md>]
// Reads checkpoint files only. The seeded plan (expected loss refs and D&I band) is used for scoring, never sent to a model.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadSuite } from '../db/seed/suite.ts';
import type { CaseCheckpoint } from '../backend/src/evaluation/live-runner.ts';
import { PILOT_COMPLAINT_IDS } from '../backend/src/evaluation/live-runner.ts';
import { renderLiveReport, scoreCheckpoint, type CaseScore, type ExpectedPlan } from '../backend/src/evaluation/live-score.ts';

const arg = (name: string, fallback: string): string => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? fallback) : fallback;
};

const dir = arg('--dir', join(process.cwd(), 'backend', 'tests', 'evaluation', 'live'));
const outFile = arg('--out', join(dir, 'report.md'));
const fast = arg('--fast', process.env.MODEL_ID_FAST ?? 'unknown');
const strong = arg('--strong', process.env.MODEL_ID_STRONG ?? 'unknown');

const plans = new Map<string, ExpectedPlan>(
  loadSuite().map((c) => [c.complaint_id, { loss_refs: c.plan.evidence.loss_refs, di_band: c.plan.policy.di_band }]),
);

const runDirs = readdirSync(dir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && /^run-\d+$/.test(d.name))
  .map((d) => d.name)
  .sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)));

const repeats: CaseScore[][] = [];
const promptVersions = new Set<string>();
for (const r of runDirs) {
  const scores: CaseScore[] = [];
  for (const f of readdirSync(join(dir, r)).filter((n) => n.endsWith('.json')).sort()) {
    const cp = JSON.parse(readFileSync(join(dir, r, f), 'utf8')) as CaseCheckpoint;
    for (const c of cp.captured_calls) promptVersions.add(c.prompt_version);
    scores.push(scoreCheckpoint(cp, plans.get(cp.complaint_id)));
  }
  repeats.push(scores);
}

if (repeats.length === 0 || !existsSync(dir)) throw new Error(`no run-N folders under ${dir}`);

const md = renderLiveReport({
  meta: {
    date: new Date().toISOString().slice(0, 10),
    models: { fast, strong },
    prompt_versions: [...promptVersions].sort(),
    repeats: repeats.length,
    tuning_ids: PILOT_COMPLAINT_IDS,
  },
  repeats,
});
writeFileSync(outFile, md, 'utf8');
process.stdout.write(`[live-score] ${repeats.flat().length} case result(s) in ${repeats.length} repeat(s) -> ${outFile}\n`);
