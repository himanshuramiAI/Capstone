import { runPipeline } from '../backend/src/orchestrator/pipeline.ts';
import { allCases } from '@clearview/db/fixtures';
import { startStack } from '../backend/tests/helpers/stack.ts';

const s = await startStack({ faultsEnabled: true, model: 'replay' });
try {
  for (const c of allCases()) {
    const r = await runPipeline(s.deps, c.complaint_id);
    const row = (await s.db.query<{ route: string; reasons: string[]; total: string; priority: string; auth: string }>(
      'SELECT route, gate_reasons::text[] AS reasons, total_redress::text AS total, priority, required_authority AS auth FROM complaints WHERE complaint_id = $1',
      [c.complaint_id],
    )).rows[0]!;
    process.stdout.write(`${c.complaint_id} ${r.status} ${row.route} ${row.priority} ${row.total} ${row.auth} exp=${c.truth.expected_route}/${c.truth.expected_total_redress}/${c.truth.expected_required_authority} [${row.reasons.join(',')}]\n`);
  }
} finally {
  await s.close();
}
