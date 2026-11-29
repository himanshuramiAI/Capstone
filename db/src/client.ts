// Public db surface for the backend: migrations (via the shared migration file) and seeding helpers.
// Persistence at runtime uses parameterised pg behind the backend's SqlExecutor port (see research.md).
export { MIGRATION_SQL } from './migration.ts';
export { seedCases, seedCustomersAndComplaints, seedGroundTruth, seedPrecedents, type Exec, type SeedOptions } from './seed.ts';
export { allCases, GOLD_CASES, HARD_STOP_CASES } from '../seed/fixtures/index.ts';
