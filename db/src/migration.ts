import { readFileSync } from 'node:fs';

/** Migration folders in apply order. Every file after 0001 must be idempotent. */
export const MIGRATION_FOLDERS = ['0001_roles_audit_ground_truth', '0002_lookup_indexes'] as const;

const read = (folder: string): string =>
  readFileSync(new URL(`../prisma/migrations/${folder}/migration.sql`, import.meta.url), 'utf8');

export const MIGRATION_SQL = MIGRATION_FOLDERS.map(read).join('\n');
