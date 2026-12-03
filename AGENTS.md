# AGENTS.md

This file provides guidance to agents when working with code in this repository.

## State of the repo
- All five user stories are implemented; remaining work is tracked in `specs/001-complaints-swarm-slice/tasks.md`. Work tasks in order; tests are written and seen failing before implementation (Principle V of `.specify/memory/constitution.md` v1.1.0, which supersedes other practice).
- Design inputs: `context-studio/` (bank knowledge base + ontology) and `process-studio/` (implementation payload; entry point `README-implementation.md`). Skills `speckit-*` live in `.bob/skills/`.

## Commands (run from repo root)
- `npm ci`, `npm run lint`, `npm run typecheck`, `npm test` (unit + contract), `npm run test:integration` (integration + security; in-process PGlite, no container), `npm run eval` (300 cases, replay mode, writes `backend/tests/evaluation/report.md`), `npm run check:graph` (workspace cycles; run after touching any `package.json`).
- **Single test file**: `npx vitest run <file> --project unit` (projects: `unit`, `contract`, `integration`, `evaluation`; the project must match the directory the file is listed under in `vitest.workspace.ts`). By name: add `-t "<test name>"`.
- Coverage gate: `npx vitest run --coverage --project unit` (100% lines on `packages/shared/src/domain/**`, excluding `index.ts`).
- `npm run seed` / `seed:all` need `MIGRATION_DATABASE_URL` and role passwords. `npm run recordings` regenerates `agents/recordings/`. Changing seed fixtures or the generator changes every recording key and expected value: rerun `npm run recordings`, then `npm run eval`.
- Bring-up (container engine is **Podman**, not Docker; the file is still named `docker-compose.yml`). On Windows/macOS never run plain `podman compose up`: services bind loopback inside the container, so the browser gets `ERR_EMPTY_RESPONSE`. Always pass both files: `podman compose -f docker-compose.yml -f docker-compose.local-host.yml up --build -d` (local demo only, not CI). Reset to clean demo data with the same `-f` pair plus `down -v`. Open `http://127.0.0.1:3000` (not `localhost`). Full runbook incl. repair steps: `explanation/RUNBOOK-WINDOWS.md` (git-ignored folder).
- No-container fallback: `npx tsx backend/tests/helpers/e2e-server.ts` (in-process Postgres, 3 gold cases only), then `BACKEND_URL=http://127.0.0.1:4000 npx next start --hostname 127.0.0.1 --port 3000` in `frontend/`.
- Smoke test against a running stack: `powershell -NoProfile -File scripts/e2e-smoke.ps1` (expects `Failures: 0`; runs all 300 cases and mutates demo data, so reset afterwards).
- Dev auth: `POST /v1/auth/dev-token` with `{"role":"MANAGER"}` (roles ANALYST, TEAM_LEAD, MANAGER, INTERNAL_OMBUDSMAN); `DEV_AUTH_ENABLED=true` requires `APP_NODE_ENV=development`. Keep `MODEL_MODE=replay`, `CLOCK_MODE=fixed`.

## Stack and layout
- TypeScript 6.0.3 strict (deliberately not 7: typescript-eslint 8.74 caps at <6.1) on Node >=26 (native `Temporal`, Europe/London), Fastify + zod backend, Next.js 16.4.6 + IBM Carbon, PostgreSQL 15 + Prisma 7, Vitest 5. All dependency versions are exact-pinned; do not bump without checking maintenance and typescript-eslint support.
- Not used on purpose: `decimal.js`, `seedrandom`, `date-fns-tz`. Use own BigInt fixed-point money (integer pence), integer ten-thousandths for confidence, a seeded PRNG (seed `CLEARVIEW-2026`) and native Temporal.
- npm workspaces: `packages/shared` (`@clearview/shared`, pure DET domain in `src/domain/`, no I/O), `agents`, `db`, `backend`, `frontend`. Direction, no cycles: `shared` imports nothing; `agents` and `db` import `shared` only; `backend` imports `shared`, `agents`, `db` (`/fixtures`, `/client`, `/suite` subpaths); `frontend` imports `shared` only. Enforced by `no-restricted-imports` in `eslint.config.js`. Domain unit tests live in `backend/tests/unit/`, not in `shared`.
- Model ids (currently `gemini-3.7-flash` fast and `claude-sonnet-5-5` strong; see `docs/model-card.md`) are config, never hard-coded. `ModelClient` port with gateway and replay adapters (recordings in `agents/recordings/`, keyed by hash of agent + prompt_version + input).
- Services bind `127.0.0.1` only; containers from `registry.redhat.io` minimal images, non-root, read-only root fs. Secrets via env vars; `.env.example` only, `.env` git-ignored.

## Code style (enforced by tooling unless noted)
- Prettier (`.prettierrc`): semicolons, single quotes, trailing commas `all`, `printWidth` 110, 2 spaces.
- ESM (`"type": "module"`, `module: NodeNext`): relative imports **must include the `.ts` extension** (`from './money.ts'`); `verbatimModuleSyntax` means type-only imports must use `import type` / inline `type` specifiers. Cross-workspace imports use `@clearview/<pkg>` (no deep relative paths across packages).
- `strict` + `noUncheckedIndexedAccess` (indexed access yields `T | undefined`), `noImplicitOverride`, `noFallthroughCasesInSwitch`. Unused vars/args must be prefixed `_`.
- Enums are `as const` arrays plus derived union types in `packages/shared/src/domain/enums.ts` (e.g. `CHANNELS` / `Channel`); never use TS `enum`. Values are UPPER_SNAKE. Constants UPPER_SNAKE, functions/variables camelCase, types PascalCase, files kebab-case.
- Errors: backend throws `ApiError(statusCode, CODE, extra?)` (`backend/src/api/errors.ts`); the handler returns only `{ error: CODE }`. Details go to structured pino logs, never to clients, and never include secrets or customer free text.

## Non-obvious rules (must hold in any code written)
- Rules tagged **DET** in `process-studio/business-rules.md` (BR-01..BR-11) are deterministic code. LLMs never set `route`, SLA, redress, authority or the STP gate.
- Money: exact arithmetic, round half-up to pence; never binary floats. Composite confidence: half-up to 4 places, STP only if >= 0.9000.
- Redress approval authority is enforced server-side on every approve/override; UI hiding is not a control.
- `audit_logs` is append-only and hash-chained (SHA-256 over canonical body + `prev_hash`, per-complaint `seq` from 1, no gaps). No update/delete path; app DB role has INSERT/SELECT only. Audit write must precede the next step; audit failure => HITL `AUDIT_FAILURE`.
- Priority may be upgraded, never downgraded. Any VULN-01..13 marker, legal threat or deadline alert => P1 and STP blocked, regardless of confidence/amount.
- Customer-facing text must never contain marker ids, "vulnerable customer", confidence values or system names; letters must state FOS referral rights.
- Ground-truth data lives in a separate `ground_truth` schema (only `eval_ro` reads it); agents and Workbench have no read path.
- All data is synthetic. All components read time from one injectable clock (fixed anchor `2026-03-02T09:00:00Z`) so deadline tests are exact.
- MCP-T01 reaches Postgres + T24 mock only, allow-listed named queries, no raw SQL. CAMS, Salesforce FSC and Verint mocks are plain REST, not MCP. MCP-T04 is the only MCP writer.

## Naming/canonical fields
Use field names, enums and event types verbatim from `process-studio/data-contracts.md` (e.g. `composite_confidence`, `total_redress`, `route`, `priority`, `vulnerability_markers`, `required_authority`). IDs are stable and never renumbered: `AGT-01..04`, `ORC-01`, `MCP-T01..T04`, `INT-01..12`, `BR-01..12`, `VULN-01..13`, `NC-1..3`.

## Document conventions
- Provenance tags in payload files: `source-stated`, `user-decided`, `inferred`/`[inferred]`, `[synthesized]`, `deferred`, `open-question`. Preserve them and tag any new assumption. Check `process-studio/scope-decisions.md` §3 (deferred) before adding features.
- Payload `.html`, `.docx`, `.json`, `.csv`, `.mmd` files in `process-studio/` are generated from the `.md` files; edit the `.md` source and flag renderings as stale.
- `context-studio/04_historical_precedents.md.md` has a real double extension; do not "fix" it without updating references.
