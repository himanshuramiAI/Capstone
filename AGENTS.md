# AGENTS.md

This file provides guidance to agents when working with code in this repository.

## State of the repo
- The scaffold and all five user stories are implemented; the commands below are real and run from the repo root (see `README.md`). Remaining work is tracked in `specs/001-complaints-swarm-slice/tasks.md`.
- Design inputs: `context-studio/` (Clearview bank knowledge base + `clearview-complaints-ontology.jsonld`) and `process-studio/` (implementation payload; entry point `README-implementation.md`, which lists unresolved items to settle early).
- Spec Kit artifacts drive the build: `specs/001-complaints-swarm-slice/` (`spec.md`, `plan.md`, `tasks.md`, `quickstart.md`, `contracts/`), `.specify/memory/constitution.md` (v1.1.0, principles I-VI, supersedes other practice), `.specify/feature.json`. Skills `speckit-*` live in `.bob/skills/`. Work tasks from `tasks.md` in order; tests are written and seen failing before implementation (Principle V).

## Commands
- Root npm-workspaces scripts: `npm ci`, `npm run lint`, `npm run typecheck`, `npm test` (unit + contract), `npm run test:integration` (integration and security tests; in-process PGlite, no container needed), `npm run eval` (300-case suite, replay mode, writes `backend/tests/evaluation/report.md`), `npm run seed` / `npm run seed:all` (gold+hard-stop / all 300; need `MIGRATION_DATABASE_URL` and role passwords), `npm run recordings` (regenerate `agents/recordings/` from the seeded oracle), `npm run check:graph` (fails on workspace dependency cycles).
- Changing seed fixtures or the generator changes every recording key and expected value: rerun `npm run recordings`, then `npm run eval`.
- Single test: `npx vitest run <file> --project unit` (Vitest projects: `unit`, `contract`, `integration`, `evaluation`; `packages/shared/src/domain/**` needs 100% line coverage).
- Bring-up: `docker compose up --build` (or `podman compose`), reset with `docker compose down -v`. Dev-only auth: `POST /v1/auth/dev-token` with `{"role":"MANAGER"}`; keep `MODEL_MODE=replay`, `CLOCK_MODE=fixed`.

## Planned stack and layout
- TypeScript 6.0.3 strict (deliberately not 7: typescript-eslint 8.74 caps at <6.1) on Node 26 (native `Temporal` for Europe/London business-day math), Fastify + zod backend, Next.js 16.4.6 + IBM Carbon, PostgreSQL 15 + Prisma 7, Vitest 5, Playwright, ESLint 10 + Prettier 3. Exact pinned versions are in `plan.md`; do not bump without checking maintenance and typescript-eslint support.
- Not used on purpose: `decimal.js`, `seedrandom`, `date-fns-tz` (unmaintained). Use own BigInt fixed-point money (integer pence), integer ten-thousandths for confidence, a small seeded PRNG (seed `CLEARVIEW-2026`) and native Temporal.
- Monorepo `clearview-complaints-swarm`, npm workspaces: `packages/shared` (`@clearview/shared`, pure DET domain in `src/domain/`, zero deps, no I/O), `agents`, `db`, `backend`, `frontend`. Dependency direction, no cycles: `shared` imports nothing; `agents` and `db` import `shared` only; `backend` imports `shared`, `agents`, `db` `./fixtures` and `./client` subpaths; `frontend` imports `shared` only (enums, `letter-checklist.ts`, `authority.ts`). ESLint `no-restricted-imports` enforces this. Domain unit tests live in `backend/tests/unit/`, not in `shared`.
- Model ids (`claude-opus-4-8`, `claude-advantage-assist`) are configuration, never hard-coded. `ModelClient` port with gateway adapter and replay adapter (recordings in `agents/recordings/`, keyed by hash of agent + prompt_version + input).
- Services bind to `127.0.0.1` only; containers from `registry.redhat.io` minimal images, non-root, read-only root fs. Secrets via env vars, `.env.example` only, `.env` git-ignored.

## Non-obvious rules (must hold in any code written)
- Rules tagged **DET** in `process-studio/business-rules.md` (BR-01..BR-11) are deterministic code. LLMs never set `route`, SLA, redress, authority or the STP gate.
- Money: exact decimal arithmetic, round half-up to pence; never binary floats. Composite confidence: exact decimals, half-up to 4 places, STP only if >= 0.9000.
- Redress approval authority is enforced server-side on every approve/override; UI hiding is not a control.
- `audit_logs` is append-only and hash-chained (SHA-256 over canonical body + `prev_hash`, per-complaint `seq` from 1, no gaps). No update/delete path; app DB role has INSERT/SELECT only. Audit write must precede the next step; audit failure => HITL `AUDIT_FAILURE`.
- Priority may be upgraded, never downgraded. Any VULN-01..13 marker, legal threat or deadline alert => P1 and STP blocked, regardless of confidence/amount.
- Customer-facing text must never contain marker ids, "vulnerable customer", confidence values or system names; letters must state FOS referral rights.
- Ground-truth data lives in a separate `ground_truth` schema (only `eval_ro` can read); agents and Workbench have no read path.
- All data is synthetic. All components read time from one injectable clock (fixed anchor `2026-03-02T09:00:00Z`) so deadline tests are exact.
- MCP-T01 reaches Postgres + T24 mock only, allow-listed named queries, no raw SQL. CAMS, Salesforce FSC and Verint mocks are plain REST, not MCP. MCP-T04 is the only MCP writer.
- Error responses are generic; details only in structured JSON logs (no secrets or customer free text).

## Naming/canonical fields
Use field names, enums and event types verbatim from `process-studio/data-contracts.md` (e.g. `composite_confidence`, `total_redress`, `route`, `priority`, `vulnerability_markers`, `required_authority`; enums UPPER_SNAKE). IDs are stable and never renumbered: `AGT-01..04`, `ORC-01`, `MCP-T01..T04`, `INT-01..12`, `BR-01..12`, `VULN-01..13`, `NC-1..3`. Enums come from one `domain/enums.ts` shared by Prisma, zod, OpenAPI and frontend.

## Document conventions
- Provenance tags in payload files: `source-stated`, `user-decided`, `inferred`/`[inferred]`, `[synthesized]`, `deferred`, `open-question`. Preserve them when editing and tag any new assumption. Check `process-studio/scope-decisions.md` §3 (deferred) before adding features.
- Payload `.html`, `.docx`, `.json`, `.csv`, `.mmd` files in `process-studio/` are generated renderings of the `.md` files; edit the `.md` source and flag renderings as stale.
- `context-studio/04_historical_precedents.md.md` has a double `.md.md` extension (real filename); do not "fix" it without updating references.
