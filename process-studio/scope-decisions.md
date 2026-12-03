# Scope Decisions — Clearview Complaints Swarm

## 1. Build tier and pattern

| Item | Decision | State |
|---|---|---|
| Tier | Vertical Slice | user-decided |
| Closest scope pattern | Vertical Slice with all four agents, a full HITL surface and an evaluation harness | inferred |
| Route | A: payload built from the knowledge base, process analysis and user parameters; no blueprint | user-decided |
| Primary UX | Web app: Monitoring Workbench on Next.js 15 and Carbon Design System | user-decided |
| Intake | API and seeded data. No customer-facing intake UI. Post-slice, staff can also file complaints from the Workbench: a "New complaint" form and a JSON upload (one complaint per file, up to 10 files), both using the existing `POST /v1/complaints` with no new backend logic (T124) | user-decided |
| Repository | Single monorepo (`topology: mono` in `repos.yaml`) | user-decided |
| Cycle-time definition | Under 2 minutes for the automated pipeline from intake to STP dispatch or HITL queue entry. Reviewer dwell time excluded | user-decided |

## 2. In scope

- Four agents in sequence: AGT-01 Triage, AGT-02 Evidence, AGT-03 Policy, AGT-04 Draft, plus a deterministic pipeline orchestrator (ORC-01).
- SLA clock assignment (P1 4h, P2 24h, P3 72h) and FCA deadline alerting at under 48 hours remaining of the 56-day limit. Alerts are evaluated at intake, after each agent step, whenever a case is read by the Workbench, and by a periodic sweep `[inferred]` with a 5-minute interval `[inferred]`. A continuous monitoring product is not in scope.
- STP gate, mandatory HITL above £150.00, delegated authority routing, vulnerable-customer hard-stop for all 13 markers.
- Four mocked bank APIs, a real PostgreSQL 15 database seeded with 300 synthetic complaints, four real MCP endpoints.
- Monitoring Workbench: KPI cards, filterable table, Agent Execution Monitor, Audit Trail viewer, Human Validation Panel, safety guardrails.
- 300-case synthetic ground-truth evaluation suite.

## 3. Deferred / out of scope

| Item | State | Note |
|---|---|---|
| Deadline and SLA monitoring as a standalone product (trend reports, backlog analytics) | deferred | Only clock assignment and alerts are built |
| Systemic-risk and merchant-cluster detection | deferred | Merchant IDs `MID-88412-CRYPTO`, `MID-99201-SUBTRAP`, `MID-77310-FXPRO` appear in fixtures only. No cluster logic. Systemic risk reaches the Ombudsman only through a human "Escalate to Investigations" action |
| Real T24, CAMS, Salesforce FSC and Verint connectivity | deferred | Mock REST only. See integration decisions |
| Real letter dispatch (email, SMS, push, post) | deferred | `notification-service` simulates dispatch |
| Holding-response issuance near the 56-day limit | deferred | A human decision. The Workbench shows the alert; no holding letter template is built |
| FOS referral tracking | deferred | |
| Investigations workflow after escalation | deferred | Escalation is a terminal hand-off state in this build |
| SSO, RBAC integration, production hardening, multi-tenant | deferred | |
| Seasonal load testing (+40% December and January surge) | deferred | Pipeline concurrency is a design input, not a test gate `[inferred]` |
| Channel-specific intake integrations (call centre, branch, app, email, social) | deferred | Channel is a data attribute only |

## 4. Repository decision

`repos.yaml` declares one greenfield application repository, `clearview-complaints-swarm`. The user requires these top-level folders (`user-decided`) plus `docker-compose.yml`:

| Folder | Purpose given or inferred |
|---|---|
| `/frontend/` | Monitoring Workbench (user-decided) |
| `/backend/` | API, orchestrator, mock integration services, MCP endpoints (user-decided; the split between them is the coding agent's choice) |
| `/agents/` | The four agent definitions and their evaluation prompts (user-decided) |
| `/db/` | Schema, migrations, seed generator (user-decided) |
| `/context-studio/` | Exported Context Studio material the context broker reads: rules, precedents, taxonomy `[inferred]` |
| `/process-studio/` | Reference copies of process-analysis material. No application code `[inferred]` |
| `/specs/` | Specification material for the build. The selected App Kit method may keep its own planning artifacts here or elsewhere; the folder is the user's request, not a generator-defined layout `[inferred]` |

Anything below this level (modules, file names, internal structure) belongs to the coding agent.

## 5. User-decided source-conflict resolutions (closed, not open questions)

| Conflict | Resolution | State |
|---|---|---|
| STP auto-approval up to £150 versus Analyst limit of £50 | Non-vulnerable, composite confidence ≥ 0.90, redress ≤ £150.00, no safety flag → `SYSTEM_STP_AUTO` approval. All else → HITL under human authority limits | user-decided |
| Vulnerability taxonomy | All 13 markers VULN-01 to VULN-13 mapped to the four FG21/1 drivers; any marker → P1 and STP block | user-decided |
| Composite confidence formula | 0.25 triage + 0.25 evidence completeness + 0.30 policy match + 0.20 draft compliance; ≥ 0.90 for STP | user-decided |
| Python or Node | Left open by the user; resolved as TypeScript/Node (see brief) | inferred |

## 6. Clarification markers (maximum 3, each with a default)

[NEEDS CLARIFICATION: NC-1 — The authority matrix assigns legal-threat cases to the Internal Ombudsman regardless of redress, while the user's resolution only says safety flags route to HITL under amount-based limits. Should a legal-threat case require Internal Ombudsman approval even at low redress?] **Default applied:** yes. A legal-threat flag sets P1 (4h), blocks STP, and sets the required approver to Internal Ombudsman. The Team Lead, Manager and Analyst roles can add notes or request re-triage but cannot approve. Recorded in business rules BR-05.

[NEEDS CLARIFICATION: NC-2 — The source requires "P1 specialist human review" for vulnerable customers but names no specialist role. Which role works this queue?] **Default applied:** vulnerable cases enter a flagged P1 queue visible to Team Lead and above. Redress approval still follows the amount-based matrix, with a floor of Team Lead for vulnerable cases (so an Analyst never approves one). This matches precedent PREC-2026-0094 (£245 approved by a Team Lead). Recorded in BR-05.

[NEEDS CLARIFICATION: NC-3 — The STP rule is silent on not-upheld outcomes. A not-upheld complaint has £0 redress and could pass the gate. Should the bank auto-send rejection letters with no human?] **Default applied:** no. Outcomes `NOT_UPHELD` and `PARTIALLY_UPHELD` with a rejected element route to HITL with reason `NOT_UPHELD_REVIEW`, protecting the DISP 1.4.1R fair-assessment standard. The behaviour is a single configuration switch so the bank can open STP to not-upheld outcomes. This is stricter than the user's stated eligibility rule, so it is flagged for explicit confirmation. Recorded in BR-06.

## 7. Defaults applied without a marker (all revisitable)

| Default | State |
|---|---|
| Unmatched issue categories (mortgage and loan disputes, data and privacy) default to P3 unless another P1 or P2 trigger fires | inferred |
| Triage runs before Evidence, so CRM vulnerability flags arrive later. A marker found by Evidence triggers late hard-stop: P1, STP block, audit event `VULN_LATE_DETECTION` | inferred |
| Policy computes the preliminary gate; the orchestrator makes the final STP decision after Draft, because the composite confidence includes the draft compliance check | inferred |
| Business days: Monday to Friday excluding a fixture-supplied list of England and Wales bank holidays | inferred |
| Reviewer re-triage limited to 2 per case; the third attempt must escalate | inferred |
| Reviewer-edited letters must pass the deterministic compliance checklist again before dispatch | inferred |
| Agent timeouts or failures route the case to HITL with reason `AGENT_FAILURE` after one retry | inferred |

## 8. Cross-file consistency notes

Canonical field names (`composite_confidence`, `total_redress`, `route`, `priority`, `vulnerability_markers`, `required_authority`) are defined once in the data contracts and reused verbatim in the agent register, rules and UI contracts.
