# Research: Clearview Complaints Swarm — Vertical Slice

All Technical Context unknowns are resolved below. Package versions were checked against the npm registry on
2026-11-28. Items that cannot be resolved without stakeholders are listed under "Open items" with the default applied.

## 1. Runtime and language

- **Decision**: Node.js 26.x, TypeScript 6.0.3 strict, ES modules.
- **Rationale**: Native `Temporal` (verified present on the installed 26.13.1) removes the need for date libraries in
  business-day and Europe/London close-of-business arithmetic. All chosen packages accept Node 26 (Vitest 5 `^22.12 || ^24 || >=26`, Prisma 7 `>=24`, Next.js 15/16 `>=20.9`).
- **Alternatives considered**: Node 24 LTS (no `Temporal`, would need a polyfill or `date-fns-tz`, which is stale); TypeScript 7.0.2 (latest, but unsupported by `typescript-eslint` 8.74.0).
- **Verify at implementation**: Node 26 LTS status and the Red Hat image tag (see §12).

## 2. Money, confidence and time arithmetic

- **Decision**: Money as integer pence (`bigint`), confidence as integer ten-thousandths, weights as integers (25/25/30/20 percent). Rounding half-up implemented once in `domain/money.ts`. Interest: `direct_loss_pence * 8 * days / (100 * 365)` computed with BigInt and rounded half-up to pence. Prisma stores `NUMERIC(12,2)`, converted through strings, never through `number`.
- **Rationale**: Constitution I forbids binary floats; BigInt needs no dependency. `decimal.js` last released July 2025 (older than 6 months).
- **Alternatives considered**: decimal.js, big.js (maintenance check), Prisma `Decimal` for arithmetic (couples domain code to the ORM).
- **Test hooks**: BR-04 boundaries (0.8999/0.9000; 150.00/150.01), gold vectors 60.00/400.00/245.00.

## 3. Clock and calendar

- **Decision**: `Clock` interface (`now()`), production implementation reads system time, test and seed implementation returns a fixed anchor (`2026-03-02T09:00:00Z`). Business days Monday to Friday excluding a fixture bank-holiday list for England and Wales; close of business 17:30 `Europe/London` via `Temporal.ZonedDateTime`. SLA hours are calendar hours (BR-01).
- **Rationale**: FR-032 and SC-008 need exact deadline tests (47h59m vs 48h00m).
- **Alternatives considered**: date-fns 4.4.0 with `@date-fns/tz` (adds dependency without benefit); `Date` alone (error-prone around BST).

## 4. Backend framework and API

- **Decision**: Fastify 5.12.8 with zod 4.6.7 through fastify-type-provider-zod 7.0.0; @fastify/swagger 9.9.5 emits OpenAPI that is diffed against the hand-written contract in `contracts/backend-api.openapi.yaml`. Helmet and rate limiting enabled. Bound to `127.0.0.1`.
- **Rationale**: zod gives allow-list validation on every input (security §9) and one source for types. Fastify has first-class schema validation and structured pino logging.
- **Alternatives considered**: NestJS (heavier, not needed); Next.js route handlers as the backend (would couple orchestrator timeouts and sweep to the web server lifecycle); Express (no schema validation built in).

## 5. Database, ORM and audit integrity

- **Decision**: PostgreSQL 15, Prisma 7.10.1 with `@prisma/adapter-pg`. The raw SQL migration creates roles and grants, the `ground_truth` schema, and a `BEFORE UPDATE OR DELETE OR TRUNCATE` trigger on `audit_logs` that raises. `seq` allocation inside one transaction using `pg_advisory_xact_lock(hashtext(complaint_id))` and `UNIQUE (complaint_id, seq)`. Hash is SHA-256 (Node `crypto`) over a canonical JSON serialisation (sorted keys, no whitespace, RFC 8785 subset) plus `prev_hash`.
- **Rationale**: Gives gap-free sequence under concurrency (BR-11) and layered tamper-evidence. Prisma 8 is still a release candidate (`8.0.0-rc.36`), so the latest stable is 7.10.1.
- **Alternatives considered**: Prisma 8 rc (not stable, policy §1); a separate append-only store (out of scope; external anchoring is deferred); sequences instead of advisory lock (would create gaps on rollback).

## 6. MCP servers

- **Decision**: `@modelcontextprotocol/sdk` 1.32.2 with Streamable HTTP transport, one MCP server per tool on `127.0.0.1` ports from env. Static bearer token from env (constant-time compare). Calls without `caller_id` are rejected with `DENIED`. MCP-T01 uses the `mcp_ro` role and a hard-coded allow-list of named queries with zod parameter schemas; MCP-T04 uses the `audit_writer` role. Schemas in `contracts/mcp-tools.md`.
- **Rationale**: Matches user-decided real endpoints hosted for ICA Agentic Studio while keeping the code runnable locally.
- **Alternatives considered**: In-process function calls (would not be real MCP endpoints); stdio transport (cannot be hosted remotely).
- **Open**: how ICA Agentic Studio registers external MCP servers (see Open items).

## 7. Context broker (MCP-T02): hybrid graph plus vector query

- **Decision**: Build the index at start-up from `/context-studio/` (markdown, the JSON-LD ontology and generated synthetic precedents). Graph: in-memory adjacency from JSON-LD relations (rule, precedent, marker, outcome). Vector: deterministic local embeddings stored in memory, with `combined_score = 0.6 * vector + 0.4 * graph`. `index_version` is a SHA-256 of the source files. Three gold precedents are always retrievable by id.
- **Embedding approach**: a deterministic hashed term-frequency embedding (feature hashing, 512 dimensions, cosine similarity). No external embedding service or model dependency, so replay mode needs no network.
- **Rationale**: Keeps the broker reproducible and offline, which the evaluation requires; real Context Studio can replace it behind the same interface.
- **Alternatives considered**: pgvector (adds an extension to the Red Hat Postgres image); calling a hosted embedding model (non-deterministic, needs network).

## 8. Model access and replay

- **Decision**: `ModelClient` port: `complete({agent_id, prompt_version, input, schema}) -> parsed output`. Adapters: `GatewayModelClient` (HTTPS, TLS 1.2+, explicit timeout, token from env, model ids from config) and `ReplayModelClient` (reads `agents/recordings/<sha256(agent|prompt_version|canonical input)>.json`; a miss fails the test, never calls out). A `record` mode writes recordings when a gateway is available. Model outputs are validated with zod before use; invalid output counts as an agent failure.
- **Rationale**: Constitution VI and FR-038; keeps the 300-case suite deterministic.
- **Alternatives considered**: Direct vendor SDK calls (couples to an unconfirmed gateway protocol).
- **Resolved**: `claude-opus-4-8` and `claude-advantage-assist` are not in the gateway's model list. The gateway speaks OpenAI-style `chat/completions` and lists `gemini-3.7-flash` and `claude-sonnet-5-5`, now used as fast and strong ids (`user-decided`). A live chat-completion call has not yet been run.

## 9. Pipeline execution

- **Decision**: In-process orchestrator with a bounded concurrency queue; each complaint runs as an async job whose state is persisted after every transition, so a restart resumes from the last persisted state. Per-agent hard timeouts (20/30/30/30 s) via `AbortSignal.timeout`, one retry only if the remaining 120 s budget allows. Evidence queries run with `Promise.allSettled`. Deadline sweep: `setInterval` every 5 minutes over non-terminal cases, plus evaluation on every case read.
- **Rationale**: Avoids a message broker for a vertical slice; persisted state keeps recovery simple.
- **Alternatives considered**: BullMQ and Redis (extra service, extra image to approve); Postgres `LISTEN/NOTIFY` queue (more machinery than needed for 300 cases).

## 10. Frontend

- **Decision**: Next.js 16.4.6 App Router, React 19.3.1, `@carbon/react` 1.121.0 (`DataTable`, `Tile`, `Tabs`, `InlineNotification` with no close button for guardrails, `Modal`), sass. Browser calls Next.js route handlers (BFF), which call the backend with the role JWT held in an `HttpOnly; Secure; SameSite=Strict` cookie. TanStack Query polls the KPI summary every 10 s. Types are generated from the OpenAPI contract with `openapi-typescript` 7.13.0.
- **Rationale**: Keeps the signing secret and JWT out of browser JavaScript; the UI hides buttons for convenience, and the backend enforces authority.
- **Alternatives considered**: Calling the backend directly from the browser (exposes tokens); SWR (no advantage over TanStack Query here).
- **Note**: Next.js 16.4.6 is approved by constitution 1.1.0; the earlier Next.js 15 exception is withdrawn.

## 11. Development authentication

- **Decision**: `POST /v1/auth/dev-token {role}` is mounted only when `DEV_AUTH_ENABLED=true`, signs an HS256 JWT with `jose` 6.2.18 (claims `sub`, `role`, `iat`, `exp` 8 h, `iss`, `aud`), and the secret comes from env. Every state-changing route verifies signature, issuer, audience and expiry, then maps role to authority level. Reviewer ids are synthetic.
- **Rationale**: Matches the brief (role selector, no SSO) while still validating tokens properly (security §6). It is flagged non-production in logs and README.
- **Alternatives considered**: Unsigned role header (trivially forgeable, fails the server-side enforcement requirement).

## 12. Containers and deployment

- **Decision**: Podman is the container engine (user-decided); `podman compose` runs the standard `docker-compose.yml` with services: `postgres`, `backend`, `mocks`, `mcp`, `frontend`, `seed` (one-shot). All published ports bound to `127.0.0.1`. Images must come from `registry.redhat.io`: `rhel9/postgresql-15` for the database (the Red Hat Postgres image), and a UBI 9 minimal Node.js image for the application (e.g. `ubi9/nodejs-*-minimal`), each run as a non-root `USER`, `read_only: true`, `cap_drop: [ALL]`, `security_opt: no-new-privileges`. The exact Node tag must match Node 26 and be confirmed against the registry before the Dockerfile task, because `registry.redhat.io` needs authenticated access that was not available while planning.
- **Rationale**: Security policy §2; one-command bring-up (SC-010).
- **Alternatives considered**: `node:*` images from Docker Hub (non-compliant); running without containers (violates user-decided compose).

## 13. Seed and evaluation data

- **Decision**: Own 32-bit PRNG (`sfc32`) seeded from the string `CLEARVIEW-2026`; `@faker-js/faker` 10.6.0 seeded the same way for names and free text, used only for synthetic identity and complaint wording. Generator builds the mixes from `data-contracts.md` §4 as explicit quotas (category 84/66/54/45/30/21, channel 102/66/63/42/27, 42 vulnerable with every marker at least twice, 15 legal threats, boundary redress values, 12 injected faults), then shuffles deterministically. Idempotent: upsert by deterministic `complaint_id`. Ground truth written only to `ground_truth` schema.
- **Rationale**: Quota-based construction guarantees the required coverage instead of hoping random sampling hits it.
- **Alternatives considered**: Pure random sampling (cannot guarantee boundary coverage); hand-written JSON (300 records, too costly to maintain).

## 14. Testing strategy

- **Decision**: Vitest 5 projects: `unit` (domain, no I/O), `contract` (OpenAPI, MCP, mock APIs), `integration` (Postgres from compose), `evaluation` (300 cases, replay). Required named tests: BR-04 boundaries, gold precedents, MCP-T01 write attempt denied, audit tamper detection (alter, delete, reorder), authority refusal, 20-character justification, third re-triage refused, VULN-12 push suppression, idempotent dispatch. Frontend component tests with Testing Library and jsdom; three Playwright journeys (STP case, vulnerable case approval by Team Lead, refused approval by Analyst).
- **Rationale**: Constitution V.
- **Alternatives considered**: Jest (slower with ESM and TypeScript); Cypress (heavier than Playwright for three journeys).

## 15. Logging and observability

- **Decision**: pino 10.4.0 JSON logs with redaction paths (`authorization`, `token`, `raw_text` outside audit exports). Per-agent `latency_ms`, `confidence`, `model_id` stored as audit events and read by the Agent Execution Monitor. Error responses return `{ "error": "<generic code>" }`; details are logged server-side only.
- **Rationale**: Security policy §8 and §10.

## Open items (defaults applied, tracked, not blocking planning)

| Item | Default applied | Where it bites |
|---|---|---|
| Model ids exist in the ICA gateway and the wire protocol is OpenAI chat format (confirmed for the model list only; chat call not yet run live) | Config-driven ids; gateway adapter tested against a stub; replay used in CI | First live integration run |
| How ICA Agentic Studio registers external MCP servers | Servers run standalone on localhost with bearer token | Deployment into ICA |
| Next.js 15 versus 16 | Resolved: Next.js 16.4.6 approved (constitution 1.1.0) | None |
| `registry.redhat.io` Node.js minimal image tag for Node 26 | Choose at Dockerfile task; fall back to the newest UBI minimal Node tag the registry offers and pin Node to match | Container build |
| NC-1, NC-2, NC-3 | Documented defaults (see spec Assumptions) | Gate and authority tests |
| Real letter templates, banned phrases, Verint access method | Synthetic stand-ins labelled synthetic | Letter checklist C6 and C7 |
