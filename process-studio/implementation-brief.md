# Implementation Brief — Clearview Complaints 4-Agent Swarm (Vertical Slice)

Content-state legend used in every payload file: `source-stated` (Clearview knowledge base or process analysis), `user-decided` (stated by the requester in this session), `inferred` (chosen by this generator, marked `[inferred]`), `deferred`, `open-question`.

## 1. Build objective

Build a working vertical slice of Clearview Retail Bank plc's To-Be complaints handling application. A four-agent pipeline (Triage → Evidence → Policy → Draft) takes a complaint from intake to either a straight-through (STP) dispatch or an entry in the Monitoring Workbench human-in-the-loop (HITL) queue. The slice runs end to end across UI, backend, MCP tool layer and database. It enforces the SLA tiers, the STP gate, delegated redress authority and the vulnerable-customer hard-stop.

Source basis: Clearview knowledge base (company profile, IT landscape, FCA benchmarks, historical precedents), the Procedure Eater As-Is analysis, and the user's capstone parameters. **No EAEF Layer 2 blueprint exists for this build** (`user-decided`, Route A). Every blueprint-level contract that a blueprint would normally supply (agent I/O, MCP I/O, HITL specification) is `[synthesized]` in this payload and listed as an assumption to confirm.

## 2. Users and primary workflows

| User | Workflow the build must support |
|---|---|
| Complaints Analyst (approves ≤ £50) | Works HITL queue items routed to the Analyst authority level; reviews evidence, letter, redress |
| Complaints Team Lead (≤ £250) | Approves mid-value redress; works vulnerable-customer P1 queue (see NC-2 in scope decisions) |
| Complaints Manager (≤ £1,000) | Approves high-value redress; watches KPI cards and P1 breach risk |
| Internal Ombudsman / Executive Escalation (> £1,000) | Receives cases above £1,000 and legal-threat cases |
| Operator / evaluator | Runs the seeded 300-complaint set, inspects per-agent latency and confidence, verifies the audit trail |

Primary workflows: (1) complaint intake triggers the automated pipeline; (2) pipeline ends in STP dispatch or HITL queue entry; (3) a reviewer approves, overrides redress, edits the letter, requests re-triage or escalates; (4) every step is written to a tamper-evident audit trail.

## 3. Acceptance intent (functional, observable)

1. A complaint submitted through the intake API runs Triage → Evidence → Policy → Draft and ends in `DISPATCHED` (STP) or `HITL_PENDING` in **under 2 minutes** of automated processing, excluding human dwell time (`user-decided`; budget table in agent register).
2. The STP gate admits a case only when composite confidence ≥ 0.90, total redress ≤ £150.00, no vulnerability marker, no legal-threat flag and no FCA deadline alert. Any other case lands in HITL with a machine-readable reason.
3. Any detected marker from VULN-01 to VULN-13 yields P1 (4h) and blocks STP, whatever the confidence or amount.
4. Redress above £150.00 never auto-dispatches. Approval authority is derived from the amount: Analyst ≤ £50, Team Lead ≤ £250, Manager ≤ £1,000, Internal Ombudsman above £1,000.
5. The Monitoring Workbench shows the five KPI cards, filterable complaint table, Agent Execution Monitor, Audit Trail viewer, Human Validation Panel and auto-triggered safety guardrails defined in the data contracts.
6. The three gold-standard precedents reproduce exactly (see test vectors in business rules).
7. The 300-case synthetic ground-truth suite runs and reports results (gates in section 5).

## 4. Hard constraints (carried into rules and contracts)

- Vulnerability marker present → no STP, P1 (4h), specialist human review. Never relaxed by confidence or amount (`source-stated`).
- Redress ≥ £150.01 → mandatory HITL (`source-stated`).
- Redress approval must be by the role whose limit covers the amount; the only system authority is `SYSTEM_STP_AUTO`, for gate-passing cases (`user-decided`).
- The STP gate, SLA assignment, redress arithmetic, authority routing and FCA deadline arithmetic are deterministic code. LLM agents may propose classifications, markers, D&I band and letter text; they never decide the gate (`inferred` design constraint; it makes the gate testable).
- Audit entries are append-only and hash-chained; no update or delete path exists for `audit_logs`.
- Letters follow the brand voice: empathic, legally precise, non-defensive. SRC and Final Response must state FOS referral rights.
- All customer data is synthetic. No real PII enters fixtures or seed data.

## 5. Reliability treatment (Vertical Slice with evaluation harness in scope)

The 300-case ground-truth suite is in scope (`user-decided`), so measurable gates apply. Values below are `[inferred]` unless stated:

| Gate | Target |
|---|---|
| Deterministic rules (SLA tier given inputs, redress arithmetic, authority routing, STP gate, deadline alert) | 100% match to ground truth |
| Vulnerability hard-stop: vulnerable cases (about 42 of 300) that end in STP | 0 (zero tolerance) `[inferred]` |
| Any HITL-required case that ends in STP | 0 `[inferred]` |
| Marker detection recall on vulnerable ground truth | ≥ 95% at Triage, and 100% after Evidence merges CRM flags `[inferred]` |
| Intent / issue-category agreement with ground truth | Report only; proposed gate ≥ 90% `[inferred]` |
| Pipeline p95 latency, intake to gate outcome | < 120 s (`user-decided` target; p95 measure is `[inferred]`) |

The £48 cost-per-case and 7–10 day resolution baselines are As-Is metrics (`source-stated`). The build does not claim to measure cost savings.

## 6. Resolved stack and constraints

| Category | Choice | Provenance |
|---|---|---|
| Frontend | Next.js 15 with IBM Carbon Design System | Decided by user |
| Backend and orchestrator language | TypeScript on Node.js. The user allowed Python (FastAPI) or Node.js; Node is chosen because Prisma ORM is committed and shares the language with Next.js `[inferred]` | Default for MVP |
| Database / ORM | PostgreSQL 15 with Prisma ORM | Project context + Decided by user |
| Agent runtime / MCP hosting | ICA Agentic Studio MCP servers | Decided by user |
| Models | `gemini-3.7-flash` (fast) and `claude-sonnet-5-5` (strong), replacing `claude-advantage-assist` and `claude-opus-4-8`, which are not in the gateway model list (user-decided). Assignment: fast for Triage and Evidence, strong for Policy and Draft `[inferred]` | Decided by user (models); Default for MVP (assignment) |
| Testing | Vitest (Pytest only if Python components are added) plus the 300-case ground-truth suite | Decided by user |
| Containers | docker-compose bringing up database, backend, frontend, mock integrations and MCP endpoints with one command; seed runs on first start `[inferred]` | Decided by user (compose); Default for MVP (one-command seed) |
| Repository | Single monorepo, folders listed in scope decisions | Decided by user |
| Authentication | Development role selector issuing role claims (Analyst, Team Lead, Manager, Internal Ombudsman); no SSO. Authority is enforced server-side | Default for MVP |
| Observability | Structured JSON logs; per-agent latency and confidence persisted as audit events for the Execution Monitor | Default for MVP |
| Secrets | Environment variables with an example env file | Default for MVP |

## 7. Risks the downstream method must plan around

- **Latency:** four sequential LLM-backed agents against a 120 s ceiling. Opus-class models on Policy and Draft are the main risk. Mitigations: parallel source queries in Evidence, bounded retries, per-agent timeouts, and a deterministic fallback to HITL on timeout.
- **Model identifiers:** `gemini-3.7-flash` and `claude-sonnet-5-5` exist in the ICA gateway model list. `open-question`: confirm a live chat call before the first integration run; the model id must be configuration, not code.
- **No blueprint:** HITL specification, MCP schemas and agent I/O are synthesized. Treat them as proposals open to change by stakeholders.
- **Composite confidence calibration:** the formula is user-defined, but component scoring methods are `[inferred]`. A poorly calibrated component can make STP unreachable or unsafe. The ground-truth suite is the calibration instrument.
