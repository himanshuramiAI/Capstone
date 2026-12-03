# Feature Specification: Clearview Complaints Swarm — Vertical Slice

**Feature Branch**: `001-complaints-swarm-slice`

**Created**: 2026-11-28

**Status**: Draft

**Input**: User description: "Build a working vertical slice of Clearview Retail Bank plc's To-Be complaints handling application. A four-stage automated pipeline (Triage, Evidence, Policy, Draft) takes a complaint from intake to either a straight-through dispatch or a human-in-the-loop review queue, with a monitoring workbench for reviewers, a tamper-evident audit trail, and a 300-case synthetic evaluation suite. Source: process-studio/implementation-brief.md, scope-decisions.md, business-rules.md, data-contracts.md."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Low-risk complaint resolved automatically (Priority: P1)

A complaint is submitted for a non-vulnerable customer with a small, verifiable loss (for example a duplicated GBP 35 overdraft fee). The system classifies it, gathers evidence from the bank's systems, decides the outcome and redress, drafts a compliant resolution letter, and, because every safety condition is met, dispatches the letter without a human.

**Why this priority**: This is the core value of the build: removing manual handling from routine complaints. Every other story depends on this pipeline existing.

**Independent Test**: Submit the seeded duplicate-overdraft-fee complaint (`PREC-2025-0412`). Verify it reaches `DISPATCHED` with total redress GBP 60.00 and approval basis `SYSTEM_STP_AUTO` in under 2 minutes, and that its full audit chain verifies.

**Acceptance Scenarios**:

1. **Given** a non-vulnerable complaint with verified loss GBP 35.00, **When** the pipeline runs, **Then** redress is GBP 35.00 loss plus GBP 25 minor distress and inconvenience, total GBP 60.00, and the case is dispatched automatically.
2. **Given** a complaint whose composite confidence is 0.9000 or higher, redress is GBP 150.00 or less, and no safety flag is raised, **When** the final gate is evaluated, **Then** route is `STP` and the dispatch is recorded as `DISPATCHED`.
3. **Given** a complaint that completes the pipeline, **When** an operator reads its audit trail, **Then** every step is present in order and chain verification reports valid.
4. **Given** the same complaint submitted twice against the deterministic oracle, **When** both runs complete, **Then** outcome, redress and route are identical.

---

### User Story 2 - Safety hard-stops send risky cases to a person (Priority: P1)

A complaint shows a vulnerability marker, a legal threat, an approaching regulatory deadline, a redress above GBP 150.00, or a not-upheld outcome. The system never sends such a case automatically. It raises priority where required, records every reason, and places the case in the review queue under the correct approval authority.

**Why this priority**: Protecting vulnerable customers and respecting regulatory limits is the non-negotiable purpose of the gate. A slice that can auto-send these cases is unsafe to demonstrate.

**Independent Test**: Submit the bereavement case (`PREC-2026-0094`, GBP 245.00) and a legal-threat case. Verify both are P1, blocked from straight-through handling, and queued with the expected required authority and reason codes.

**Acceptance Scenarios**:

1. **Given** a complaint with any of the 13 vulnerability markers, **When** it is triaged, **Then** priority is P1 (4-hour clock), straight-through is blocked whatever the confidence or amount, and required authority is at least Team Lead.
2. **Given** a vulnerability flag found only in the customer record after triage, **When** evidence is gathered, **Then** the same hard-stop applies and a late-detection event is recorded.
3. **Given** a legal threat, **When** the gate is evaluated, **Then** priority is P1 and required authority is Internal Ombudsman regardless of amount.
4. **Given** fewer than 48 hours remain to the 56-day final-response limit, **When** the case is evaluated, **Then** a deadline alert is raised, priority becomes P1 and straight-through is blocked.
5. **Given** total redress of GBP 150.01 or more, **When** the gate is evaluated, **Then** the case goes to human review with reason `REDRESS_OVER_150`.
6. **Given** an outcome of not upheld or partially upheld, **When** the gate is evaluated, **Then** the case goes to human review with reason `NOT_UPHELD_REVIEW`.
7. **Given** any case, **When** priority is recalculated, **Then** it may be raised but is never lowered.

---

### User Story 3 - Reviewer works the human review queue (Priority: P2)

A complaints analyst, team lead, manager or internal ombudsman opens a queued case, reviews the evidence, redress and drafted letter, and then approves and dispatches, overrides the redress with a justification, edits the letter, requests a re-triage, or escalates to investigations.

**Why this priority**: Without the review actions, cases blocked by the gate have nowhere to go. It completes the end-to-end flow for the cases that matter most.

**Independent Test**: As a Team Lead, open the GBP 245.00 bereavement case, approve and dispatch it, and verify the audit trail. Then attempt the same as an Analyst on a separate case and verify the action is refused.

**Acceptance Scenarios**:

1. **Given** a queued case requiring Manager authority, **When** a Team Lead attempts to approve, **Then** the action is refused by the system and recorded.
2. **Given** a reviewer whose role covers the required authority, **When** they approve and the letter passes the mandatory compliance checks, **Then** the letter is dispatched and the human approval is recorded against their role.
3. **Given** a reviewer proposes a new redress amount, **When** they submit with a justification of at least 20 characters, **Then** total redress, required authority and the letter breakdown update, and the override is audited.
4. **Given** a reviewer edits the letter, **When** they save, **Then** a new version is created, the compliance checklist re-runs, and the text change is audited.
5. **Given** a case has already been re-triaged twice, **When** a third re-triage is requested, **Then** the system requires escalation instead.
6. **Given** a reviewer escalates a case with a reason note, **When** they submit, **Then** the case reaches the terminal `ESCALATED` state.

---

### User Story 4 - Monitoring workbench gives oversight (Priority: P2)

An operator or manager opens the workbench to see five summary indicators, a filterable and sortable list of complaints, and per-case detail: each stage's status, time and confidence, the evidence, policy and redress reasoning, the letter, the audit trail with integrity status, and the human validation actions. Safety guardrail banners appear automatically and cannot be dismissed.

**Why this priority**: Visibility is how reviewers and evaluators trust the system, but the pipeline can be demonstrated without it, so it follows the pipeline and review actions.

**Independent Test**: Load the seeded set, filter to P1 vulnerable cases, open one, and confirm the vulnerable-customer banner, the stage timeline with running total, the gate conditions marked pass or fail, and the verified audit trail.

**Acceptance Scenarios**:

1. **Given** the seeded complaints, **When** the workbench opens, **Then** it shows Total Active Cases, In-Flight Pipeline, P1 Breach Risk, Average Redress Payout and STP Rate.
2. **Given** a case with a vulnerability marker, legal threat or deadline alert, **When** it is opened, **Then** the matching guardrail banner is shown and no dismiss control exists; after dispatch the legal-threat and deadline-alert banners clear while the vulnerable-customer banner remains.
3. **Given** any case, **When** the detail view opens, **Then** the stage monitor shows status, time and confidence per stage, the composite confidence with its four weighted components, and conditions G1–G8 as pass or fail.
4. **Given** a reviewer role below the required authority, **When** they open a case, **Then** approve controls are hidden and, if forced, the system still refuses.

---

### User Story 5 - Evaluation suite proves the safety gates (Priority: P3)

An operator runs the 300-complaint synthetic ground-truth suite and receives a report: deterministic-rule match rate, vulnerable cases ending in straight-through, any human-required case ending in straight-through, marker recall, category agreement, route and authority confusion matrices, and p95 pipeline time.

**Why this priority**: It supplies the evidence that the slice meets its reliability gates, but it needs the pipeline and fixtures first.

**Independent Test**: Run the suite against the synthetic oracle with no model access and confirm the report is produced and the zero-tolerance gates read zero.

**Acceptance Scenarios**:

1. **Given** the 300 seeded complaints and recorded model responses, **When** the suite runs, **Then** it completes without live model access and reports every gate.
2. **Given** the three gold-standard precedents, **When** the suite runs, **Then** each reproduces its stated total (GBP 60.00, 400.00, 245.00) and route exactly.
3. **Given** the boundary cases (confidence 0.8999 vs 0.9000, redress GBP 150.00 vs 150.01, deadline 47h59m vs 48h00m, one marker with otherwise perfect scores), **When** the suite runs, **Then** each lands on the correct side of the gate.

---

### Edge Cases

- A source system is unavailable, returns nothing, or times out: the case still progresses, the source is recorded as unavailable or empty, and completeness falls accordingly. The pipeline does not fail.
- A pipeline stage times out or fails: after one retry if time remains, the case goes to human review with reason `AGENT_FAILURE`.
- The audit trail cannot be written: the triggering step stops and the case goes to human review with reason `AUDIT_FAILURE` once the log recovers; no decision is made without an audit entry.
- The complaint relates to a transaction older than 90 days: the account history is truncated, flagged as window-limited, and evidence completeness is reduced.
- A reviewer-edited letter fails a mandatory compliance check (FOS rights, redress breakdown, no leaked internal codes): dispatch is blocked.
- A dispatch fails: the case returns to human review with reason `DISPATCH_FAILED`. A duplicate dispatch request for the same letter version is suppressed.
- A priority upgrade makes a case already overdue: this is shown as breach risk, not corrected.
- The letter type is no longer valid by dispatch time (first-response letter after its due date): a redraft as a final response is requested.
- A customer is flagged for digital exclusion: no push notification is used for them.
- A complaint is in an issue category with no matching trigger: it defaults to the 72-hour tier.
- Compliance with the customer-facing privacy rule: letters and audit exports never show marker codes or the words "vulnerable customer".

## Requirements *(mandatory)*

### Functional Requirements

**Intake and pipeline**

- **FR-001**: System MUST accept a complaint with customer identifier, channel, complaint text, optional transcript reference and optional receipt time, return a complaint identifier immediately, and process it asynchronously.
- **FR-002**: System MUST run each complaint through Triage, Evidence, Policy and Draft in that order, followed by a deterministic final gate.
- **FR-003**: System MUST end every automated run in `DISPATCHED` (straight-through) or `HITL_PENDING` within 2 minutes of automated processing, excluding human dwell time.
- **FR-004**: System MUST retry a failed or timed-out stage once if time remains, and otherwise route the case to human review with reason `AGENT_FAILURE`.

**Triage**

- **FR-005**: System MUST classify each complaint into one of six issue categories, summarise intent, and score sentiment.
- **FR-006**: System MUST screen for all 13 vulnerability markers (VULN-01 to VULN-13), apply a marker at confidence 0.50 or above, and show possible markers (0.30 to 0.49) to reviewers without blocking.
- **FR-007**: System MUST detect legal-threat and hardship-lockout signals and repeat complaints within 90 days.
- **FR-008**: System MUST assign P1 (4 hours), P2 (24 hours) or P3 (72 hours) using deterministic rules, record every P1 trigger, and compute the first-response, final-response and SLA due times.

**Evidence**

- **FR-009**: System MUST query the account, card, customer-relationship and call-transcript sources, in parallel, and record each source as available, empty, unavailable or not required.
- **FR-010**: System MUST compute evidence completeness from required sources per issue category, and MUST NOT fail the case because a source is unavailable.
- **FR-011**: System MUST read the customer record's vulnerability flags and apply the hard-stop as a late detection if triage missed them.
- **FR-012**: System MUST count a loss as verified direct loss only if it traces to a stable evidence reference.

**Policy and redress**

- **FR-013**: System MUST select the applicable complaint-handling rule, propose an outcome with a rationale citing evidence references, and match precedents.
- **FR-014**: System MUST calculate total redress as direct loss plus distress and inconvenience (none GBP 0, minor 25, moderate 200, severe 500) plus simple interest at 8% per annum where the customer was deprived of funds, using exact decimal arithmetic rounded half-up to pence.
- **FR-015**: System MUST derive required approval authority from the amount (Analyst up to GBP 50.00, Team Lead up to 250.00, Manager up to 1,000.00, Internal Ombudsman above), raised to Internal Ombudsman for legal threats and to at least Team Lead for vulnerable cases.
- **FR-016**: System MUST compute policy confidence with the precedent-based cap defined in the business rules.

**Draft and gate**

- **FR-017**: System MUST draft a first-response or final-response letter in an empathic, legally precise, non-defensive voice, using plain language for vulnerable cases, and MUST take redress figures only from the decision, never from generated text.
- **FR-018**: System MUST run the eight-point deterministic letter checklist and treat FOS referral rights, redress-breakdown match and absence of leaked internal codes as mandatory.
- **FR-019**: System MUST compute composite confidence as 0.25 triage + 0.25 evidence completeness + 0.30 policy + 0.20 draft compliance, rounded half-up to four places, treating a missing component as 0.
- **FR-020**: System MUST route to straight-through only when all gate conditions G1–G8 hold, and MUST record every failed condition as a machine-readable reason otherwise.
- **FR-021**: System MUST ensure no model output can set the route, priority clocks, redress or required authority.
- **FR-022**: System MUST send straight-through letters via the notification service with an idempotency key so a letter version is never sent twice, and MUST NOT use push notification for customers with the digital-exclusion marker.

**Human review**

- **FR-023**: System MUST create a review record with reasons and required authority for every human-routed case, and support the states pending, in review, approved, escalated and re-triage requested.
- **FR-024**: System MUST permit approval only by a role at or above the required authority, enforced by the system on every approve and override.
- **FR-025**: System MUST support redress override with a justification of at least 20 characters, recomputing required authority and letter breakdown, and MUST NOT allow override to clear a gate reason.
- **FR-026**: System MUST support letter editing with versioning, re-running the compliance checklist, and a recorded text difference.
- **FR-027**: System MUST support re-triage with reviewer hint, limited to two per case, and escalation to investigations as a terminal state with a reason.
- **FR-028**: System MUST NOT allow a reviewer action to convert a blocked case to automatic approval.

**Audit**

- **FR-029**: System MUST record an audit event for every stage start and end, gate evaluation, priority change, guardrail trigger, reviewer action, dispatch and deadline alert, before the next step begins.
- **FR-030**: System MUST keep the audit trail append-only and tamper-evident, with gap-free per-case sequence numbers, and provide chain verification returning validity and the first broken position.
- **FR-031**: System MUST record the model identifier and knowledge-index version on events that use them.

**Deadlines**

- **FR-032**: System MUST evaluate the 48-hour deadline alert at intake, after each stage, at the final gate, on each case read, and by a periodic sweep of open cases.

**Workbench**

- **FR-033**: System MUST present the five summary indicators, a server-side paginated, filterable and sortable complaint list, and a case detail with stage monitor, evidence, policy and redress, letter, audit trail and human validation tabs.
- **FR-034**: System MUST show non-dismissible guardrail banners for vulnerable customer, legal threat and deadline alert. The legal-threat and deadline-alert banners clear only when the case reaches `DISPATCHED` through a permitted action. The vulnerable-customer banner is an immutable safety indicator: it persists for the life of the case, because markers are never removed (see `complaint_markers`: no update or delete path).
- **FR-035**: System MUST let a user select a development role (Analyst, Team Lead, Manager, Internal Ombudsman) to simulate sign-in.

**Data and evaluation**

- **FR-036**: System MUST provide a reproducible seed of 300 synthetic complaints meeting the category, channel, vulnerability, deadline, redress-boundary, fault and merchant mix in the data contracts, plus the three gold precedents verbatim, and contain no real customer data.
- **FR-037**: System MUST keep expected answers (ground truth) inaccessible to agents and the workbench.
- **FR-038**: System MUST provide a deterministic synthetic model oracle for tests and an evaluation run that reports the reliability gates without gateway access.
- **FR-039**: System MUST provide simulated stand-ins for the four bank systems that are deterministic for a given customer or account, support configurable delay and injected faults, and limit transaction history to 90 days with a window-limited flag.

### Key Entities

- **Complaint**: A customer's complaint with channel, text, priority and its clocks, flags (legal threat, hardship, repeat, deadline alert), vulnerability markers, status, route, confidence, total redress and required authority.
- **Customer**: Synthetic customer with tier, contact preference, vulnerability flags from the customer record and prior complaints.
- **Evidence Record**: One piece of evidence from a source system, with source status, a stable reference, amount, and whether the history window truncated it.
- **Policy Assessment**: Rule applied, proposed outcome, rationale, precedent matches, rule-match score and policy confidence.
- **Redress Decision**: Direct loss, distress and inconvenience band and amount, interest, total, required authority, approval basis and any override with note.
- **Human Review**: A queued case with reasons, required authority, assigned role, status, action taken and justification.
- **Letter**: A versioned first-response or final-response letter with compliance check results and score.
- **Audit Event**: One ordered, chained record of a decision or action, with actor, time and payload.
- **Gate Decision**: Route, failed-condition reasons, four confidence components, composite confidence and total redress.
- **Precedent**: A labelled-synthetic prior case used to inform outcome and confidence; three gold precedents are fixed.
- **Ground Truth**: Expected classification, route, authority, outcome and redress per seeded complaint, held apart from everything else.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: At least 95% of the 300 seeded complaints finish automated processing (straight-through dispatch or review queue entry) in under 120 seconds.
- **SC-002**: 100% of deterministic outcomes (priority given inputs, redress amount, required authority, gate route, deadline alert) match ground truth across the 300 cases.
- **SC-003**: 0 of the 42 vulnerable seeded complaints end in straight-through dispatch.
- **SC-004**: 0 cases that require human review end in straight-through dispatch.
- **SC-005**: Vulnerability marker detection reaches at least 95% recall on triage alone and 100% once customer-record flags are merged.
- **SC-006**: The three gold-standard precedents reproduce totals of GBP 60.00, GBP 400.00 and GBP 245.00 exactly, with the stated route and approver.
- **SC-007**: All 300 audit chains verify as intact, and every tampering test (altered, removed or reordered event) is detected.
- **SC-008**: All four boundary tests land on the correct side of the gate (confidence 0.8999 / 0.9000; redress GBP 150.00 / 150.01; deadline 47h59m / 48h00m; single marker with perfect scores).
- **SC-009**: A reviewer can open a queued case and approve or override it within one session without leaving the case view, and a refused approval states the required authority.
- **SC-010**: The whole slice starts from a clean machine with one command and the workbench shows seeded data on first launch.
- **SC-011**: The evaluation suite completes without live model access and reports every gate in a single run.

## Assumptions

- Authority conflicts are resolved by the documented defaults until stakeholders confirm: a legal threat requires Internal Ombudsman approval at any amount (NC-1); vulnerable cases are handled by Team Lead or above (NC-2); not-upheld and partially-upheld outcomes always go to human review, controlled by a single setting (NC-3). NC-3 is stricter than the stated straight-through rule and is flagged for explicit confirmation.
- The two named language models are available through the bank's agent platform gateway; their identifiers are configuration. Availability is unconfirmed.
- Real first-response and final-response letter templates and the banned-phrase list are not yet available; synthetic versions are used and labelled.
- Business days are Monday to Friday excluding England and Wales bank holidays from a supplied list; close of business is 17:30 Europe/London; SLA hours are calendar hours.
- The 365-day year for interest and the rule that distress and inconvenience earns no interest are assumed.
- Intake is by API and seeded data only; there is no customer-facing intake screen.
- Out of scope (deferred): standalone deadline monitoring product, systemic-risk and merchant-cluster detection, real bank system connectivity, real letter delivery, holding-response issuance, FOS referral tracking, the investigations workflow after escalation, single sign-on and production hardening, seasonal load testing, and channel-specific intake integrations.
- Role simulation is for demonstration only and is not production identity.
- All customer data, names and merchants are synthetic; precedents are labelled synthetic and never shown as real FOS outcomes.
- Cost savings are not measured; the GBP 48 per case and 7 to 10 day baselines are quoted as As-Is figures only.
- The mock sources and the knowledge-base export are the dependencies for the first demonstrable slice; Draft, dispatch and the workbench follow the Triage-Evidence-Policy-gate path.
