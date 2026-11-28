# Data Model: Clearview Complaints Swarm — Vertical Slice

Canonical names come verbatim from `process-studio/data-contracts.md` (constitution IV). This file adds storage types,
relationships, validation and state rules. Money is `NUMERIC(12,2)` in the database and integer pence (`bigint`) in
domain code. Confidence values are `NUMERIC(5,4)` in the database and integer ten-thousandths in domain code.
Timestamps are `timestamptz` (UTC).

## Enums (single source: `packages/shared/src/domain/enums.ts`, generated into Prisma, zod and OpenAPI)

`Channel`, `CustomerTier`, `IssueCategory`, `Priority`, `Sentiment`, `Source`, `SourceStatus`, `DispRule`, `Outcome`,
`DiBand`, `Authority`, `ApprovalBasis`, `Route`, `LetterType`, `MarkerId` (`VULN-01`..`VULN-13`), `FcaDriver`,
`GateReason`, `CaseStatus` (the 14 states below), `AuditEventType` (24 types), `ReviewStatus`
(`PENDING`, `IN_REVIEW`, `APPROVED`, `ESCALATED`, `RETRIAGE_REQUESTED`), `MarkerSource` (`TRIAGE`, `CRM`, `REVIEWER`),
`ActorType` (`AGENT`, `ORCHESTRATOR`, `SYSTEM`, `USER`), `QueryName` (MCP-T01 allow-list).
Values are exactly those in data-contracts §1 and §3.

Marker-to-driver map (BR-07): VULN-01..04 `HEALTH`; 05..08 `LIFE_EVENTS`; 09..10 `RESILIENCE`; 11..13 `CAPABILITY`.

## Entities

### Complaint (`complaints`)
| Field | Type | Rules |
|---|---|---|
| `complaint_id` | text PK | seeded ids match `^CMP-(\d{6}|GOLD-\d{4})$` (`CMP-<6 digits>` for generated cases, `CMP-GOLD-<4 digits>` for the three gold cases, e.g. `CMP-GOLD-0412`); UUID-based for intake. A seed unit test asserts the regex for every seeded row |
| `customer_id` | text FK customers | required |
| `channel` | Channel | required |
| `received_at` | timestamptz | required; defaults to clock `now()` |
| `raw_text` | text | required; 1..10000 chars; never logged |
| `transcript_ref` | text? | only meaningful for `CALL_CENTRE` |
| `issue_category`, `intent_summary` (<=280), `sentiment_score` (-1..1) | nullable until triage | |
| `sentiment_label` | Sentiment? | derived only from `sentiment_score`: `NEGATIVE` when score <= -0.25, `POSITIVE` when score >= 0.25, otherwise `NEUTRAL` (-0.24..0.24 at two-decimal precision). Never set by a model |
| `priority` | Priority? | upgrade-only: a DB check and a domain function reject downgrades |
| `p1_triggers` | text[] | each element one of `VULNERABILITY`, `DEADLINE_UNDER_48H`, `LEGAL_THREAT`, `HARDSHIP_LOCKOUT` (DB check on element values); every trigger present is recorded; non-empty implies `priority = P1` |
| `sla_due_at`, `src_due_at`, `fca_final_response_due_at` | timestamptz? | recomputed from `received_at` on priority upgrade |
| `deadline_alert`, `legal_threat`, `hardship_lockout`, `repeat_within_90d` | boolean | default false |
| `vulnerability_markers` | child table `complaint_markers` | `(complaint_id, marker_id, confidence NUMERIC(5,4), source)`; `marker_id` in `VULN-01`..`VULN-13`, `source` in `TRIAGE`, `CRM`, `REVIEWER`; unique `(complaint_id, marker_id, source)`; applied only when confidence >= 0.50, 0.30-0.49 stored as possible; INSERT only, no update or delete path |
| `status` | CaseStatus | transitions enforced by the state machine |
| `route` | Route? | set only by the orchestrator gate function |
| `gate_reasons` | GateReason[] | each element a `GateReason` enum value; DB check: empty if and only if `route = STP`; set only by the gate function and never cleared by a reviewer action |
| `composite_confidence`, `total_redress`, `required_authority`, `approval_basis` | nullable | set by domain functions only |
| `retriage_count` | int | 0..2; third request is refused |
| `created_at`, `updated_at` | timestamptz | |

Relationships: one `Customer`; many `EvidenceRecord`, `PolicyAssessment` (latest wins, history kept), `RedressDecision`,
`HumanReview`, `Letter`, `AuditLog`.

### Customer (`customers`)
`customer_id` PK, `tier`, `display_name` (synthetic), `kyc_tier`, `preferred_channel`, `crm_vulnerability_flags` (MarkerId[]),
`prior_complaint_ids` (text[]), `account_ids` (text[]).

### EvidenceRecord (`evidence_records`)
`evidence_id` PK, `complaint_id` FK, `source` (Source), `status` (SourceStatus), `queried_at`, `latency_ms`,
`reference` (stable id, unique per `(complaint_id, source, reference)`), `amount?`, `posted_at?`, `description`,
`window_limited`, `raw` (jsonb, source payload kept for audit).
Rule: only records with a non-null `reference` can feed `direct_loss` (FR-012).

### PolicyAssessment (`policy_assessments`)
`assessment_id` PK, `complaint_id` FK, `disp_rule`, `outcome`, `outcome_rationale` (must cite evidence ids; validated),
`precedent_matches` (jsonb array of `{precedent_id, similarity, synthetic}`), `rule_match_score`, `policy_confidence`,
`model_id`, `index_version`, `created_at`.

### RedressDecision (`redress_decisions`)
`decision_id` PK, `complaint_id` FK, `direct_loss`, `di_band`, `di_amount`, `deprivation_days`, `interest_amount`,
`total_redress`, `required_authority`, `approval_basis?`, `approved_by?`, `override_of?` (self FK), `override_note?`, `created_at`.
Rules: `di_amount` must equal the band amount; `total_redress = direct_loss + di_amount + interest_amount`
(DB check); `override_note` length >= 20 when `override_of` is set. A reviewer adjustment is a new row that sets
`override_of`, changes `direct_loss`, `di_band` or `interest_amount`, and carries the mandatory `override_note`; there is
no separate free-form adjustment column. The prior row is kept.

### HumanReview (`human_reviews`)
`review_id` PK, `complaint_id` FK, `queue_level` (Authority), `priority`, `reasons` (GateReason[]), `status`,
`assigned_role?`, `reviewer_id?`, `action?`, `justification_note?`, `opened_at`, `closed_at?`, `sla_due_at`.

### ReviewAction (`review_actions`, added)
Append-only log of reviewer operations: `action_id`, `review_id`, `action_type` (`APPROVE`, `OVERRIDE`, `EDIT_LETTER`,
`RETRIAGE`, `ESCALATE`, `REFUSED`), `actor_role`, `reviewer_id`, `note?`, `created_at`. Refusals are stored too (US3 scenario 1).

### Letter (`letters`, added)
`letter_id`, `complaint_id` FK, `version` (unique with `complaint_id`), `letter_type`, `subject`, `body`,
`author` (`AGT-04` or reviewer id), `compliance_checks` (jsonb `[{check_id, passed, detail}]`), `draft_compliance_score`, `created_at`.
Rule: a new row per edit; rows are never updated.

### Notification (`notifications`, added)
`notification_id`, `complaint_id`, `template`, `channel`, `recipient_ref`, `letter_id?`, `idempotency_key` (UNIQUE),
`status`, `simulated` (boolean, DB check `simulated = true`: no real delivery in this build), `sent_at`.

### AuditLog (`audit_logs`)
`event_id` PK, `complaint_id`, `seq` (>=1), `event_type`, `actor_type`, `actor_id`, `actor_role?`, `payload` (jsonb),
`occurred_at`, `prev_hash`, `hash`.
Constraints: `UNIQUE (complaint_id, seq)`; `seq = previous seq + 1` enforced inside the append transaction under an
advisory lock; first event has `prev_hash = '0' * 64`; `hash = SHA-256(canonical_json(event body without hash) || prev_hash)`;
UPDATE, DELETE and TRUNCATE blocked by trigger and by grants. `payload` must not contain `raw_text` (checked by the
append function).

### Precedent (`precedents`, added)
`precedent_id`, `title`, `disp_rule`, `issue_category`, `outcome`, `facts`, `direct_loss`, `di_band`, `total_redress`,
`vulnerability_markers`, `synthetic` (boolean, DB check `synthetic = true` in this build), `source_doc`. The three gold ids are fixed, and the gold complaints are seeded as `CMP-GOLD-0412`, `CMP-GOLD-1189` and `CMP-GOLD-0094`.

### GroundTruth (schema `ground_truth`, table `expected`)
`complaint_id`, `issue_category`, `priority`, `vulnerability_markers`, `legal_threat`, `deadline_alert`,
`expected_total_redress`, `expected_route`, `expected_required_authority`, `expected_outcome`. Only role `eval_ro` can read it.

### GateDecision (computed, stored as JSON in `GATE_EVALUATED` audit payload)
`route`, `gate_reasons`, `components` {`triage_confidence`, `evidence_completeness`, `policy_confidence`,
`draft_compliance_score`}, `composite_confidence`, `total_redress`, `evaluated_at`, plus per-condition results G1..G8.

## Case state machine (`packages/shared/src/domain/state-machine.ts`)

States: `RECEIVED`, `TRIAGED`, `EVIDENCED`, `POLICY_ASSESSED`, `DRAFTED`, `GATE_EVALUATED`, `STP_APPROVED`,
`HITL_PENDING`, `IN_REVIEW`, `HUMAN_APPROVED`, `DISPATCHED`, `RETRIAGE_REQUESTED`, `ESCALATED`, `PIPELINE_FAILED`.
Allowed transitions are exactly the table in data-contracts §3; any other transition throws and writes no state.
Terminal: `DISPATCHED`, `ESCALATED`, `PIPELINE_FAILED`. In-flight (KPI): `RECEIVED`..`GATE_EVALUATED` plus `RETRIAGE_REQUESTED`.

## Domain function signatures (no I/O; all pure)

| Function | Inputs | Output |
|---|---|---|
| `assignPriority` | triggers, issue category, prior priority | `{priority, p1_triggers}` (never lower than prior) |
| `computeClocks` | `received_at`, holiday list | `sla_due_at`, `src_due_at`, `fca_final_response_due_at` |
| `deadlineStatus` | `fca_final_response_due_at`, `as_of` | `OK`, `ALERT`, `BREACHED` |
| `calculateRedress` | direct loss items, di band, deprivation days | decimal parts and total (pence, half-up) |
| `requiredAuthority` | total, legal_threat, vulnerable | Authority |
| `compositeConfidence` | four components | ten-thousandths (half-up) |
| `evaluateGate` | components, redress, flags, outcome, failures, checklist | `GateDecision` |
| `runLetterChecklist` | letter, decision, case facts | checks, score, mandatory-failure flag |
| `canApprove` | actor role, required authority, basis | boolean plus refusal reason |
| `chainHash` | event body, prev_hash | hex |

## Validation summary (maps to spec)

| Rule | Spec |
|---|---|
| Priority never lowered | FR-008, US2 sc.7 |
| Marker confidence >= 0.50 applies; 0.30-0.49 stored as `possible` only | FR-006 |
| Loss counts only with a reference | FR-012 |
| Redress arithmetic and D&I bands | FR-014 |
| Authority matrix with legal-threat and vulnerable adjustments | FR-015 |
| Composite formula, missing component = 0 | FR-019 |
| G1..G8 all required for STP | FR-020 |
| Override note >= 20 chars; cannot clear gate reasons | FR-025 |
| Re-triage max 2 | FR-027 |
| Notification idempotency key `complaint_id + letter_id + version` | FR-022 |
| Audit chain integrity and gaplessness | FR-029..FR-031 |
