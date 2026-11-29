import { defineConfig } from 'prisma/config';

// Connection string comes from the environment only (never committed).
export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: { url: process.env.MIGRATION_DATABASE_URL ?? '' },
});
