# Agent Register — Clearview Complaints Swarm

All four agents and the orchestrator are in scope with status **build**. The source gives each agent a one-line role and no I/O schema, so every field below is `[synthesized]` and may be refined; the canonical field names are the ones in the data contracts. "LLM" means a model-backed step. "DET" means deterministic code that the model cannot override.

## Register

| ID | Name | Status | Type | Model (inferred assignment) | Time budget (inferred) |
|---|---|---|---|---|---|
| AGT-01 | Triage Agent | build | LLM proposes, DET assigns priority and clocks | gemini-3.7-flash (fast tier, user-decided) | 20 s |
| AGT-02 | Evidence Agent | build | DET queries in parallel, LLM summarises | gemini-3.7-flash (fast tier, user-decided) | 30 s |
| AGT-03 | Policy Agent | build | LLM matches rule and proposes outcome, DET calculates redress and gate inputs | claude-sonnet-5-5 (strong tier, user-decided) | 30 s |
| AGT-04 | Draft Agent | build | LLM drafts, DET runs compliance checklist | claude-sonnet-5-5 (strong tier, user-decided) | 30 s |
| ORC-01 | Pipeline Orchestrator | build | DET | none | 10 s overhead |

Total budget 120 s `[inferred]` split, matching the user-decided target of under 2 minutes. Each agent has a hard timeout equal to its budget plus one retry only if time remains. A timeout or failure ends the pipeline early with route `HITL`, reason `AGENT_FAILURE`.

## AGT-01 Triage Agent

**Responsibility (source-stated):** extract intent, assign P1/P2/P3 SLA, score sentiment, apply channel weighting, screen the 13 vulnerability markers.

**Why it matters for the slice:** it fixes priority and clocks and is the first line of the vulnerability hard-stop. The 40% As-Is mis-routing figure is the reason issue category and priority accuracy are evaluated against ground truth.

**Inputs**

| Field | Type | Description |
|---|---|---|
| `complaint_id` | str | Case id |
| `customer_id` | str | Synthetic customer id |
| `channel` | enum Channel | Intake channel |
| `received_at` | datetime | Receipt timestamp, start of all clocks |
| `raw_text` | str | Complaint text |
| `transcript_ref` | Optional[str] | Verint transcript id when the channel is call centre |
| `as_of` | datetime | Pipeline clock value |
| `retriage_hint` | Optional[str] | Reviewer note when re-triage was requested |

**Outputs**

| Field | Type | Description |
|---|---|---|
| `issue_category` | enum IssueCategory | One of six source categories |
| `intent_summary` | str | At most 280 characters `[inferred]` |
| `intent_confidence` | float 0–1 | |
| `sentiment_score` | float −1 to 1 | |
| `sentiment_label` | enum Sentiment | Derived from the score bands in data contracts |
| `channel_weight` | float | Recorded for transparency; see open question below |
| `vulnerability_markers` | [{`marker_id`, `confidence`, `evidence_snippet`}] | Markers with confidence ≥ 0.50 `[inferred]` |
| `possible_markers` | [{`marker_id`, `confidence`}] | Confidence 0.30–0.49 `[inferred]`; shown to reviewers, never blocks |
| `vulnerability_screen_confidence` | float 0–1 | Agent's confidence that the screen was complete |
| `legal_threat` | bool | See BR-05 for signals |
| `hardship_lockout` | bool | Active fraud or account lockout causing immediate hardship |
| `repeat_within_90d` | bool | From prior complaints on the same customer within 90 days |
| `priority` | enum Priority | DET result of BR-01 |
| `p1_triggers` | [enum] | Which BR-01 triggers fired |
| `sla_due_at`, `src_due_at`, `fca_final_response_due_at` | datetime | DET clocks from BR-01 and BR-02 |
| `deadline_alert` | bool | Fewer than 48 hours remain to the 56-day limit |
| `triage_confidence` | float 0–1 | `min(intent_confidence, vulnerability_screen_confidence)` `[inferred]` |

**Tools:** MCP-T01 (customer prior complaints in Postgres), INT-03 customer tier and CRM flags may be read through MCP-T01, INT-04 transcript.

**Open question (channel weighting):** the source says Triage "applies channel weighting" but defines no weights. Default: `channel_weight` is recorded as a sentiment-reliability coefficient (1.0 for all channels, 0.9 for social media `[inferred]`), and it must never change priority, vulnerability outcome or STP eligibility.

**Handoff:** hands the full output to AGT-02. A reviewer-requested re-triage re-runs this agent with `retriage_hint`.

## AGT-02 Evidence Agent

**Responsibility (source-stated):** query Temenos T24, FIS CAMS, Salesforce FSC and Verint IVR, recording source availability.

**Why it matters:** this removes the As-Is manual lookup across four systems. Source availability recording feeds `evidence_completeness` and so the STP decision.

**Inputs:** the AGT-01 output plus `customer_id` and `as_of`.

**Outputs**

| Field | Type | Description |
|---|---|---|
| `evidence_records` | [EvidenceRecord] | One per source queried; shape in data contracts |
| `source_status` | {source: enum SourceStatus} | `AVAILABLE`, `EMPTY`, `UNAVAILABLE`, `NOT_REQUIRED` |
| `required_sources` | [enum Source] | From the matrix in BR-08 |
| `evidence_completeness` | float 0–1 | See BR-08 |
| `loss_candidates` | [{`source`, `reference`, `amount`, `posted_at`, `description`}] | Candidate verified direct losses with traceable references |
| `deprived_of_funds` | bool | Drives statutory interest |
| `deprivation_days` | int | Days of deprivation, 0 when not applicable |
| `crm_vulnerability_flags` | [marker_id] | From Salesforce FSC |
| `late_vulnerability_detected` | bool | CRM flag or transcript marker not found by Triage |
| `high_risk_merchant_seen` | bool | Informational only; the cluster feature is deferred |
| `evidence_summary` | str | Source-referenced summary for the reviewer; every statement cites an evidence record |

**Tools:** MCP-T01 for Postgres and the T24 mock; INT-02, INT-03, INT-04 mocks as REST calls (may be exposed through the same executor). Source queries run in parallel `[inferred]`.

**Failure behaviour:** an unavailable source is recorded, not retried beyond one attempt, and never fails the agent. Late vulnerability applies the hard-stop (BR-04).

## AGT-03 Policy Agent

**Responsibility (source-stated):** match FCA DISP rules, calculate redress, check precedents, evaluate STP versus HITL gates.

**Why it matters:** it carries the redress amount that decides STP versus HITL and the approval authority. The gate is computed by deterministic rules from this agent's output; the model never sets `route`.

**Inputs:** AGT-01 and AGT-02 outputs; precedent matches from MCP-T02.

**Outputs**

| Field | Type | Description |
|---|---|---|
| `disp_rule` | enum DispRule | `DISP_1_4`, `DISP_1_5`, `DISP_1_6` |
| `outcome` | enum Outcome | `UPHELD`, `PARTIALLY_UPHELD`, `NOT_UPHELD` |
| `outcome_rationale` | str | Must cite evidence record ids |
| `precedent_matches` | [{`precedent_id`, `similarity`, `synthetic`}] | From MCP-T02 |
| `direct_loss` | decimal(£) | Sum of verified loss candidates the agent accepts |
| `di_band` | enum DiBand | `NONE` £0, `MINOR` £25, `MODERATE` £200, `SEVERE` £500, with rationale |
| `interest_amount` | decimal(£) | DET per BR-03 |
| `total_redress` | decimal(£) | DET per BR-03 |
| `required_authority` | enum Authority | DET per BR-05 |
| `priority_after_policy` | enum Priority | May upgrade, never downgrade (BR-01) |
| `rule_match_score` | float 0–1 | Agent's score before the precedent cap |
| `policy_confidence` | float 0–1 | After the BR-08 cap |
| `preliminary_gate` | GateDecision | DET evaluation without the draft term |

**Tools:** MCP-T02 hybrid query for DISP rules and precedents; MCP-T01 for writes via the orchestrator persistence layer.

**Handoff:** AGT-04 receives the redress decision unchanged. AGT-04 must not alter amounts.

## AGT-04 Draft Agent

**Responsibility (source-stated):** write the customer resolution letter (SRC or Final Response), package redress, build the audit trail, trigger dispatch or HITL review.

**Why it matters:** it produces the letter reviewers edit and the compliance score that is 20% of composite confidence. Dispatch itself is executed by ORC-01 after the final gate, because the gate needs the draft score (`inferred` split of the source's "triggers dispatch").

**Inputs:** all prior outputs, brand voice rules, letter type decision input `as_of` versus `src_due_at`.

**Outputs**

| Field | Type | Description |
|---|---|---|
| `letter` | {`letter_id`, `letter_type`, `subject`, `body`, `version`} | `letter_type` is `SRC` or `FINAL_RESPONSE` |
| `compliance_checks` | [{`check_id`, `passed`, `detail`}] | Checklist BR-09, run as deterministic code over the draft |
| `draft_compliance_score` | float 0–1 | Share of mandatory checks passed |
| `audit_pack_ref` | str | Reference to the case audit export for the reviewer |
| `recommended_route` | enum Route | Informational. ORC-01 decides |

**Tools:** MCP-T02 (letter language, approved phrases), MCP-T04 (audit pack events).

**Constraints:** voice is empathic, legally precise, non-defensive. Letters for vulnerable cases must use plain language and must not rely on digital-only instructions when VULN-12 is flagged. Letter type: `SRC` when dispatch is expected on or before `src_due_at`, otherwise `FINAL_RESPONSE`. ORC-01 re-evaluates at dispatch time and requests a redraft if the type is no longer valid (`inferred`).

## ORC-01 Pipeline Orchestrator (deterministic)

**Responsibility:** sequence AGT-01 to AGT-04; own the clock; enforce timeouts and retry; persist outputs; evaluate the final gate (BR-04) with the real `draft_compliance_score`; execute STP dispatch through MCP-T03; create HITL review rows; write audit events through MCP-T04 for each transition; handle reviewer actions (re-triage, escalate, approve).

**Not an LLM.** It has no discretion on safety rules. Any rule in the business rules file that says "DET" lives here or in code it calls.

## Dependency summary for downstream planning

- AGT-02 needs the mock APIs and seed keys before it can be demonstrated.
- AGT-03 needs MCP-T02 with the gold precedents and BR-03 arithmetic.
- AGT-04 needs the compliance checklist and approved letter language.
- The first independently demonstrable slice is: seeded complaint → Triage → Evidence → Policy → gate with audit events, using recorded model responses. The Draft step, dispatch and Workbench follow.

## Deferred agents (explanatory only)

Standalone deadline monitoring and systemic-risk monitoring agents exist in the process analysis but are `deferred`. Their needed outputs (clocks, deadline alert, informational merchant flag) are produced by AGT-01, AGT-02 and ORC-01.
