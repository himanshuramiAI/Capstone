import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const workspaceNames = ['@clearview/agents', '@clearview/backend', '@clearview/db', '@clearview/frontend'];

const forbid = (patterns, message) => ({
  'no-restricted-imports': [
    'error',
    {
      patterns: patterns.map((group) => ({ group: [group], message })),
    },
  ],
});

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.next/**',
      '**/coverage/**',
      'db/src/generated/**',
      'frontend/src/lib/api-types.ts',
      'context-studio/**',
      'process-studio/**',
      'specs/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  // (a) packages/shared: pure domain, nothing outside itself and the Node standard library
  {
    files: ['packages/shared/src/**/*.ts'],
    rules: forbid(
      [
        ...workspaceNames,
        '@prisma/*',
        'prisma',
        'fastify',
        'fastify-*',
        '@fastify/*',
        'pg',
        'zod',
        'undici',
        'node-fetch',
        'axios',
        '../../*',
        'node:http',
        'node:https',
        'node:net',
        'node:fs',
        'node:fs/*',
      ],
      'packages/shared is pure: no workspace, ORM, framework, network or file-system imports',
    ),
  },
  // (b) agents: no backend, db, Prisma, pg or Fastify
  {
    files: ['agents/src/**/*.ts'],
    rules: forbid(
      ['@clearview/backend', '@clearview/db', '@clearview/db/*', '@prisma/*', 'prisma', 'pg', 'fastify', '@fastify/*'],
      'agents must not import backend, db, Prisma, pg or Fastify',
    ),
  },
  // (c) db: no backend or agents
  {
    files: ['db/**/*.ts'],
    rules: forbid(['@clearview/backend', '@clearview/agents'], 'db must not import backend or agents'),
  },
  // frontend imports @clearview/shared only
  {
    files: ['frontend/src/**/*.{ts,tsx}'],
    rules: forbid(
      ['@clearview/agents', '@clearview/backend', '@clearview/db', '@clearview/db/*'],
      'frontend may import only @clearview/shared',
    ),
  },
);
