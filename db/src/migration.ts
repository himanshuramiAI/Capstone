import { readFileSync } from 'node:fs';

export const MIGRATION_SQL = readFileSync(
  new URL('../prisma/migrations/0001_roles_audit_ground_truth/migration.sql', import.meta.url),
  'utf8',
);
