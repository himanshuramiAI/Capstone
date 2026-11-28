# AGENTS.md

This file provides guidance to agents when working with code in this repository.

## State of the repo
- No application code, package manifest, linter, formatter or test runner exists yet. There are **no build/lint/test commands**. Do not invent any.
- Contents are design inputs only: `context-studio/` (Clearview bank knowledge base + `clearview-complaints-ontology.jsonld`) and `process-studio/` (implementation payload). The target app is a greenfield monorepo `clearview-complaints-swarm` (`process-studio/repos.yaml`), planned folders: `/frontend`, `/backend`, `/agents`, `/db`, `/context-studio`, `/process-studio`, `/specs`, plus `docker-compose.yml`. Internal layout below those folders is the coding agent's choice.
- `process-studio/README-implementation.md` is the entry point; it lists unresolved items to settle early.

## Planned stack (from `process-studio/implementation-brief.md` §6)
TypeScript/Node backend, Next.js 16 (16.4.6, constitution 1.1.0) + IBM Carbon frontend, PostgreSQL 15 + Prisma, Vitest (plus a 300-case ground-truth suite), docker-compose one-command bring-up with seed on first start. Secrets via env vars with an example env file only. Model ids (`claude-opus-4-8`, `claude-advantage-assist`) must be configuration, never hard-coded.

## Non-obvious rules (must hold in any code written)
- Rules tagged **DET** in `process-studio/business-rules.md` (BR-01..BR-11) are deterministic code. LLMs never set `route`, SLA, redress, authority or the STP gate.
- Money: exact decimal arithmetic, round half-up to pence; never binary floats. Composite confidence: exact decimals, half-up to 4 places, STP only if >= 0.9000.
- Redress approval authority is enforced server-side on every approve/override; UI hiding is not a control.
- `audit_logs` is append-only and hash-chained (SHA-256 over body + `prev_hash`, per-complaint `seq` from 1, no gaps). No update/delete path; app DB role has INSERT/SELECT only. Audit write must precede the next step.
- Priority may be upgraded, never downgraded. Any VULN-01..13 marker, legal threat or deadline alert => P1 and STP blocked, regardless of confidence/amount.
- Customer-facing text must never contain marker ids, "vulnerable customer", confidence values or system names.
- Ground-truth data must live apart from application tables; agents have no read path to it.
- All data is synthetic. All components read time from one injectable clock (fixed seed anchor) so deadline tests are exact.
- MCP-T01 reaches Postgres + T24 mock only, allow-listed named queries, no raw SQL. CAMS, Salesforce FSC and Verint mocks are called as plain REST, not via MCP.

## Naming/canonical fields
Use field names, enums and event types verbatim from `process-studio/data-contracts.md` (e.g. `composite_confidence`, `total_redress`, `route`, `priority`, `vulnerability_markers`, `required_authority`; enums in UPPER_SNAKE). IDs are stable: `AGT-01..04`, `ORC-01`, `MCP-T01..T04`, `INT-01..12`, `BR-01..12`, `VULN-01..13`, `NC-1..3`.

## Document conventions
- Provenance tags in payload files: `source-stated`, `user-decided`, `inferred`/`[inferred]`, `[synthesized]`, `deferred`, `open-question`. Preserve them when editing and tag any new assumption.
- Payload `.html`, `.docx`, `.json`, `.csv`, `.mmd` files in `process-studio/` appear to be generated renderings of the `.md` files; edit the `.md` source and flag that renderings are stale rather than hand-editing them.
- `context-studio/04_historical_precedents.md.md` has a double `.md.md` extension (real filename); do not "fix" it without updating references.
