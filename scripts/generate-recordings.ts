// T107: generates agents/recordings/*.json by running the real pipeline once per seeded case (all 300) with the synthetic
// oracle as the model, wrapped in the recording client. Replay mode then reproduces every run offline and exactly.
// The recordings are clearly synthetic stand-ins until a live gateway recording is made via
// agents/src/model-client/record.ts (wrap the gateway client in RecordingModelClient instead of the oracle).
// It lives in scripts/ rather than db/seed/ because it needs the pipeline (backend) and agents, and `db` may import `shared` only.
// Usage: npx tsx scripts/generate-recordings.ts   (all data is synthetic)
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RecordingModelClient } from '@clearview/agents';
import { loadSuite } from '@clearview/db/suite';
import { OracleModelClient } from '../backend/src/evaluation/oracle.ts';
import { runPipeline } from '../backend/src/orchestrator/pipeline.ts';
import { RECORDINGS_DIR, startStack } from '../backend/tests/helpers/stack.ts';

const cases = loadSuite();
const stack = await startStack({
  cases,
  model: new RecordingModelClient(new OracleModelClient(), RECORDINGS_DIR),
  faultsEnabled: true,
});
let n = 0;
const outcomes: Record<string, number> = {};
try {
  for (const c of cases) {
    const r = await runPipeline(stack.deps, c.complaint_id);
    outcomes[`${r.outcome}/${r.status}`] = (outcomes[`${r.outcome}/${r.status}`] ?? 0) + 1;
    n += 1;
  }
} finally {
  await stack.close();
}
writeFileSync(
  join(RECORDINGS_DIR, 'MANIFEST.json'),
  `${JSON.stringify(
    {
      synthetic: true,
      note: 'Synthetic stand-ins produced by the seeded oracle (backend/src/evaluation/oracle.ts). Not live model output. Replace by recording a live gateway run via agents/src/model-client/record.ts.',
      cases: n,
      seed: 'CLEARVIEW-2026',
      outcomes,
    },
    null,
    2,
  )}\n`,
);
process.stdout.write(`recorded ${n} cases into ${RECORDINGS_DIR}\n${JSON.stringify(outcomes)}\n`);
