// T056: writes context-studio/precedents/*.md (200 synthetic records, the 3 gold ones verbatim from the knowledge base).
// Run: npx tsx context-studio/generate-precedents.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { allPrecedents, precedentMarkdown } from '../db/seed/precedents.ts';

const dir = join(fileURLToPath(new URL('.', import.meta.url)), 'precedents');
mkdirSync(dir, { recursive: true });
const records = allPrecedents();
for (const p of records) writeFileSync(join(dir, `${p.precedent_id}.md`), precedentMarkdown(p), 'utf8');
console.log(`wrote ${records.length} synthetic precedents to ${dir}`);
