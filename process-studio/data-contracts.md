# Data Contracts — Clearview Complaints Swarm

Source contracts, not target-language models. Field names here are canonical and are reused by the agent register, MCP register, rules and UI. Money is decimal pounds. Timestamps are ISO-8601 UTC. `[synthesized]` marks shapes the sources do not define.

## 1. Shared enums and value sets

| Enum | Values |
|---|---|
| Channel | `CALL_CENTRE`, `BRANCH`, `MOBILE_APP`, `EMAIL`, `SOCIAL_MEDIA` |
| CustomerTier | `STANDARD`, `PREMIER`, `WEALTH`, `SME` |
| IssueCategory | `DUPLICATE_CHARGES_FEES`, `ATM_PAYMENT_FAILURE`, `UNAUTHORISED_TRANSACTION`, `MORTGAGE_LOAN_DISPUTE`, `ACCOUNT_CLOSURE_SWITCHING`, `DATA_PRIVACY` |
| Priority | `P1`, `P2`, `P3` |
| Sentiment | `NEGATIVE` (score ≤ −0.25), `NEUTRAL` (−0.25 to 0.25), `POSITIVE` (≥ 0.25) `[inferred]` |
| Source | `T24`, `CAMS`, `CRM`, `VERINT` |
| SourceStatus | `AVAILABLE`, `EMPTY`, `UNAVAILABLE`, `NOT_REQUIRED` |
| DispRule | `DISP_1_4`, `DISP_1_5`, `DISP_1_6` |
| Outcome | `UPHELD`, `PARTIALLY_UPHELD`, `NOT_UPHELD` |
| DiBand | `NONE` (£0), `MINOR` (£25), `MODERATE` (£200), `SEVERE` (£500) |
| Authority | `ANALYST`, `TEAM_LEAD`, `MANAGER`, `INTERNAL_OMBUDSMAN` |
| ApprovalBasis | `SYSTEM_STP_AUTO`, `HUMAN_ANALYST`, `HUMAN_TEAM_LEAD`, `HUMAN_MANAGER`, `HUMAN_INTERNAL_OMBUDSMAN` |
| Route | `STP`, `HITL` |
| LetterType | `SRC`, `FINAL_RESPONSE` |
| MarkerId | `VULN-01` … `VULN-13` (table in business rules) |
| FcaDriver | `HEALTH`, `LIFE_EVENTS`, `RESILIENCE`, `CAPABILITY` |
| GateReason | `LOW_CONFIDENCE`, `REDRESS_OVER_150`, `VULNERABILITY`, `LEGAL_THREAT`, `DEADLINE_ALERT`, `NOT_UPHELD_REVIEW`, `AGENT_FAILURE`, `AUDIT_FAILURE`, `DISPATCH_FAILED`, `LETTER_COMPLIANCE_FAIL` |

## 2. Core entities

Seven source-stated tables map to these entities. Extra fields beyond the sources are `[synthesized]`.

**Complaint** (`complaints`): `complaint_id`, `customer_id`, `channel`, `received_at`, `raw_text`, `transcript_ref?`, `issue_category?`, `intent_summary?`, `sentiment_score?`, `sentiment_label?`, `priority?`, `p1_triggers[]`, `sla_due_at?`, `src_due_at?`, `fca_final_response_due_at?`, `deadline_alert`, `legal_threat`, `hardship_lockout`, `repeat_within_90d`, `vulnerability_markers[]` (marker id, confidence, source `TRIAGE|CRM|REVIEWER`), `status`, `route?`, `gate_reasons[]`, `composite_confidence?`, `total_redress?`, `required_authority?`, `approval_basis?`, `retriage_count`, `created_at`, `updated_at`.

**Customer** (`customers`): `customer_id`, `tier`, `display_name` (synthetic), `kyc_tier`, `preferred_channel`, `crm_vulnerability_flags[]`, `prior_complaint_ids[]`, `account_ids[]`.

**EvidenceRecord** (`evidence_records`): `evidence_id`, `complaint_id`, `source`, `status`, `queried_at`, `latency_ms`, `reference` (stable record reference, such as a ledger line id), `amount?`, `posted_at?`, `description`, `window_limited`, `raw` (source payload kept for audit).

**PolicyAssessment** (`policy_assessments`): `assessment_id`, `complaint_id`, `disp_rule`, `outcome`, `outcome_rationale`, `precedent_matches[]`, `rule_match_score`, `policy_confidence`, `model_id`, `index_version`, `created_at`.

**RedressDecision** (`redress_decisions`): `decision_id`, `complaint_id`, `direct_loss`, `di_band`, `di_amount`, `deprivation_days`, `interest_amount`, `total_redress`, `required_authority`, `approval_basis?`, `approved_by?`, `override_of?` (earlier decision id), `override_note?`, `created_at`.

**HumanReview** (`human_reviews`): `review_id`, `complaint_id`, `queue_level` (Authority), `priority`, `reasons[]` (GateReason), `status` (`PENDING`, `IN_REVIEW`, `APPROVED`, `ESCALATED`, `RETRIAGE_REQUESTED`), `assigned_role?`, `reviewer_id?`, `action?`, `justification_note?`, `opened_at`, `closed_at?`, `sla_due_at`.

**Letter** (extra table `[synthesized]`): `letter_id`, `complaint_id`, `version`, `letter_type`, `subject`, `body`, `author` (`AGT-04` or reviewer id), `compliance_checks[]`, `draft_compliance_score`, `created_at`.

**AuditLog** (`audit_logs`): `event_id`, `complaint_id`, `seq`, `event_type`, `actor_type`, `actor_id`, `actor_role?`, `payload` (JSON), `occurred_at`, `prev_hash`, `hash`. `hash` = SHA-256 over the canonical event body plus `prev_hash`. `seq` starts at 1 per complaint, no gaps.

**GateDecision** (computed object): `route`, `gate_reasons[]`, `components` {`triage_confidence`, `evidence_completeness`, `policy_confidence`, `draft_compliance_score`}, `composite_confidence`, `total_redress`, `evaluated_at`.

## 3. Case state model

States: `RECEIVED`, `TRIAGED`, `EVIDENCED`, `POLICY_ASSESSED`, `DRAFTED`, `GATE_EVALUATED`, `STP_APPROVED`, `HITL_PENDING`, `IN_REVIEW`, `HUMAN_APPROVED`, `DISPATCHED`, `RETRIAGE_REQUESTED`, `ESCALATED`, `PIPELINE_FAILED`.

| From | To | Trigger |
|---|---|---|
| `RECEIVED` | `TRIAGED` | AGT-01 completes |
| `TRIAGED` | `EVIDENCED` | AGT-02 completes |
| `EVIDENCED` | `POLICY_ASSESSED` | AGT-03 completes |
| `POLICY_ASSESSED` | `DRAFTED` | AGT-04 completes |
| `DRAFTED` | `GATE_EVALUATED` | ORC-01 evaluates BR-04 |
| `GATE_EVALUATED` | `STP_APPROVED` | route `STP` |
| `STP_APPROVED` | `DISPATCHED` | MCP-T03 `SIMULATED_SENT` |
| `GATE_EVALUATED` | `HITL_PENDING` | route `HITL` |
| any pipeline state | `HITL_PENDING` | agent timeout or failure after retry (reason `AGENT_FAILURE`); pipeline stops at the failed step |
| `HITL_PENDING` | `IN_REVIEW` | reviewer opens the case |
| `IN_REVIEW` | `HITL_PENDING` | reviewer releases or override reassigns to a higher authority |
| `IN_REVIEW` | `HUMAN_APPROVED` | Approve and Dispatch passes BR-10 |
| `HUMAN_APPROVED` | `DISPATCHED` | MCP-T03 `SIMULATED_SENT` |
| `IN_REVIEW` | `RETRIAGE_REQUESTED` | reviewer action; limit two |
| `RETRIAGE_REQUESTED` | `TRIAGED` | AGT-01 re-run completes |
| `IN_REVIEW` / `HITL_PENDING` | `ESCALATED` | Escalate to Investigations |
| `HITL_PENDING` | `PIPELINE_FAILED` | unrecoverable audit or database failure `[inferred]` |

Terminal states: `DISPATCHED`, `ESCALATED`, `PIPELINE_FAILED`. Terminal-for-automation: `HITL_PENDING` (human takes over). The "in-flight pipeline" count in the KPI cards counts `RECEIVED` to `GATE_EVALUATED` plus `RETRIAGE_REQUESTED`.

### Audit event types

`COMPLAINT_RECEIVED`, `AGENT_STARTED`, `AGENT_COMPLETED`, `AGENT_FAILED`, `PRIORITY_ASSIGNED`, `PRIORITY_UPGRADED`, `VULNERABILITY_DETECTED`, `VULN_LATE_DETECTION`, `LEGAL_THREAT_FLAGGED`, `DEADLINE_ALERT_RAISED`, `SOURCE_QUERIED`, `REDRESS_CALCULATED`, `GATE_EVALUATED`, `STP_APPROVED`, `HITL_QUEUED`, `REVIEW_OPENED`, `REDRESS_OVERRIDDEN`, `LETTER_EDITED`, `HUMAN_APPROVED`, `RETRIAGE_REQUESTED`, `ESCALATED`, `DISPATCHED`, `DISPATCH_FAILED`, `NOTIFICATION_SENT`.

## 4. Mock source fixture shapes

Option A (field lists). All fixtures are deterministic by `customer_id` and `account_id`.

**T24 `GET /accounts`** (query: `customer_id`): returns `accounts[]` of {`account_id`, `customer_id`, `product` (e.g. current account, savings, mortgage, credit card), `balance`, `currency`, `overdraft_limit`, `overdraft_status` (`NONE`, `IN_OVERDRAFT`, `OVER_LIMIT`), `opened_at`}.
**T24 `GET /transactions`** (query: `account_id`, `from`, `to`, 90-day window): returns `transactions[]` of {`txn_id`, `account_id`, `posted_at`, `amount` (negative = debit), `type` (`FEE`, `CARD`, `ATM`, `TRANSFER`, `INTEREST`, `REFUND`), `description`, `fee_ledger_ref?`}, plus `window_limited`.
**CAMS `GET /cards`** (query: `customer_id`): returns `cards[]` of {`card_id`, `customer_id`, `status`, `authorisations[]` {`auth_id`, `merchant_id`, `merchant_name`, `amount`, `authorised_at`, `status`}, `atm_logs[]` {`log_id`, `atm_id`, `requested_amount`, `dispensed_amount`, `occurred_at`, `fault_code?`}, `chargebacks[]` {`chargeback_id`, `merchant_id`, `amount`, `status`, `opened_at`}}.
**Salesforce FSC `GET /customers`** (query: `customer_id`): returns {`customer_id`, `kyc_tier`, `tier`, `vulnerability_flags[]` (MarkerId), `prior_cases[]` {`case_id`, `received_at`, `issue_category`, `outcome`}, `interaction_logs[]` {`interaction_id`, `channel`, `occurred_at`, `summary`}, `preferred_channel`}.
**Verint `GET /transcripts`** (query: `transcript_ref` or `customer_id`): returns {`transcript_ref`, `customer_id`, `call_started_at`, `duration_s`, `speech_to_text` (str), `asr_confidence` (0–1), `recording_ref`}. Endpoint is user-decided; no source API exists.

### Fixture variety requirements (prose)

The 300 synthetic complaints must cover: category mix 84 / 66 / 54 / 45 / 30 / 21 in the order of the IssueCategory enum, channel mix 102 / 66 / 63 / 42 / 27 in the order of the Channel enum (both follow the source percentages); about 14% vulnerable (42 cases) with every one of the 13 markers appearing at least twice and at least 5 cases with multiple markers, including markers that are only in the CRM flags and not in the complaint text; each tier (Standard, Premier, Wealth, SME) represented; at least 20 repeat complaints within 90 days; at least 15 legal-threat cases; at least 15 cases with fewer than 48 hours to the 56-day deadline and 3 already breached; redress values spanning £0, exactly £150.00 and £150.01, £50.00 and £50.01, £250.00 and £250.01, £1,000.00 and £1,000.01; at least 12 cases with injected source faults (T24, CAMS, CRM and Verint each at least 2, plus 4 with multiple faults); at least 10 cases where the 90-day T24 window truncates evidence; at least 20 cases involving the three high-risk merchant IDs; at least 60 clean STP-eligible cases `[inferred]`; the three gold-standard precedent cases reproduced verbatim with fixed ids (`PREC-2025-0412`, `PREC-2025-1189`, `PREC-2026-0094`). Seasonal mix is not modelled. Names and ids are synthetic.

### Ground truth (kept apart from application tables)

Per complaint: `issue_category`, `priority`, `vulnerability_markers[]`, `legal_threat`, `deadline_alert`, `expected_total_redress`, `expected_route`, `expected_required_authority`, `expected_outcome`. Agents and the Workbench have no read path to it. The evaluation suite reports a confusion matrix for route and authority and the gate metrics in the brief.

## 5. Workbench UI data contracts

Surface: Next.js 15 with Carbon Design System, user-decided. Field names refer to the entities above.

### KPI cards (`GET` summary; refresh every 10 s `[inferred]`)

| Card | Definition |
|---|---|
| Total Active Cases | Count of cases not in `DISPATCHED`, `ESCALATED` or `PIPELINE_FAILED` |
| In-Flight Pipeline | Cases currently being processed by an agent or orchestrator (see state model) |
| P1 Breach Risk | Count of open P1 cases where less than 25% of the 4-hour window remains `[inferred]`, plus overdue cases, shown as two numbers |
| Avg Redress Payout | Mean `total_redress` over decided cases (STP or human approved), upheld cases only `[inferred]`; shows the count |
| STP Rate % | `STP` routed cases ÷ all cases that reached `GATE_EVALUATED`, over the filtered period |

### Screen: Complaint table

- **Data consumed:** `complaint_id`, `received_at`, `channel`, `issue_category`, `priority`, `status`, `sentiment_label`, `vulnerability_markers` (shown as a flag), `total_redress`, `route`, `required_authority`, `sla_due_at` (remaining time), `composite_confidence`, deadline and legal flags.
- **Filters:** `status`, `priority` (P1/P2/P3), `channel`, `sentiment_label`, vulnerability flag (yes/no, and by FCA driver), plus free text on id `[inferred]`.
- **Actions:** open case; sort; paginate server-side (300 rows seeded, designed to scale).

### Screen: Case detail

Tabs: **Agent Execution Monitor**, **Evidence**, **Policy and redress**, **Letter**, **Audit Trail**, **Human Validation Panel**.

- **Agent Execution Monitor:** per agent (AGT-01 to AGT-04, ORC-01): `status` (`PENDING`, `RUNNING`, `DONE`, `FAILED`), `latency_ms`, `confidence` (the agent's component score), model id, retry count, and the running total against 120 s. It also shows the composite confidence with its four weighted components and the gate conditions G1–G8 each marked pass or fail.
- **Evidence:** `evidence_records` grouped by source with `source_status`, `evidence_completeness`, and links from statements to record references.
- **Policy and redress:** `disp_rule`, `outcome`, `outcome_rationale`, `precedent_matches` (synthetic precedents labelled), the redress breakdown, `required_authority`.
- **Audit Trail viewer:** ordered events with `seq`, `event_type`, actor, time, payload, hash status from the `verify` operation; filter by event type; export.
- **Human Validation Panel actions:**
  - **Approve & Dispatch** → BR-10; visible to roles at or above `required_authority`.
  - **Request Agent Re-triage** → requires a reviewer note passed as `retriage_hint`.
  - **Escalate to Investigations** → requires a reason note.
  - **Interactive Redress Override** → new `di_band`, `direct_loss` and optional interest or adjustment line with a mandatory justification note; shows the resulting `required_authority` before submit.
  - **Inline Letter Editor** → edits `letter.body`; shows live BR-09 checklist results.

### Safety guardrails (auto-triggered banners and queue flags)

| Guardrail | Trigger | UI effect |
|---|---|---|
| Vulnerable customer | Any marker in `vulnerability_markers` (BR-07) | Persistent banner naming the FCA driver, P1 clock, STP-blocked notice, specialist queue flag. Never shown in customer-facing text |
| Legal threat | `legal_threat` true | Banner, P1, required authority `INTERNAL_OMBUDSMAN`, approve buttons hidden to lower roles |
| FCA deadline < 48h | `deadline_alert` true | Banner with remaining time countdown; breach state if past due |

A dismissal control does not exist for any guardrail. They clear only when the underlying condition is removed by a permitted action (for example, a deadline cannot be cleared; it can only be resolved by dispatch).

### Role simulation

A role selector sets the signed-in role (`ANALYST`, `TEAM_LEAD`, `MANAGER`, `INTERNAL_OMBUDSMAN`). The backend validates the role claim on every state-changing call. Reviewer ids are synthetic.

## 6. Pipeline API contract (summary)

Intake endpoint accepts: `customer_id`, `channel`, `raw_text`, optional `transcript_ref`, optional `received_at` (defaults to the pipeline clock). It returns `complaint_id` immediately and runs the pipeline asynchronously. A status endpoint returns state, the agent timeline and the `GateDecision`. A batch runner processes seeded complaints. Authentication uses the development role claims. Endpoint paths and HTTP details are the coding agent's choice.

## 7. Latency measurement contract

Per-agent `latency_ms` and the pipeline total are recorded as audit event fields. The pipeline timer starts at `COMPLAINT_RECEIVED` and stops at `GATE_EVALUATED` plus dispatch completion for STP, or at `HITL_QUEUED` for HITL. Reviewer dwell time is never counted (user-decided definition).
