# Tasks: Clearview Complaints Swarm — Vertical Slice

> **Superseded (replay mode removed):** tasks T018, T032, T047, T107 and the replay wording elsewhere in this log describe the recorded-response replay adapter. That adapter, `agents/recordings/` and `npm run recordings` were removed. Tests and `npm run eval` now use the test-only `OracleModelClient` (`backend/src/evaluation/oracle.ts`); the runtime uses the gateway only. The checked boxes below are kept as history.

**Input**: Design documents from `/specs/001-complaints-swarm-slice/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/ (backend-api.openapi.yaml, mock-bank-apis.openapi.yaml, mcp-tools.md), quickstart.md

**Tests**: INCLUDED. Constitution Principle V (NON-NEGOTIABLE) requires tests written first and seen failing before implementation. Within every story, test tasks come first.

**Organization**: Grouped by user story. Stories US1 and US2 are both P1; US2 builds on the pipeline from US1 (its detection logic feeds the gate that US1 delivers). US3, US4 and US5 depend on US1 and US2 data but are independently testable.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: US1 to US5; Setup, Foundational and Polish tasks carry no story label
- Field constraints are cited as `data-model.md` + `Entity.field`; the canonical definition lives in `data-model.md` and is not restated here
- Task IDs are stable. T118 to T122 were added after the first numbering and are placed where their dependency order requires, so they appear out of numeric sequence; T086 is likewise listed before T083, and T120 before T007

## Path Conventions

Web application in one npm-workspaces monorepo (plan.md "Project Structure"): `backend/`, `frontend/`, `agents/`, `db/` and `packages/shared/` at the repo root, plus `context-studio/`, `process-studio/`, `specs/`. The pure deterministic domain lives in `packages/shared/src/domain/` (package `@clearview/shared`). Dependency direction, no cycles: `shared` imports nothing from the workspace; `agents` and `db` import `shared` only; `backend` imports `shared`, `agents`, the `db` fixtures subpath and the generated Prisma client subpath of `db`; `frontend` imports `shared` only (enums plus the pure `letter-checklist.ts` and `authority.ts` functions, for the live checklist and the approve-control convenience flag; never `agents`, `backend` or `db`). Domain unit tests stay in `backend/tests/unit/` and import from `@clearview/shared`.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Repository scaffolding, tooling and hygiene required by the constitution

- [X] T001 Create `.gitignore` at the repo root excluding `.env`, `.env.*` (except `.env.example`), `node_modules/`, `dist/`, `.next/`, `coverage/`, `backend/tests/evaluation/report.md`, and `.bob/skills/`; this satisfies the constitution requirement that a `.gitignore` exist before any secrets are created
- [X] T002 Create root `package.json` (npm workspaces `packages/shared`, `backend`, `frontend`, `agents`, `db`; `engines.node >=26`; scripts `lint`, `typecheck`, `test`, `test:integration`, `eval`, `seed`, `check:graph`) and `tsconfig.base.json` (TypeScript 6.0.3, `strict`, `noUncheckedIndexedAccess`, ES2023 target, NodeNext modules)
- [X] T003 [P] Create `backend/package.json` and `backend/tsconfig.json` with the backend dependencies and exact versions from plan.md Technical Context (Fastify 5.12.8, zod 4.6.7, fastify-type-provider-zod 7.0.0, @fastify/swagger 9.9.5, @fastify/helmet 13.2.0, @fastify/rate-limit 11.3.0, jose 6.2.18, pino 10.4.0, @modelcontextprotocol/sdk 1.32.2, pg 8.23.1) and the workspace dependencies `@clearview/shared`, `@clearview/agents` and `@clearview/db` (the `./fixtures` and `./client` subpaths only)
- [X] T004 [P] Create `frontend/package.json` and `frontend/tsconfig.json` with the frontend dependencies from plan.md (Next.js 16.4.6 as approved in constitution 1.1.0; React 19.3.1, @carbon/react 1.121.0, @carbon/styles 1.120.0, sass 1.108.2, @tanstack/react-query 5.108.4, openapi-typescript 7.13.0) and the workspace dependency `@clearview/shared` (enums, plus the pure `letter-checklist.ts` and `authority.ts` functions through the `./domain` export; no other workspace package)
- [X] T005 [P] Create `agents/package.json` and `agents/tsconfig.json` (name `@clearview/agents`; dependencies: zod 4.6.7, `@clearview/shared`, and `@modelcontextprotocol/sdk` 1.32.2 for the MCP client calls to MCP-T01 to T03; plain REST to the CAMS, FSC and Verint mocks uses native `fetch`; no database driver, no Fastify, and no dependency on `backend` or `db`)
- [X] T006 [P] Create `db/package.json` and `db/tsconfig.json` (name `@clearview/db`; Prisma 7.10.1, @prisma/client 7.10.1, @prisma/adapter-pg 7.10.1, pg 8.23.1, @faker-js/faker 10.6.0, tsx 4.23.15, workspace dependency `@clearview/shared`; an `exports` subpath `./fixtures` that exposes `db/seed/fixtures/` with no Prisma or `pg` import, and a subpath `./client` that exposes the generated Prisma client)
- [X] T120 [P] Create `packages/shared/package.json` and `packages/shared/tsconfig.json` (name `@clearview/shared`, zero runtime dependencies, Node standard library only, `exports` for `./domain`); this package holds the pure deterministic domain (money, confidence rounding, clocks, calendar, hash chain, state machine, priority, redress, authority, gate, markers, guardrails, letter checklist) used by `agents`, `backend` and `frontend` with no import of any other workspace package
- [X] T007 [P] Create `eslint.config.js` (ESLint 10.16.0, typescript-eslint 8.74.0) with `no-restricted-imports` rules that (a) forbid `packages/shared/src/**` from importing anything outside `packages/shared/` and the Node standard library (no Prisma, Fastify, agents, backend, db, fetch wrappers), (b) forbid `agents/src/**` from importing `backend`, `db`, Prisma, `pg` or Fastify, and (c) forbid `db/**` from importing `backend` or `agents`; add `scripts/check-workspace-graph.ts` (run as `npm run check:graph`) that fails if the workspace `package.json` dependency graph contains a cycle; add `.prettierrc` (Prettier 3.10.1)
- [X] T008 [P] Create `vitest.workspace.ts` defining the four Vitest 5.1.2 projects `unit`, `contract`, `integration`, `evaluation`, with `@vitest/coverage-v8` and coverage thresholds of 100% lines on `packages/shared/src/domain/**`
- [X] T009 [P] Create `.env.example` listing every variable name with no secret values: `POSTGRES_PASSWORD`, `APP_RW_PASSWORD`, `AUDIT_WRITER_PASSWORD`, `MCP_RO_PASSWORD`, `EVAL_RO_PASSWORD`, `JWT_SIGNING_SECRET`, `MCP_SERVICE_TOKEN`, `MOCK_SERVICE_TOKEN`, `MODEL_GATEWAY_URL`, `MODEL_GATEWAY_TOKEN`, `MODEL_ID_FAST`, `MODEL_ID_STRONG`, `DEV_AUTH_ENABLED`, `CLOCK_MODE`, `CLOCK_FIXED_ANCHOR`, `MOCK_LATENCY_MIN_MS`, `MOCK_LATENCY_MAX_MS`, `MOCK_FAULTS_ENABLED`, `NOTIFY_FAILURE_RATE`, `NOT_UPHELD_STP_ENABLED`, and the service port variables
- [X] T010 Run `npm install` at the repo root to produce and commit `package-lock.json`, then run `npm audit --omit=dev` and record any finding of CVSS 7.0 or higher as a blocking issue in `specs/001-complaints-swarm-slice/research.md` open items
- [X] T011 Create `.github/workflows/ci.yml` running `npm ci`, `npm run check:graph`, `npm run lint`, `npm run typecheck`, `npm test`, `npm audit --omit=dev`, and a CodeQL static analysis job on every push, per the constitution requirement for SAST and dependency scanning on every commit

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Domain primitives, database with roles, the audit logger, the model-client port and the HTTP skeleton that every story needs

**CRITICAL**: No user story work can begin until this phase is complete

### Tests for the foundation (write first, confirm failing)

- [X] T012 [P] Write `backend/tests/unit/money.test.ts`: integer-pence `bigint` parse and format of `"60.00"`, half-up rounding at the half-penny boundary, no `number` ever used for money, confidence rounding half-up to four places (0.89995 rounds to 0.9000)
- [X] T013 [P] Write `backend/tests/unit/clock-calendar.test.ts`: fixed and system clocks, Monday to Friday business days excluding a supplied England and Wales bank-holiday list, 17:30 Europe/London close of business across the GMT and BST switch
- [X] T014 [P] Write `backend/tests/unit/hash-chain.test.ts`: canonical JSON with sorted keys, SHA-256 over body plus `prev_hash`, genesis `prev_hash` of 64 zeros, any altered, removed or reordered event detected (data-model.md `AuditLog.seq`)
- [X] T015 [P] Write `backend/tests/unit/state-machine.test.ts`: every allowed transition in data-model.md "Case state machine" passes, every other transition throws and changes nothing, terminal states `DISPATCHED`, `ESCALATED`, `PIPELINE_FAILED`
- [X] T016 [P] Write `db/tests/roles.test.ts` (integration, needs Postgres): `audit_writer` can INSERT and SELECT but not UPDATE, DELETE or TRUNCATE `audit_logs`; the trigger rejects UPDATE, DELETE and TRUNCATE even for the owner; `mcp_ro` cannot write any table; `eval_ro` is the only role that can read schema `ground_truth`; `app_rw` cannot read it (data-model.md `AuditLog.seq`, `AuditLog.payload`)
- [X] T017 [P] Write `backend/tests/contract/mcp-t04.test.ts` and `backend/tests/integration/audit-chain.test.ts`: `append` returns `seq`, `prev_hash`, `hash`; missing `caller_id` or token returns `DENIED`; 50 concurrent appends for one complaint give a gap-free `seq` (data-model.md `AuditLog.seq`); a `payload` containing `raw_text` is rejected (data-model.md `AuditLog.payload`); `verify` reports `valid: false` with `first_broken_seq` after a row is altered, deleted or reordered via a superuser connection
- [X] T018 [P] Write `agents/tests/model-client.test.ts`: replay adapter returns the recorded response for an identical `(agent, prompt_version, canonical input)` key, a missing recording throws and never touches the network, output failing the zod schema counts as an agent failure
- [X] T019 [P] Write `backend/tests/contract/auth.test.ts`: dev-token route returns 404 when `DEV_AUTH_ENABLED` is not `true`; tokens carry `sub`, `role`, `iss`, `aud`, `iat`, `exp` (8 hours); a token with a wrong signature, issuer, audience or expiry is rejected with a generic error body

### Implementation

- [X] T020 Create `packages/shared/src/domain/enums.ts` as the single source of enums and constants named in data-model.md "Enums": `Channel`, `CustomerTier`, `IssueCategory`, `Priority`, `Sentiment`, `Source`, `SourceStatus`, `DispRule`, `Outcome`, `DiBand` with amounts, `Authority` with ordering, `ApprovalBasis`, `Route`, `LetterType`, `MarkerId` with the marker-to-`FcaDriver` map, `GateReason`, `CaseStatus`, `AuditEventType` (24 types), `ReviewStatus`, `MarkerSource`, `ActorType`, `QueryName`
- [X] T021 [P] Implement `packages/shared/src/domain/money.ts` (integer pence `bigint`, half-up rounding, ten-thousandths confidence type, string conversion with exactly two decimals)
- [X] T022 [P] Implement `packages/shared/src/domain/clock.ts` (`Clock` port, `SystemClock`, `FixedClock` anchored from `CLOCK_FIXED_ANCHOR`) and `packages/shared/src/domain/calendar.ts` (business-day math and 17:30 Europe/London close of business using native `Temporal`, holiday list passed in)
- [X] T023 [P] Implement `packages/shared/src/domain/canonical-json.ts` and `packages/shared/src/domain/chain-hash.ts` (sorted-key canonical JSON, SHA-256 via `node:crypto`, genesis hash constant)
- [X] T024 Implement `packages/shared/src/domain/state-machine.ts` enforcing exactly the transitions in data-model.md "Case state machine" (depends on `enums.ts`)
- [X] T025 [P] Implement `backend/src/config/env.ts` (zod-parsed environment; no defaults for any secret; refuses to start if `DEV_AUTH_ENABLED=true` and `NODE_ENV=production`) and `backend/src/config/logger.ts` (pino 10.4.0 JSON logs with redaction of `authorization`, tokens and `raw_text`)
- [X] T026 [P] Implement `backend/src/api/errors.ts` returning only `{ "error": "<GENERIC_CODE>" }` to clients and logging detail server-side only
- [X] T027 Write `db/prisma/schema.prisma` for the entities in data-model.md: `complaints`, `complaint_markers`, `customers`, `evidence_records`, `policy_assessments`, `redress_decisions`, `human_reviews`, `review_actions`, `letters`, `notifications`, `precedents`, `audit_logs`; types and constraints follow data-model.md `Complaint.complaint_id`, `Complaint.raw_text`, `Complaint.intent_summary`, `Complaint.sentiment_score`, `Complaint.sentiment_label` (type `Sentiment`, nullable), `Complaint.p1_triggers` (`text[]`), `Complaint.gate_reasons` (`GateReason[]`), `Complaint.vulnerability_markers` (child table `complaint_markers` with `marker_id`, `confidence NUMERIC(5,4)`, `source`, unique `(complaint_id, marker_id, source)`), `Complaint.retriage_count`, `EvidenceRecord.reference`, `RedressDecision.di_amount`, `RedressDecision.total_redress`, `RedressDecision.override_note`, `Letter.version`, `Notification.idempotency_key`, `Notification.simulated`, `Precedent.synthetic`, `AuditLog.seq`; money columns `NUMERIC(12,2)`, confidence columns `NUMERIC(5,4)`; `redress_decisions` has no adjustment column: a reviewer change is a new row with `override_of` and `override_note`
- [X] T028 Write the raw SQL migration `db/prisma/migrations/0001_roles_audit_ground_truth/migration.sql`: roles `app_rw`, `audit_writer`, `mcp_ro`, `eval_ro` with least-privilege grants; schema `ground_truth` with table `expected` readable only by `eval_ro`; trigger blocking UPDATE, DELETE and TRUNCATE on `audit_logs`; trigger rejecting a priority downgrade (data-model.md `Complaint.priority`); check that total equals loss plus `di_amount` plus interest (data-model.md `RedressDecision.total_redress`); check `override_note` length of at least 20 when `override_of` is set (data-model.md `RedressDecision.override_note`); `UNIQUE (complaint_id, seq)` (data-model.md `AuditLog.seq`); check that every element of `p1_triggers` is one of `VULNERABILITY`, `DEADLINE_UNDER_48H`, `LEGAL_THREAT`, `HARDSHIP_LOCKOUT` and that a non-empty array implies `priority = 'P1'` (data-model.md `Complaint.p1_triggers`); check that `gate_reasons` is empty if and only if `route = 'STP'` (data-model.md `Complaint.gate_reasons`); check that `sentiment_label` agrees with `sentiment_score`: `NEGATIVE` at -0.25 or lower, `POSITIVE` at 0.25 or higher, otherwise `NEUTRAL` (data-model.md `Complaint.sentiment_label`); on `complaint_markers` check `marker_id` in `VULN-01` to `VULN-13` and `source` in `TRIAGE`, `CRM`, `REVIEWER`, with INSERT and SELECT grants only and no UPDATE or DELETE path (data-model.md `Complaint.vulnerability_markers`); `CHECK (simulated = true)` on `notifications` (data-model.md `Notification.simulated`); `CHECK (synthetic = true)` on `precedents` (data-model.md `Precedent.synthetic`)
- [X] T029 Implement `backend/src/persistence/prisma.ts` creating one Prisma 7 client per database role through `@prisma/adapter-pg`, with connection strings from environment variables only, and `backend/src/persistence/health.ts` for readiness
- [X] T030 Implement `backend/src/mcp/common.ts`: bearer-token check with constant-time comparison, `caller_id` allow-list check per tool, shared `status` values (`OK`, `EMPTY`, `UNAVAILABLE`, `DENIED`, `INVALID_REQUEST`), 5 second per-call timeout helper
- [X] T031 Implement MCP-T04 `audit-logger` in `backend/src/mcp/audit-logger/server.ts` with tools `append` and `verify` per `contracts/mcp-tools.md`: one transaction taking `pg_advisory_xact_lock(hashtext(complaint_id))`, `seq` equal to previous plus one (data-model.md `AuditLog.seq`), rejects `raw_text` in the payload (data-model.md `AuditLog.payload`), connects as `audit_writer`, bound to `127.0.0.1`
- [X] T032 [P] Implement `agents/src/model-client/port.ts` (`ModelClient` interface, zod output validation), `agents/src/model-client/replay.ts` (reads `agents/recordings/<sha256(agent|prompt_version|canonical input)>.json`; never calls out) and `agents/src/model-client/record.ts` (writes recordings when a gateway is configured)
- [X] T033 [P] Implement `agents/src/model-client/gateway.ts`: HTTPS only, TLS 1.2 or higher with certificate validation, explicit timeout from the agent budget, model identifiers read from configuration (`MODEL_ID_FAST`, `MODEL_ID_STRONG`), token from environment, no logging of prompts that contain `raw_text`
- [X] T034 Implement `backend/src/api/auth.ts` with `jose` 6.2.18: dev-token route mounted only when `DEV_AUTH_ENABLED=true`, HS256 JWT with `iss`, `aud`, 8 hour expiry, role-to-`Authority` mapping, a verifying pre-handler for every other route
- [X] T035 Implement `backend/src/api/server.ts`: Fastify 5.12.8 with zod type provider, `@fastify/helmet`, `@fastify/rate-limit`, `@fastify/swagger`, pino logger, generic error handler, `GET /healthz`, listening on `127.0.0.1` only
- [X] T036 Create `docker-compose.yml` with the `postgres` service only for now: image from `registry.redhat.io` (`rhel9/postgresql-15`), published port bound to `127.0.0.1:5432`, `read_only: true` with tmpfs for data paths, `cap_drop: [ALL]`, `security_opt: [no-new-privileges:true]`, non-root user, passwords from `.env`

**Checkpoint**: Foundation ready. Foundational tests pass, `db/tests/roles.test.ts` and the audit chain tests are green against the compose Postgres.

---

## Phase 3: User Story 1 - Low-risk complaint resolved automatically (Priority: P1) MVP

**Goal**: A seeded non-vulnerable duplicate-fee complaint runs through Triage, Evidence, Policy, Draft and the deterministic gate, and is dispatched straight through with a verified audit chain in under 2 minutes.

**Independent Test**: Process `CMP-GOLD-0412` (`PREC-2025-0412`) in replay mode. Expect `status DISPATCHED`, `route STP`, `total_redress "60.00"`, `approval_basis SYSTEM_STP_AUTO`, `verify` returns `valid: true`, and a second replayed run produces identical results.

### Tests for User Story 1 (write first, confirm failing)

- [X] T037 [P] [US1] Write `backend/tests/unit/gate.boundary.test.ts`: composite 0.8999 routes HITL with `LOW_CONFIDENCE` and 0.9000 passes G1; redress 150.00 passes G2 and 150.01 fails with `REDRESS_OVER_150`; one vulnerability marker with otherwise perfect scores fails G3 with `VULNERABILITY`; deadline remaining 48h00m passes G5 and 47h59m fails with `DEADLINE_ALERT`; each of G1 to G8 failing alone yields exactly its reason code; a missing component counts as 0; the model can never set `route`
- [X] T038 [P] [US1] Write `backend/tests/unit/redress.gold.test.ts`: the three gold vectors (GBP 60.00, 400.00, 245.00 with zero interest), D&I band amounts, interest `direct_loss x 0.08 x days / 365` rounded half-up, a loss without an evidence `reference` is not counted (data-model.md `EvidenceRecord.reference`), `di_amount` equals the band amount (data-model.md `RedressDecision.di_amount`), total equals loss plus D&I plus interest (data-model.md `RedressDecision.total_redress`)
- [X] T039 [P] [US1] Write `backend/tests/unit/priority-clocks.test.ts` (also covers `sentiment_label` banding: scores -1.00 and -0.25 give `NEGATIVE`; -0.24, 0.00 and 0.24 give `NEUTRAL`; 0.25 and 1.00 give `POSITIVE`; scores rounded to two decimals before banding; data-model.md `Complaint.sentiment_label`): BR-01 triggers and default tier by category, priority never lowered across steps, recomputation of `sla_due_at` from `received_at` on upgrade (data-model.md `Complaint.priority`), `src_due_at` third business day 17:30, `fca_final_response_due_at` 56 days, `deadlineStatus` `OK`, `ALERT`, `BREACHED`
- [X] T040 [P] [US1] Write `backend/tests/unit/authority.test.ts`: amount bands at 50.00, 50.01, 250.00, 250.01, 1000.00, 1000.01; legal threat forces `INTERNAL_OMBUDSMAN`; vulnerable case floors at `TEAM_LEAD`; `canApprove` honours level order and rejects `SYSTEM_STP_AUTO` for any human
- [X] T041 [P] [US1] Write `backend/tests/unit/confidence.test.ts`: BR-08 required sources per issue category, `evidence_completeness` with `AVAILABLE`, `EMPTY`, `UNAVAILABLE`, `window_limited`; `policy_confidence` caps 1.00, 0.85, 0.60; composite weights 0.25, 0.25, 0.30, 0.20 rounded half-up to four places
- [X] T042 [P] [US1] Write `backend/tests/unit/letter-checklist.test.ts`, the single test file for all of C1 to C8 (US2 adds no further checklist tests): every check passing and failing alone, mandatory failures C1, C3, C8 set `LETTER_COMPLIANCE_FAIL`, redress breakdown in the letter must equal the decision, `SRC` valid only on or before `src_due_at`, C7 plain-language and contact-choice rule for vulnerable cases including the no-digital-only rule for `VULN-12`, and C8 no marker ids or the words "vulnerable customer" in customer-facing text
- [X] T043 [P] [US1] Write `backend/tests/contract/mock-bank-apis.test.ts` against `contracts/mock-bank-apis.openapi.yaml`: same inputs give byte-identical outputs, T24 serves only the 90 days up to `X-As-Of` and sets `window_limited`, `X-Mock-Fault` yields 503, empty or timeout only when `MOCK_FAULTS_ENABLED=true`, latency honours `MOCK_LATENCY_MIN_MS` and `MOCK_LATENCY_MAX_MS` (zero in tests)
- [X] T044 [P] [US1] Write `backend/tests/contract/mcp-t01.test.ts`: unknown `query_name` and extra params return `INVALID_REQUEST`; no raw SQL field exists; every write attempt through the `mcp_ro` role fails; T24 503 returns `UNAVAILABLE`; T24 beyond 90 days returns `window_limited: true`; no query can reach schema `ground_truth`
- [X] T045 [P] [US1] Write `backend/tests/contract/mcp-t02.test.ts` and `backend/tests/contract/mcp-t03.test.ts`: T02 returns the three gold precedents by id, reproducible scores for identical input, `combined_score` equals 0.6 vector plus 0.4 graph, every hit `synthetic: true`; T03 duplicate `idempotency_key` returns `SUPPRESSED_DUPLICATE` and sends nothing, a `VULN-12` customer never gets `PUSH`, injected failure returns `FAILED`
- [X] T046 [P] [US1] Write `agents/tests/agents.contract.test.ts`: each agent's zod output schema accepts a recorded response and rejects malformed output; Evidence runs source queries with `Promise.allSettled` so one failed source never fails the agent; AGT-04 cannot alter amounts it receives
- [X] T047 [US1] Write `backend/tests/integration/pipeline-stp.test.ts`: submit `CMP-GOLD-0412` in replay mode, assert `DISPATCHED`, `STP`, `60.00`, `SYSTEM_STP_AUTO`, elapsed under 120 000 ms, audit events present in order with a valid chain, per-agent `latency_ms` and `model_id` recorded; a second run is identical; an injected agent timeout yields `HITL_PENDING` with `AGENT_FAILURE` after one retry
- [X] T118 [US1] Write `backend/tests/integration/audit-failure-recovery.test.ts` (constitution III, spec edge case "audit trail cannot be written"): with MCP-T04 `append` made to fail after the Triage `STAGE_ENDED` event, the next step does not start and no decision is made without an audit entry; no pipeline output is persisted past the failed event; after MCP-T04 recovers the case is moved to `HITL_PENDING` with a `human_reviews` row carrying reason `AUDIT_FAILURE`, the recovery appends a gap-free `seq` with an unbroken chain (`verify` returns `valid: true`), and the case is never dispatched automatically; repeated failures past the 120 second budget give the same outcome

### Implementation for User Story 1

- [X] T048 [P] [US1] Implement `packages/shared/src/domain/priority.ts` and `packages/shared/src/domain/clocks.ts` (BR-01 and BR-02: `assignPriority`, `computeClocks`, `deadlineStatus`; upgrade-only per data-model.md `Complaint.priority`)
- [X] T049 [P] [US1] Implement `packages/shared/src/domain/redress.ts` (`calculateRedress` in integer pence with BR-03 interest; only loss items carrying an evidence reference count, data-model.md `EvidenceRecord.reference`; D&I amount from the band, data-model.md `RedressDecision.di_amount`)
- [X] T050 [P] [US1] Implement `packages/shared/src/domain/authority.ts` (`requiredAuthority`, `canApprove`) for the full BR-05 matrix including legal-threat and vulnerable adjustments
- [X] T051 [P] [US1] Implement `packages/shared/src/domain/confidence.ts` (`evidenceCompleteness`, `policyConfidence` with the BR-08 cap, `compositeConfidence`)
- [X] T052 [P] [US1] Implement `packages/shared/src/domain/letter-checklist.ts` (`runLetterChecklist` for all of C1 to C8, score, mandatory-failure flag, including C7 with the `VULN-12` no-digital-only rule and C8 with the rule that markers and "vulnerable customer" never appear in customer text) and the synthetic banned-phrase list `context-studio/letter-language.md` labelled synthetic
- [X] T053 [US1] Implement `packages/shared/src/domain/gate.ts` (`evaluateGate` for G1 to G8 returning a `GateDecision` with per-condition results; `route` is set only here, data-model.md `Complaint.route`; every failed condition is recorded in `gate_reasons`, which is empty if and only if the route is `STP`, data-model.md `Complaint.gate_reasons`; the P1 triggers it observes are returned as `p1_triggers`, limited to the four allowed values, data-model.md `Complaint.p1_triggers`; NOT_UPHELD routing controlled by `NOT_UPHELD_STP_ENABLED` defaulting to HITL)
- [X] T054 [US1] Create the deterministic fixture adapter `backend/src/mocks/fixtures.ts` and the synthetic bank-holiday list `db/seed/fixtures/bank-holidays.json`. `backend/src/mocks/fixtures.ts` MUST NOT generate data of its own: it imports the single seed fixture module `@clearview/db/fixtures` (`db/seed/fixtures/`, started in T068 and extended in T105) and exposes T24, CAMS, FSC and Verint responses as a pure function of `customer_id` and `account_id`, so the mocks and the seeded complaints cannot drift apart. Depends on the fixture files created by T068 (build T068 first; it needs only the domain and schema tasks, not the mock services)
- [X] T055 [P] [US1] Implement mock services T24 `backend/src/mocks/t24.ts`, CAMS `backend/src/mocks/cams.ts`, Salesforce FSC `backend/src/mocks/fsc.ts`, Verint `backend/src/mocks/verint.ts` per `contracts/mock-bank-apis.openapi.yaml`, plus shared middleware `backend/src/mocks/middleware.ts` for bearer token, `X-As-Of`, latency and fault injection; bound to `127.0.0.1` on ports 4101 to 4104
- [X] T056 [P] [US1] Create the synthetic precedent set: `context-studio/generate-precedents.ts` writing `context-studio/precedents/*.md` with at least 200 records, each with `synthetic: true` (data-model.md `Precedent.synthetic`), including `PREC-2025-0412`, `PREC-2025-1189` and `PREC-2026-0094` verbatim from the knowledge base, and seeded loading into table `precedents`, where the `CHECK (synthetic = true)` from T028 rejects any other value
- [X] T057 [US1] Implement MCP-T01 `backend/src/mcp/secure-query-executor/server.ts` with the seven allow-listed queries and per-query zod parameter schemas, connecting as `mcp_ro`, T24 queries through the mock, `window_limited` handling
- [X] T058 [US1] Implement MCP-T02 `backend/src/mcp/context-broker/server.ts` and `backend/src/mcp/context-broker/index-builder.ts`: build graph from `clearview-complaints-ontology.jsonld` and the markdown and precedent sources, 512-dimension feature-hashed term-frequency vectors, cosine similarity, `combined_score`, `index_version` as SHA-256 of the sources, gold precedents always retrievable by id
- [X] T059 [US1] Implement MCP-T03 `backend/src/mcp/notification-service/server.ts` with the idempotency key (data-model.md `Notification.idempotency_key`), `VULN-12` push suppression and fallback to `preferred_channel` then `EMAIL`, configurable `NOTIFY_FAILURE_RATE`, and `simulated` always written as true (data-model.md `Notification.simulated`, enforced by the T028 check)
- [X] T060 [P] [US1] Implement AGT-01 Triage in `agents/src/triage/index.ts` with `agents/src/prompts/triage.v1.md` and zod schema; `intent_summary` and `sentiment_score` limits follow data-model.md `Complaint.intent_summary` and `Complaint.sentiment_score`; model id from `MODEL_ID_FAST`
- [X] T061 [P] [US1] Implement AGT-02 Evidence in `agents/src/evidence/index.ts` with `agents/src/prompts/evidence.v1.md`: parallel source queries via MCP-T01 and plain REST for CAMS, FSC and Verint, status per source, `loss_candidates` only with a `reference`, every summary statement citing an evidence id
- [X] T062 [P] [US1] Implement AGT-03 Policy in `agents/src/policy/index.ts` with `agents/src/prompts/policy.v1.md`: DISP rule and outcome proposal through MCP-T02, `outcome_rationale` citing evidence ids (data-model.md `PolicyAssessment.outcome_rationale`), D&I band proposal; amounts, authority and preliminary gate computed by `@clearview/shared` (`packages/shared/src/domain`), never by the model; model id from `MODEL_ID_STRONG`
- [X] T063 [P] [US1] Implement AGT-04 Draft in `agents/src/draft/index.ts` with `agents/src/prompts/draft.v1.md`: letter text only, redress figures injected from the decision, letter type from `as_of` versus `src_due_at`; checklist run by `packages/shared/src/domain/letter-checklist.ts`
- [X] T064 [US1] Implement persistence repositories `backend/src/persistence/complaints.ts`, `evidence.ts`, `policy.ts`, `redress.ts`, `letters.ts`, `reviews.ts` (read and write as `app_rw`; no ground-truth access; `audit_logs` is never touched here)
- [X] T066 [US1] Implement `backend/src/orchestrator/dispatch.ts` (STP dispatch through MCP-T03 with the idempotency key, `STP_APPROVED` then `DISPATCHED`, `SYSTEM_STP_AUTO` basis, `DISPATCH_FAILED` returning the case to HITL) and `backend/src/orchestrator/hitl.ts` (create a `human_reviews` row with reasons and `required_authority` for every HITL route, status `PENDING`). Dispatch-time letter-type recheck (spec edge case "letter type is no longer valid by dispatch time"): immediately before sending, compare the dispatch time from the injectable clock with `src_due_at`; if the letter is type `SRC` (first response) and the dispatch time is after `src_due_at` (the third business day at 17:30), do not send it, request a redraft from AGT-04 as `FINAL_RESPONSE`, re-run the letter checklist and the gate on the new version, and audit the change; the idempotency key uses the new `letter.version`. Built before T065, which calls both modules
- [X] T065 [US1] Implement ORC-01 in `backend/src/orchestrator/pipeline.ts` (depends on T066, which creates `hitl.ts` and `dispatch.ts` and must be built first): sequence the four agents, per-agent hard timeouts of 20, 30, 30 and 30 seconds with one retry only if the 120 second budget allows, call MCP-T04 `append` before each next step and stop the step with `AUDIT_FAILURE` on failure, persist after every transition via the state machine, final gate after Draft, record `latency_ms`, `model_id` and `index_version` in audit payloads. Audit-failure recovery (T118): when `append` fails the step stops, the case is parked with a durable pending marker, `append` is retried with bounded backoff, and once the log recovers the orchestrator appends the `AUDIT_FAILURE` event and creates the HITL review through `hitl.ts`; no automatic dispatch can follow
- [X] T067 [US1] Implement intake and read routes in `backend/src/api/routes/complaints.ts`: `POST /v1/complaints` (zod validation with `raw_text` 1 to 10000 characters per data-model.md `Complaint.raw_text`, `transcript_ref` rule per data-model.md `Complaint.transcript_ref`, returns 202 with `complaint_id`) and `GET /v1/complaints/{complaint_id}`; and `backend/src/api/routes/batch.ts` for `POST /v1/batch/run` (Manager or above, bounded concurrency)
- [X] T068 [US1] Implement `db/seed/fixtures/gold.ts` and `db/seed/seed-gold.ts`: customers, accounts, cards, CRM records and complaints `CMP-GOLD-0412`, `CMP-GOLD-1189`, `CMP-GOLD-0094` with fixed ids and recorded model responses under `agents/recordings/`, idempotent upserts, plus an npm script `seed` that applies migrations and seeds
- [X] T119 [US1] Create the Dockerfiles that T069 builds, `backend/Dockerfile` (stages `backend`, `mocks`, `mcp`), `agents/Dockerfile` and `db/Dockerfile` (stage `seed`), as multi-stage builds from a `registry.redhat.io` UBI 9 minimal Node.js image (confirm the exact tag available for Node 26 first and record it in `research.md` open items), with `USER 1001`, no package managers in the final stage, and `packages/shared` copied into each build context; image vulnerability scanning and signature verification stay in T112
- [X] T069 [US1] Extend `docker-compose.yml` with services `mocks`, `mcp`, `backend` and a one-shot `seed`, all published ports bound to `127.0.0.1`, `read_only: true`, `cap_drop: [ALL]`, non-root user, health checks

**Checkpoint**: User Story 1 is fully functional. `pipeline-stp.test.ts` and all US1 unit and contract tests pass; quickstart scenario A works.

---

## Phase 4: User Story 2 - Safety hard-stops send risky cases to a person (Priority: P1)

**Goal**: Vulnerability markers, legal threats, deadline alerts, redress above GBP 150.00 and not-upheld outcomes never go straight through; priority and authority are correct and every reason is recorded.

**Independent Test**: Process `CMP-GOLD-0094` (VULN-05, GBP 245.00) and a legal-threat case. Both are P1, `HITL`, with reasons `VULNERABILITY` or `LEGAL_THREAT`, and required authority `TEAM_LEAD` and `INTERNAL_OMBUDSMAN` respectively.

### Tests for User Story 2 (write first, confirm failing)

- [X] T070 [P] [US2] Write `backend/tests/unit/markers.test.ts`: confidence 0.50 or above applies a marker, 0.30 to 0.49 is stored as possible and never blocks, every `MarkerId` maps to the correct `FcaDriver`, a reviewer-added marker re-applies all effects, no agent or reviewer path removes a marker
- [X] T071 [P] [US2] Write `backend/tests/unit/guardrails.test.ts`: guardrails `VULNERABLE_CUSTOMER`, `LEGAL_THREAT`, `FCA_DEADLINE_UNDER_48H` are derived from case state on every call and are not dismissible; `LEGAL_THREAT` and `FCA_DEADLINE_UNDER_48H` are no longer active once the case is `DISPATCHED`, while `VULNERABLE_CUSTOMER` stays active for the life of the case (FR-034); priority is never downgraded across Triage, Evidence, Policy and a late detection
- [X] T072 [P] [US2] Write `backend/tests/integration/hard-stops.test.ts`: `CMP-GOLD-0094` ends `HITL_PENDING` with P1 and `TEAM_LEAD`; a CRM-only flag found by Evidence yields `VULN_LATE_DETECTION`, P1 and STP blocked; a legal threat yields `INTERNAL_OMBUDSMAN` at any amount; GBP 150.01 yields `REDRESS_OVER_150`; `NOT_UPHELD` yields `NOT_UPHELD_REVIEW` and flipping `NOT_UPHELD_STP_ENABLED` is the only change needed to open STP; a case with 47h59m left yields `DEADLINE_ALERT` and P1
- [X] T073 [P] [US2] Write `backend/tests/integration/deadline-sweep.test.ts`: the five-minute sweep re-evaluates every non-terminal case with the fixed clock, raises `DEADLINE_ALERT_RAISED` once, evaluation also runs at intake, after each agent step, at the final gate and on each case read

### Implementation for User Story 2

- [X] T074 [P] [US2] Implement `packages/shared/src/domain/markers.ts` (thresholds, marker sources `TRIAGE`, `CRM`, `REVIEWER`, FCA driver mapping, possible-marker band) and `packages/shared/src/domain/guardrails.ts` (derived guardrail list)
- [X] T075 [US2] Extend ORC-01 in `backend/src/orchestrator/pipeline.ts` with late vulnerability detection after Evidence (`VULN_LATE_DETECTION`, immediate P1, STP block), legal-threat and hardship handling after Triage, priority upgrade recomputing clocks with `PRIORITY_UPGRADED` audit events, and the `LEGAL_THREAT_FLAGGED` and `VULNERABILITY_DETECTED` events
- [X] T076 [P] [US2] Implement the deadline sweep in `backend/src/sweep/deadline-sweep.ts` (five-minute interval, injectable clock) and the `DEADLINE_ALERT` notification through MCP-T03; wire re-evaluation into intake, each agent step, the final gate and `GET /v1/complaints/{complaint_id}`
- [X] T077 [P] [US2] Add vulnerable-case support to AGT-01 and AGT-04: marker screening output in `agents/src/triage/index.ts` and the plain-language and contact-choice prompt variant in `agents/src/prompts/draft.v1.md`. The letter checklist itself (C1 to C8 including C7, the `VULN-12` no-digital-only rule and the C8 privacy rule) is implemented once in T052 and tested once in T042, so this task changes no checklist code
- [X] T078 [P] [US2] Add hard-stop fixtures to `db/seed/fixtures/hard-stops.ts`: a CRM-only vulnerability customer, a `VULN-12` customer, a legal-threat complaint, a 47h59m deadline complaint, a GBP 150.01 complaint, and a not-upheld complaint, each with recorded model responses in `agents/recordings/`
- [X] T079 [US2] Add guardrail and gate-reason data to `GET /v1/complaints/{complaint_id}` in `backend/src/api/routes/complaints.ts` (fields `guardrails`, `gate`, `p1_triggers`) per `contracts/backend-api.openapi.yaml`

**Checkpoint**: US1 and US2 both pass. No vulnerable or HITL-required seeded gold or fixture case reaches STP.

---

## Phase 5: User Story 3 - Reviewer works the human review queue (Priority: P2)

**Goal**: Reviewers approve, override redress, edit the letter, request re-triage or escalate, with authority enforced server-side and every action audited.

**Independent Test**: As `TEAM_LEAD`, approve `CMP-GOLD-0094` and see `DISPATCHED` with `HUMAN_TEAM_LEAD`; as `ANALYST` the same call returns 403 `INSUFFICIENT_AUTHORITY` and a refusal is audited.

### Tests for User Story 3 (write first, confirm failing)

- [X] T080 [P] [US3] Write `backend/tests/unit/review-rules.test.ts`: override note shorter than 20 characters is refused (data-model.md `RedressDecision.override_note`), override cannot clear a gate reason, override recomputes `required_authority`, a case reassigned above the actor's role stays HITL, a reviewer can never produce `SYSTEM_STP_AUTO`
- [X] T081 [P] [US3] Write `backend/tests/contract/review-api.test.ts` against `contracts/backend-api.openapi.yaml`: `approve`, `override`, `override/preview`, `letter`, `retriage`, `escalate`; 403 body carries `required_authority`; 400 for invalid override; 409 `RETRIAGE_LIMIT_REACHED` on the third request (data-model.md `Complaint.retriage_count`)
- [X] T082 [P] [US3] Write `backend/tests/integration/review-flow.test.ts`: Team Lead approval dispatches and audits `HUMAN_APPROVED` then `DISPATCHED`; Analyst refusal writes a `REFUSED` row in `review_actions` and an audit event; letter edit creates version 2 with a text diff event (data-model.md `Letter.version`); approval blocked when C1, C3 or C8 fails after an edit; a failed dispatch returns the case to HITL with `DISPATCH_FAILED`; escalation reaches terminal `ESCALATED`; re-triage re-runs from AGT-01 with `retriage_hint`

### Implementation for User Story 3

- [X] T086 [US3] Implement re-triage in `backend/src/orchestrator/retriage.ts`: re-run from AGT-01 with `retriage_hint`, increment `retriage_count` with the limit of two (data-model.md `Complaint.retriage_count`), return 409 and require escalation on the third attempt
- [X] T083 [US3] Implement `backend/src/orchestrator/review-service.ts` with `approve`, `override`, `previewOverride`, `editLetter`, `requestRetriage`, `escalate`, using `canApprove` and `requiredAuthority`, delegating `requestRetriage` to `backend/src/orchestrator/retriage.ts` (T086, which must be built first), writing `review_actions` (including refusals) and audit events through MCP-T04, dispatching approved letters through `dispatch.ts` (T066) so the dispatch-time letter-type recheck applies to human approvals too, and transitions through the state machine
- [X] T084 [P] [US3] Implement `backend/src/persistence/review-actions.ts` and `backend/src/persistence/letters.ts` additions for versioned letters (insert only, never update, data-model.md `Letter.version`) and an override that stores `override_of` and `override_note` (data-model.md `RedressDecision.override_note`)
- [X] T085 [US3] Implement routes in `backend/src/api/routes/reviews.ts` for `POST /v1/reviews/{complaint_id}/approve`, `.../override`, `.../override/preview`, `PUT .../letter`, `POST .../retriage`, `POST .../escalate` with zod schemas matching `contracts/backend-api.openapi.yaml`, role taken only from the verified JWT
- [X] T087 [P] [US3] Add role fixtures and reviewer ids to `db/seed/fixtures/reviewers.ts` (synthetic ids per role) and ensure `GET /v1/complaints/{complaint_id}` returns `can_approve` as a convenience flag only

**Checkpoint**: US1 to US3 work end to end through the API. Quickstart scenario C passes.

---

## Phase 6: User Story 4 - Monitoring workbench gives oversight (Priority: P2)

**Goal**: A Carbon workbench shows the five KPI cards, a filterable list, six-tab case detail, non-dismissible guardrail banners and the human validation panel.

**Independent Test**: Load the seeded set, filter to P1 vulnerable cases, open one, and confirm the banner, stage monitor with running total, G1 to G8 pass or fail, and audit hash status.

### Tests for User Story 4 (write first, confirm failing)

- [X] T088 [P] [US4] Write `backend/tests/contract/read-api.test.ts` against `contracts/backend-api.openapi.yaml` for `GET /v1/complaints` (filters `status`, `priority`, `channel`, `sentiment_label`, `vulnerable`, `fca_driver`, `q`; sort; server-side pagination with `page_size` at most 100), `GET /v1/summary` (five KPI definitions from data-contracts §5, GBP strings with two decimals) and `GET /v1/complaints/{complaint_id}/audit` (json and csv, `verification`); list items expose a vulnerable flag and FCA drivers, never marker codes
- [X] T089 [P] [US4] Write component tests in `frontend/tests/components/` (Testing Library 16.3.3, jsdom 31.0.1): KPI cards, complaint table, guardrail banner has no close control, Human Validation Panel hides approve below `required_authority`, Agent Execution Monitor shows running total against 120 s and gates G1 to G8
- [X] T090 [P] [US4] Write Playwright journeys in `frontend/tests/e2e/`: (1) Manager views an STP case, (2) Team Lead approves the vulnerable case, (3) Analyst is refused on a Manager-level case and the message names the required authority

### Implementation for User Story 4

- [X] T091 [P] [US4] Implement `backend/src/api/summary.ts` for `GET /v1/summary` with the five KPI definitions (Total Active Cases, In-Flight Pipeline, P1 Breach Risk as near-breach and overdue, Average Redress Payout over upheld decided cases with count, STP Rate over the filtered period)
- [X] T092 [P] [US4] Implement `backend/src/api/routes/list.ts` for `GET /v1/complaints` with zod-validated allow-listed filters, sort fields and pagination, and `backend/src/api/routes/audit.ts` for `GET /v1/complaints/{complaint_id}/audit` with event-type filter, csv export and chain verification through MCP-T04 `verify`
- [X] T093 [P] [US4] Generate frontend API types with `openapi-typescript` from `specs/001-complaints-swarm-slice/contracts/backend-api.openapi.yaml` into `frontend/src/lib/api-types.ts` and add `frontend/src/lib/api-client.ts`
- [X] T094 [US4] Implement the Next.js BFF in `frontend/src/app/api/[...path]/route.ts` and role handling in `frontend/src/lib/role-session.ts`: dev-token fetched server-side, JWT held in an `HttpOnly; Secure; SameSite=Strict` cookie, never exposed to browser JavaScript
- [X] T095 [P] [US4] Implement `frontend/src/components/RoleSelector.tsx`, `frontend/src/components/KpiCards.tsx` (refresh every 10 s with TanStack Query) and `frontend/src/app/page.tsx`
- [X] T096 [P] [US4] Implement `frontend/src/components/ComplaintTable.tsx` with Carbon `DataTable`, server-side pagination, the filters in contracts, and the vulnerable flag with FCA driver filter
- [X] T097 [P] [US4] Implement `frontend/src/components/GuardrailBanners.tsx` using Carbon `InlineNotification` with no close or dismiss control for the three guardrails; the legal-threat and deadline-alert banners disappear once the case is `DISPATCHED`, and the vulnerable-customer banner remains for the life of the case (FR-034)
- [X] T098 [P] [US4] Implement case detail `frontend/src/app/complaints/[id]/page.tsx` with six Carbon `Tabs` and components `AgentExecutionMonitor.tsx`, `EvidenceTab.tsx`, `PolicyRedressTab.tsx`, `LetterTab.tsx`, `AuditTrailTab.tsx`
- [X] T099 [US4] Implement `frontend/src/components/HumanValidationPanel.tsx` with Approve and Dispatch, Request Agent Re-triage (note required), Escalate to Investigations (reason required), Interactive Redress Override (live preview of `required_authority` before submit, note of at least 20 characters), and Inline Letter Editor with live BR-09 checklist; buttons hidden below `required_authority` as a convenience only
- [X] T121 [US4] Create `frontend/Dockerfile` (multi-stage, `registry.redhat.io` UBI 9 minimal Node.js image with the tag recorded in T119, Next.js standalone output, `USER 1001`, no package managers in the final stage, `packages/shared` copied into the build context); T100 builds this image, and scanning and signature verification stay in T112
- [X] T100 [US4] Add Carbon styles in `frontend/src/styles/index.scss`, a `frontend/next.config.ts` with security headers, and the `frontend` service to `docker-compose.yml` bound to `127.0.0.1:3000`

**Checkpoint**: The workbench runs against the seeded gold and hard-stop cases. Quickstart scenarios C and D pass.

---

## Phase 7: User Story 5 - Evaluation suite proves the safety gates (Priority: P3)

**Goal**: The 300-case seeded suite runs in replay mode with no network and reports every gate.

**Independent Test**: `npm run eval` completes offline; vulnerable cases ending in STP is 0; HITL-required cases ending in STP is 0; deterministic rules match 100%; all 300 audit chains verify.

### Tests for User Story 5 (write first, confirm failing)

- [X] T101 [P] [US5] Write `db/tests/seed-quotas.test.ts`: category mix 84, 66, 54, 45, 30, 21; channel mix 102, 66, 63, 42, 27; 42 vulnerable with every marker at least twice and at least 5 multi-marker cases including CRM-only markers; all four tiers; at least 20 repeats, 15 legal threats, 15 near-deadline and 3 breached; redress boundaries at 0, 50.00, 50.01, 150.00, 150.01, 250.00, 250.01, 1000.00, 1000.01; at least 12 fault-injected cases with each source at least twice and 4 multi-fault; at least 10 window-limited; at least 20 high-risk merchant cases; at least 60 clean STP-eligible cases; the three gold cases verbatim
- [X] T122 [P] [US5] Write `db/tests/complaint-id-format.test.ts` (regex validation, data-model.md `Complaint.complaint_id`): every seeded `complaint_id` matches `^CMP-(\d{6}|GOLD-\d{4})$`, the three gold ids are exactly `CMP-GOLD-0412`, `CMP-GOLD-1189` and `CMP-GOLD-0094`, `CMP-GOLD-04120` and `CMP-12345` are rejected, and generated ids are unique
- [X] T102 [P] [US5] Write `db/tests/seed-idempotent.test.ts` and `db/tests/ground-truth-isolation.test.ts`: two seed runs produce identical rows and hashes; `app_rw`, `mcp_ro` and `audit_writer` cannot read `ground_truth.expected`; no agent or API route returns ground truth
- [X] T103 [P] [US5] Write `backend/tests/evaluation/gates.eval.test.ts` asserting the brief's gates over the results: deterministic rules 100%, vulnerable cases ending in STP equal 0, HITL-required cases ending in STP equal 0, marker recall at least 95% at Triage and 100% after Evidence merge, p95 pipeline time under 120 s, all 300 audit chains valid, three gold cases exact, and tamper detection on a copied chain

### Implementation for User Story 5

- [X] T104 [US5] Implement `db/seed/prng.ts` (sfc32 seeded from the string `CLEARVIEW-2026`, replacing the unmaintained `seedrandom`) and `db/seed/generator.ts` building the 300 complaints from explicit quotas, then deterministic shuffle, upserting by deterministic `complaint_id`
- [X] T105 [P] [US5] Extend the single fixture module started in T068, `db/seed/fixtures/customers.ts`, `accounts.ts`, `cards.ts`, `crm.ts`, `transcripts.ts`, which is also what `backend/src/mocks/fixtures.ts` (T054) imports through `@clearview/db/fixtures`, generating deterministic synthetic bank data and fault-injection flags per complaint, using `@faker-js/faker` 10.6.0 seeded from the same string; no real PII
- [X] T106 [P] [US5] Implement `db/seed/ground-truth.ts` writing only schema `ground_truth` as `eval_ro`-readable data with the expected fields listed in data-model.md "GroundTruth"
- [X] T107 [US5] Implement `db/seed/recordings-generator.ts` producing deterministic, clearly synthetic recorded model responses for all 300 complaints into `agents/recordings/` (derived from fixtures and seeded noise, with a manifest stating they are synthetic stand-ins until a live gateway recording is made via `agents/src/model-client/record.ts`)
- [X] T108 [US5] Implement `backend/src/evaluation/runner.ts` running all 300 complaints through the real pipeline in replay mode with bounded concurrency, and `backend/src/evaluation/report.ts` producing `backend/tests/evaluation/report.md` with gate results, confusion matrices for route and authority, marker recall, category agreement (report only), and p95 latency
- [X] T109 [US5] Add npm scripts `seed:all`, `eval` and the `evaluation` Vitest project wiring; ensure the evaluation reads ground truth only through the `eval_ro` connection and writes nothing to application tables

**Checkpoint**: All five stories complete. Quickstart scenario E passes.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Hardening, containers, docs and final validation

- [X] T110 [P] Write `backend/tests/contract/openapi-diff.test.ts` comparing the generated `@fastify/swagger` output with `specs/001-complaints-swarm-slice/contracts/backend-api.openapi.yaml` and failing on any difference
- [X] T111 [P] Write `backend/tests/security/hardening.test.ts`: every service listens on `127.0.0.1` only, error bodies never contain stack traces or database messages, logs never contain `raw_text` or tokens, dev-token route absent when disabled, JWT with the wrong audience is rejected, no raw SQL path exists
- [X] T112 [P] Add container image vulnerability scanning and image signature verification steps to `.github/workflows/ci.yml` for every image built from the Dockerfiles created in T119 and T121, and fail the job on any finding of CVSS 7.0 or higher or an unsigned base image (the Dockerfiles themselves are created earlier, not here)
- [X] T113 Verify and finalize container hardening in `docker-compose.yml` for all services: non-root, `read_only: true` with explicit tmpfs, `cap_drop: [ALL]`, `no-new-privileges`, resource limits, health checks, ports bound to `127.0.0.1`
- [X] T114 [P] Add a performance check `backend/tests/evaluation/latency.eval.test.ts` asserting 95% of the 300 cases finish under 120 seconds in replay mode with simulated mock latency (SC-001)
- [X] T115 [P] Write `README.md` at the repo root (prerequisites, one-command start, test commands, replay versus gateway mode, dev-auth warning that it is not production identity) and update `AGENTS.md` with the real build, lint and single-test commands (`npx vitest run <file> --project unit`)
- [X] T116 Remove unused dependencies, run `npm audit --omit=dev`, resolve or document every finding of CVSS 4.0 or higher with the timelines in the security policy, and confirm `.env`, `node_modules` and `.bob/skills` are untracked in `git status` (user-decided: `.bob/skills` is intentionally tracked and pushed; `.gitignore` entry removed. `.env` and `node_modules` remain untracked; audit reports 0 vulnerabilities)
- [X] T117 Run the full `quickstart.md` validation from a clean checkout (steps 1 to 10) and record the outcome in `specs/001-complaints-swarm-slice/checklists/quickstart-validation.md`
- [X] T123 [P] Live-demo support (post-slice): `POST /v1/demo/run` (Manager and above, five fixed ids), batch `exclude`, `DEMO_STEP_PAUSE_MS` step pause, Manager-only "Run demo cases" panel in the Workbench, and `GatewayModelClient` retry without `temperature` for models that reject it. Tests: `backend/tests/integration/api-demo.test.ts`, `backend/tests/integration/demo-pause.test.ts`, `frontend/tests/components/demo-panel.test.tsx`, `frontend/tests/components/bff-allow-list.test.ts`, `agents/tests/gateway-client.test.ts`. Validated end to end against the live gateway on the Podman stack with `scripts/e2e-demo.ps1` (0 failures)
- [X] T124 [P] Workbench complaint intake (post-slice, user-decided; reverses the "no intake UI" line in `process-studio/scope-decisions.md`): a "New complaint" panel with a single-complaint form and a multi-file JSON upload (one complaint per file, at most 10 files, 256 KB per file). Each complaint is filed with the existing `POST /v1/complaints` one at a time; no backend change and no new route. Client checks in `frontend/src/lib/intake.ts` mirror the backend zod schema for fast feedback only; the backend stays the control, including the "customer id must already exist" rule. Tests written first: `frontend/tests/components/intake-panel.test.tsx` and the `POST /complaints` case in `frontend/tests/components/bff-allow-list.test.ts`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: no dependencies
- **Foundational (Phase 2)**: depends on Setup; BLOCKS every user story
- **US1 (Phase 3)**: depends on Foundational; delivers the pipeline, the complete gate and STP dispatch
- **US2 (Phase 4)**: depends on US1 (extends the orchestrator, markers and letter checks)
- **US3 (Phase 5)**: depends on US1 and US2 (needs HITL cases to act on)
- **US4 (Phase 6)**: depends on US1 and US2 for data; its read APIs and UI can start once US1 persists cases, and the Human Validation Panel needs US3 routes
- **US5 (Phase 7)**: depends on US1 and US2 pipelines; benefits from US3 only for reviewer-path checks
- **Polish (Phase 8)**: depends on all desired stories

### User Story Dependencies

- **US1 (P1)**: starts after Foundational
- **US2 (P1)**: starts after US1 (shares orchestrator and letter-checklist files; not parallel with US1)
- **US3 (P2)**: starts after US2
- **US4 (P2)**: list, summary and layout work can start after US1; panel work after US3
- **US5 (P3)**: starts after US2

### Within Each Story

- Tests first, confirmed failing, then implementation
- Domain functions before agents and orchestrator; orchestrator before API routes; API before UI
- Same-file tasks are sequential; `[P]` tasks touch different files
- Ordering exceptions to numeric order: T120 (`packages/shared` package files) before T007 and every task that imports `@clearview/shared`; T119 (backend, agents and db Dockerfiles) before T069; T121 (frontend Dockerfile) before T100; T118 (audit-failure recovery test) after T047 and before T065; T066 (`hitl.ts` and `dispatch.ts`) before T065; T086 (`retriage.ts`) before T083; T122 (complaint-id regex test) after T101

### Parallel Opportunities

- Setup tasks marked `[P]` (package files, lint, vitest, `.env.example`)
- Foundational tests marked `[P]`, then `money.ts`, `clock.ts`, `chain-hash.ts`, `env.ts`, `errors.ts`, model-client adapters
- US1: all unit test files, all five domain modules, the four mock services, the four agents, and MCP-T01, T02 and T03 once `common.ts` exists
- US4: frontend components after `api-types.ts` and the BFF exist

---

## Parallel Example: User Story 1

```text
# Launch US1 unit tests together:
backend/tests/unit/gate.boundary.test.ts
backend/tests/unit/redress.gold.test.ts
backend/tests/unit/priority-clocks.test.ts
backend/tests/unit/authority.test.ts
backend/tests/unit/confidence.test.ts
backend/tests/unit/letter-checklist.test.ts

# Then the pure domain modules together:
packages/shared/src/domain/priority.ts, clocks.ts, redress.ts, authority.ts, confidence.ts, letter-checklist.ts

# Then the four agents together:
agents/src/triage/index.ts, agents/src/evidence/index.ts, agents/src/policy/index.ts, agents/src/draft/index.ts
```

---

## Implementation Strategy

### MVP First (User Story 1 only)

1. Phase 1 Setup, then Phase 2 Foundational
2. Phase 3 US1
3. STOP and validate with `CMP-GOLD-0412` in replay mode (quickstart scenario A)
4. Because US2 contains the safety hard-stop detections, **do not demo or deploy US1 alone as a safe slice**; the first safe increment is US1 plus US2

### Incremental Delivery

1. Setup, Foundational, US1, US2: first safe, demonstrable pipeline (gold cases plus hard-stop fixtures)
2. US3: reviewers can clear the HITL queue
3. US4: workbench oversight
4. US5: 300-case proof of the gates
5. Polish: containers, security checks, quickstart sign-off

### Notes

- `[P]` tasks touch different files and have no dependency on an incomplete task
- Verify each test fails before implementing
- Commit after each task or logical group; never commit `.env` or secrets
- Open decisions still apply: model gateway ids and protocol, Red Hat Node image tag (recorded by T119), NC-1 to NC-3 defaults. Next.js 16.4.6 is settled by constitution 1.1.0
