import { defineProject } from 'vitest/config';

// Four Vitest projects (T008). Consumed by vitest.config.ts via `test.projects`.
export default [
  defineProject({
    // Next.js needs `jsx: preserve` in frontend/tsconfig.json; component tests compile JSX with the automatic runtime instead.
    oxc: { jsx: { runtime: 'automatic' } },
    test: {
      name: 'unit',
      include: [
        'backend/tests/unit/**/*.test.ts',
        'agents/tests/**/*.test.ts',
        'packages/shared/tests/**/*.test.ts',
        'db/tests/seed-quotas.test.ts',
        'db/tests/complaint-id-format.test.ts',
        'db/tests/seed-idempotent.test.ts',
        'frontend/tests/components/**/*.test.{ts,tsx}',
        'scripts/**/*.test.ts',
      ],
      environment: 'node',
    },
  }),
  defineProject({
    test: {
      name: 'contract',
      include: ['backend/tests/contract/**/*.test.ts'],
      environment: 'node',
      testTimeout: 30_000,
    },
  }),
  defineProject({
    test: {
      name: 'integration',
      include: [
        'backend/tests/integration/**/*.test.ts',
        'backend/tests/security/**/*.test.ts',
        'db/tests/roles.test.ts',
        'db/tests/lookup-indexes.test.ts',
        'db/tests/ground-truth-isolation.test.ts',
      ],
      environment: 'node',
      testTimeout: 30_000,
      hookTimeout: 60_000,
    },
  }),
  defineProject({
    test: {
      name: 'evaluation',
      include: ['backend/tests/evaluation/**/*.test.ts'],
      environment: 'node',
      testTimeout: 600_000,
      hookTimeout: 120_000,
    },
  }),
];
