# Clearview Complaints Swarm Constitution

## Core Principles

### I. Deterministic Safety Rules (NON-NEGOTIABLE)
Every rule tagged DET in `process-studio/business-rules.md` MUST be implemented as plain, deterministic,
unit-tested code: SLA tier and clocks, FCA deadline alert, redress arithmetic, delegated-authority
routing, the STP gate, outcome routing and the letter compliance checklist. LLM agents MAY propose
classifications, vulnerability markers, a D&I band and letter text. They MUST NOT set `route`,
priority clocks, redress amounts or `required_authority`. Money MUST use exact decimal arithmetic
rounded half-up to pence; composite confidence MUST be rounded half-up to four places before
comparison with 0.9000. Binary floating point MUST NOT be used for money or confidence.
Rationale: a gate the model can influence cannot be tested or defended under DISP 1.4.1R.

### II. Hard Stops Cannot Be Relaxed
Any vulnerability marker (VULN-01..VULN-13), legal threat or FCA deadline alert MUST yield P1 and
block STP, regardless of confidence or redress amount. Priority MAY be upgraded and MUST NOT be
downgraded. Redress above GBP 150.00 MUST go to human review. Approval authority MUST be enforced
server-side on every approve or override; hiding UI controls is not a control. A reviewer MUST NOT
turn a blocked case into `SYSTEM_STP_AUTO`.
Rationale: these are the consumer-duty protections the build exists to demonstrate.

### III. Tamper-Evident, Complete Audit
`audit_logs` MUST be append-only and hash-chained (SHA-256 over the canonical event body plus
`prev_hash`, per-complaint `seq` starting at 1 with no gaps). No update or delete path may exist, and
the application database role MUST hold INSERT and SELECT only on that table. Each agent step,
gate evaluation, priority change, guardrail trigger, reviewer action, dispatch and deadline alert MUST
be audited before the next step starts; an audit failure MUST stop the step and route to HITL with
reason `AUDIT_FAILURE`. Events MUST carry the model identifier and `index_version` where used.
Rationale: every outcome must be explainable and reproducible.

### IV. Contract-First, Canonical Names
Field names, enums, event types and state transitions MUST be taken verbatim from
`process-studio/data-contracts.md`. Stable identifiers (`AGT-xx`, `ORC-01`, `MCP-Txx`, `INT-xx`,
`BR-xx`, `VULN-xx`) MUST NOT be renamed or renumbered. Agents MUST NOT hold database credentials or
free-form query power: data access goes through allow-listed MCP-T01 queries (Postgres and the T24
mock only); the CAMS, Salesforce FSC and Verint mocks are plain REST. Ground-truth data MUST live
apart from application tables with no read path for agents or the Workbench.
Rationale: one vocabulary across agents, rules, tools and UI keeps the gate testable.

### V. Test-First with Boundary and Gold Evidence (NON-NEGOTIABLE)
Tests MUST be written and observed failing before implementation. The suite MUST include the BR-04
boundary tests (composite 0.8999 vs 0.9000; redress GBP 150.00 vs 150.01; one marker among perfect
scores; deadline 47h59m vs 48h00m), exact reproduction of the three gold precedents
(`PREC-2025-0412` GBP 60.00, `PREC-2025-1189` GBP 400.00, `PREC-2026-0094` GBP 245.00), a test that
MCP-T01 cannot write, and the 300-case ground-truth evaluation. Release gates: deterministic rules
100% match; zero vulnerable cases ending in STP; zero HITL-required cases ending in STP; pipeline p95
under 120 s. Vitest is the test framework.
Rationale: the reliability gates in the implementation brief are the acceptance criteria.

### VI. Synthetic, Deterministic, Reproducible
All data MUST be synthetic; no real PII enters fixtures, seeds, logs or prompts. All components MUST
read time from one injectable clock anchored to a fixed seed timestamp. Mock bank APIs MUST be
deterministic per `customer_id`/`account_id`, with configurable latency, fault injection and the
90-day T24 window with `window_limited`. Runtime model calls MUST go through the live gateway
only; tests and the evaluation suite MUST run against a deterministic synthetic oracle so CI runs without
gateway access. The seed MUST be idempotent and reproducible from a fixed random
seed. Model identifiers MUST be configuration, never code.
Rationale: deadline and ground-truth assertions are only exact if the environment is deterministic.

## Technology & Security Constraints

- Stack: TypeScript on Node.js, Next.js 16 (approved version 16.4.6, latest stable) with IBM Carbon
  Design System, PostgreSQL 15 with Prisma, ICA Agentic Studio MCP servers, docker-compose bring-up
  with seed on first start, single monorepo `clearview-complaints-swarm`. Deviations require a
  constitution amendment.
- Packages MUST be the latest stable, actively maintained releases, with lock files committed and
  dependencies scanned for known vulnerabilities before use.
- Secrets MUST come from environment variables or a vault, with an example env file only. A
  `.gitignore` MUST exist and exclude `.env` files and agent credential folders. Secrets MUST NOT be
  logged, committed or passed in URLs.
- Services MUST bind to 127.0.0.1 or specific internal addresses, never 0.0.0.0. External calls MUST
  use HTTPS (TLS 1.2 or higher) with certificate validation and explicit timeouts.
- Container images MUST come from `registry.redhat.io` minimal images, run as a non-root USER, use a
  read-only root filesystem where possible and drop all capabilities except those required.
- All inputs MUST be validated server-side with allow-lists; database access MUST be parameterised.
  Error responses MUST be generic; details are logged server-side only. Logs MUST be structured JSON
  and MUST NOT contain secrets or customer free text beyond what the audit export needs.
- Customer-facing text MUST NOT contain marker ids, the words "vulnerable customer", confidence
  values, internal codes or system names. Letters MUST state FOS referral rights.
- Authentication in this build is a development role selector issuing role claims; it MUST NOT be
  presented or deployed as production identity. SAML or OpenID Connect is required before any
  production use.

## Development Workflow & Quality Gates

- Scope follows `process-studio/scope-decisions.md`. Items marked deferred (systemic-risk
  clustering, real dispatch, real bank connectivity, SSO, FOS tracking, investigations workflow)
  MUST NOT be built without an approved spec change.
- Provenance tags (`source-stated`, `user-decided`, `inferred`, `[synthesized]`, `deferred`,
  `open-question`) MUST be preserved when editing payload documents, and new assumptions MUST be
  tagged. The `.md` files in `process-studio/` are the source; generated renderings MUST NOT be
  hand-edited.
- Open decisions NC-1, NC-2 and NC-3 apply their documented defaults until stakeholders confirm.
  NC-3 (not-upheld outcomes route to HITL) MUST remain a single configuration switch.
- Every change MUST pass lint, typecheck and the test suite, and be reviewed against Principles I-VI
  before merge. Static security scanning and dependency scanning MUST run in CI.

## Governance

This constitution supersedes other practices in this repository. Amendments MUST be documented in a
pull request that states the rationale, the affected principles and a migration plan for existing
specs and code, and MUST be approved by the project owner. Versioning follows semantic rules: MAJOR for
removing or redefining a principle, MINOR for adding a principle or materially expanding guidance,
PATCH for clarifications. All specs, plans and reviews MUST verify compliance, and any complexity
that departs from these principles MUST be justified in the plan's complexity tracking. Runtime
guidance for agents lives in `AGENTS.md`.

**Version**: 1.2.0 | **Ratified**: 2026-11-28 | **Last Amended**: 2026-11-28
