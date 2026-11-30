# Implementation Plan: Clearview Complaints Swarm — Vertical Slice

**Branch**: `001-complaints-swarm-slice` | **Date**: 2026-11-28 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-complaints-swarm-slice/spec.md`

## Summary

Build a greenfield monorepo that runs a four-stage complaints pipeline (Triage, Evidence, Policy, Draft) under a
deterministic orchestrator. Every safety-relevant decision (priority and clocks, redress, authority, STP gate,
letter checklist) is plain TypeScript in the dependency-free `packages/shared` domain module that uses integer
arithmetic; `agents` and `backend` both depend on it one way, with no circular imports. LLM stages sit behind
a `ModelClient` port with a live gateway adapter and a recorded-response replay adapter. Bank systems are
deterministic mock REST services. Four MCP servers (secure-query-executor, context-broker-hybrid-query,
notification-service, audit-logger) expose the governed data, knowledge, dispatch and audit paths. State and the
hash-chained audit trail live in PostgreSQL 15 through Prisma. A Next.js plus Carbon Monitoring Workbench gives
reviewers the HITL queue, case detail and guardrails. A 300-case seeded ground-truth suite, runnable in replay mode,
proves the reliability gates. Research decisions are in [research.md](./research.md).

## Technical Context

**Language/Version**: TypeScript 6.0.3 (strict) on Node.js 26.x (dev machine has 26.13.1; native `Temporal` is used for Europe/London business-day math). See Complexity Tracking for why TypeScript 6 and not 7.

**Primary Dependencies** (latest stable as of 2026-11-28; versions pinned in lock file):
backend: Fastify 5.12.8, zod 4.6.7, fastify-type-provider-zod 7.0.0, @fastify/swagger 9.9.5, @fastify/helmet 13.2.0, @fastify/rate-limit 11.3.0, jose 6.2.18, pino 10.4.0, @modelcontextprotocol/sdk 1.32.2, Prisma 7.10.1 with @prisma/adapter-pg 7.10.1 and pg 8.23.1, @faker-js/faker 10.6.0.
frontend: Next.js 16.4.6 (approved latest stable, constitution 1.1.0), React 19.3.1, @carbon/react 1.121.0, @carbon/styles 1.120.0, sass 1.108.2, @tanstack/react-query 5.108.4.
agents (workspace package): zod 4.6.7, `@modelcontextprotocol/sdk` 1.32.2 (client only, for MCP-T01 to T03), native `fetch` for the plain REST mocks.
tooling: Vitest 5.1.2 with @vitest/coverage-v8, @testing-library/react 16.3.3, jsdom 31.0.1, @playwright/test 1.65.1, ESLint 10.16.0, typescript-eslint 8.74.0, Prettier 3.10.1, tsx 4.23.15.
Not used on purpose: decimal.js, seedrandom and date-fns-tz (no release in over 6 months; replaced by BigInt fixed-point, a 15-line seeded PRNG and native Temporal).

**Storage**: PostgreSQL 15 (`registry.redhat.io/rhel9/postgresql-15`). Prisma schema for the seven source tables plus `letters`, `notifications`, `precedents`, `review_actions` and a separate `ground_truth` schema. Roles: `app_rw` (no write on `audit_logs` except INSERT), `audit_writer` (INSERT, SELECT only), `mcp_ro` (read-only), `eval_ro` (only role with access to `ground_truth`).

**Testing**: Vitest 5 for unit, contract and integration; the 300-case ground-truth suite is a Vitest project run in replay mode; Playwright for three workbench journeys.

**Target Platform**: Linux containers via `podman compose` (reading the standard `docker-compose.yml`) on a developer machine; no production deployment. Podman is not installed on the current machine (see quickstart prerequisites).

**Project Type**: web application (Next.js frontend plus Node backend, agents, database and shared-domain packages) in one npm-workspaces monorepo. Dependency direction (no cycles): `packages/shared` imports nothing in the workspace; `agents` and `db` import `shared` only; `backend` imports `shared`, `agents`, the `db` fixtures subpath and the generated Prisma client subpath of `db`; `frontend` imports `shared` only (enums plus the pure `letter-checklist.ts` and `authority.ts` functions; never `agents`, `backend` or `db`).

**Performance Goals**: automated pipeline intake to gate outcome under 120 s p95 (budget: Triage 20 s, Evidence 30 s, Policy 30 s, Draft 30 s, orchestrator 10 s); workbench list page under 1 s for 300 rows with server-side pagination; KPI refresh every 10 s.

**Constraints**: constitution principles I-VI; services bind to 127.0.0.1 only; HTTPS (TLS 1.2+) for the model gateway; no raw SQL accepted by MCP-T01; MCP-T04 is the only MCP writer; replay mode must need no network; one injectable clock; all data synthetic.

**Scale/Scope**: 300 seeded complaints, 4 agents plus orchestrator, 4 MCP tools, 4 mock bank APIs, 5 KPI cards, 1 list screen, 1 six-tab case detail, about 20 REST endpoints, 3 gold precedents, at least 200 synthetic precedent records.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design.*

| Principle | Gate | Pre-research | Post-design |
|---|---|---|---|
| I. Deterministic Safety Rules | DET rules are code; models cannot set route, clocks, redress, authority; BigInt fixed-point arithmetic | PASS | PASS: `packages/shared/src/domain/` has no LLM or I/O imports (enforced by an ESLint `no-restricted-imports` rule). Money is integer pence, confidence is integer ten-thousandths, rounded half-up |
| II. Hard Stops | Marker, legal threat, deadline alert block STP; authority checked server-side; priority never lowered | PASS | PASS: gate G1-G8 is one pure function; `required_authority` re-checked in the review service on every approve and override |
| III. Audit | Append-only, hash-chained, INSERT and SELECT only, audit before next step | PASS | PASS: `audit_writer` role, update/delete trigger as defence in depth, per-complaint advisory lock, unique `(complaint_id, seq)` |
| IV. Contract-First | Names verbatim from data-contracts; agents hold no DB credentials; ground truth isolated | PASS | PASS: enums generated from one `domain/enums.ts` shared by Prisma, zod, OpenAPI and the frontend; `ground_truth` schema readable only by `eval_ro` |
| V. Test-First | Boundary, gold, write-denied and 300-case tests; Vitest | PASS | PASS: test tasks precede implementation tasks in `/speckit-tasks`; suite layout in Project Structure |
| VI. Synthetic and Deterministic | One clock, deterministic mocks, replay mode, seeded generator, model ids in config | PASS | PASS: `Clock` port with fixed anchor `2026-03-02T09:00:00Z`; `ModelClient` port with replay adapter; seed script uses PRNG seed `CLEARVIEW-2026` |
| Tech and Security | Latest stable packages, no 0.0.0.0, Red Hat minimal non-root images, `.gitignore`, structured logs | PASS WITH ONE JUSTIFIED EXCEPTION | Next.js 16.4.6 is now the approved version (constitution 1.1.0). The only deviation from "latest" is TypeScript 6.0.3, see Complexity Tracking |

**Result**: no unjustified violations. One justified deviation is recorded below.

## Project Structure

### Documentation (this feature)

```text
specs/001-complaints-swarm-slice/
├── plan.md              # This file (/speckit-plan command output)
├── research.md          # Phase 0 output (/speckit-plan command)
├── data-model.md        # Phase 1 output (/speckit-plan command)
├── quickstart.md        # Phase 1 output (/speckit-plan command)
├── contracts/           # Phase 1 output (/speckit-plan command)
│   ├── backend-api.openapi.yaml
│   ├── mock-bank-apis.openapi.yaml
│   └── mcp-tools.md
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 output (/speckit-tasks command - NOT created by /speckit-plan)
```

### Source Code (repository root)

```text
.gitignore                       # .env, .bob/skills, node_modules, coverage, recordings cache
.env.example
docker-compose.yml               # postgres, backend, mocks, mcp, frontend; all ports bound to 127.0.0.1
package.json                     # npm workspaces: backend, frontend, agents, db, packages/shared
package-lock.json
tsconfig.base.json

packages/
└── shared/                      # @clearview/shared: pure deterministic domain, no I/O, no workspace imports
    └── src/domain/              # enums, money, clock, calendar, canonical-json, chain-hash, state-machine, priority, clocks, redress, authority, confidence, letter-checklist, gate, markers, guardrails

db/
├── prisma/
│   ├── schema.prisma
│   └── migrations/              # includes raw SQL: roles, grants, audit trigger, ground_truth schema
├── seed/
│   ├── generator.ts             # 300 complaints, seeded PRNG, idempotent
│   ├── fixtures/                # single source of synthetic bank data (also consumed by backend/src/mocks); exported as a subpath with no Prisma or pg import
│   └── ground-truth.ts          # writes ground_truth schema only
└── tests/

agents/
├── src/
│   ├── triage/                  # AGT-01 prompt, schema, parser
│   ├── evidence/                # AGT-02
│   ├── policy/                  # AGT-03
│   ├── draft/                   # AGT-04
│   ├── model-client/            # ModelClient port, gateway adapter, replay adapter
│   └── prompts/                 # versioned prompt files
├── recordings/                  # recorded model responses keyed by hash(agent, prompt_version, input)
└── tests/

backend/
├── src/
│   ├── orchestrator/            # ORC-01: sequencing, timeouts, retry, persistence, dispatch
│   ├── api/                     # Fastify routes, auth, review actions, KPI summary
│   ├── mcp/                     # MCP-T01..T04 servers (Streamable HTTP on 127.0.0.1)
│   ├── mocks/                   # T24, CAMS, Salesforce FSC, Verint mock services
│   ├── persistence/             # Prisma repositories, audit writer client
│   ├── config/                  # env parsing (zod), clock, model ids
│   └── sweep/                   # 5-minute deadline sweep
└── tests/
    ├── unit/                    # domain (imported from @clearview/shared), boundary and gold-precedent tests
    ├── contract/                # OpenAPI, MCP, mock API contracts
    ├── integration/             # Postgres-backed: audit chain, role denial, pipeline
    └── evaluation/              # 300-case ground-truth suite (replay mode)

frontend/
├── src/
│   ├── app/                     # Next.js app router: /, /complaints/[id], route handlers (BFF)
│   ├── components/              # KPI cards, table, monitor, guardrail banners, review panel
│   ├── lib/                     # API client (generated types), role cookie
│   └── styles/                  # Carbon sass
└── tests/                       # component tests and Playwright journeys

context-studio/                  # existing: knowledge base input plus ontology (+ generated precedents)
process-studio/                  # existing: reference payload, no code
specs/                           # Spec Kit artifacts
```

**Structure Decision**: web-application layout using the top-level folders the requester fixed in
`process-studio/scope-decisions.md` §4 (`frontend`, `backend`, `agents`, `db`, `context-studio`, `process-studio`,
`specs`) plus `docker-compose.yml`, and one added internal workspace package, `packages/shared`. The deterministic
domain module lives in `packages/shared` so that `agents` and `backend` can both use it without importing each other.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| TypeScript 6.0.3 instead of latest stable 7.0.2 | `typescript-eslint` 8.74.0 declares support for `typescript >=4.8.4 <6.1.0`; TypeScript 7 would break the lint gate required by the constitution | Dropping ESLint removes a required quality gate. Revisit when typescript-eslint adds TypeScript 7 support |
| Five workspace projects (frontend, backend, agents, db, packages/shared) | Four are fixed by the requester's folder list. `packages/shared` holds the pure domain so `agents` and `backend` depend on it one way. Previously `agents` needed `backend/src/domain` while `backend` imported `agents`, which is a cycle | Keeping the domain in `backend/` creates that cycle; duplicating it in `agents` breaks the single-source rule for DET code |
| Own BigInt fixed-point money and PRNG, canonical JSON | Latest `decimal.js` (July 2025) and `seedrandom` (2022) fail the 6-month maintenance check | Adding unmaintained dependencies violates security policy §1; the code is under 100 lines and fully testable |
| `ModelClient` port with two adapters | Replay mode is mandated (FR-038, constitution VI) and the ICA gateway protocol is an open question | Calling the gateway directly from agents would make CI depend on network and credentials |
