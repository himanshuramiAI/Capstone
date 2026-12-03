# Business Rules — Clearview Complaints Swarm

Rules marked **DET** are deterministic code and must not be delegated to a model. IDs `BR-xx` are stable. Values are `source-stated` unless marked `[inferred]` or `user-decided`. Money uses exact decimal arithmetic in pounds sterling, rounded half-up to pence. Never use binary floating point for redress.

## BR-01 Priority and SLA assignment (DET)

Priority is the highest tier triggered. Priority may be upgraded in later steps and never downgraded.

| Tier | SLA | Triggers |
|---|---|---|
| P1 Urgent | 4 hours | Any vulnerability marker (BR-07); FCA 56-day deadline with under 48 hours left (BR-02); legal threat; active fraud or account lockout causing immediate hardship |
| P2 High | 24 hours | Unauthorised transaction; ATM cash dispense failure; estimated or final redress above £150.00; repeat complaint within 90 days |
| P3 Normal | 72 hours | Standard fee dispute; minor service delay; routine account switching query; default when nothing else fires `[inferred]` |

- `sla_due_at = received_at + 4h / 24h / 72h` of elapsed (calendar) time `[inferred]`. Priority upgrades recompute `sla_due_at` from `received_at`, so an upgraded case may already be overdue; that is intended and is shown as breach risk.
- Default tier by issue category when no other trigger fires `[inferred]`: duplicate charges and wrong fees → P3; ATM and payment failures → P2 when the matter is a cash dispense failure, otherwise P3; unauthorised transactions → P2; mortgage and loan disputes → P3; account closure and switching → P3; data and privacy → P3.
- `p1_triggers` lists every trigger that fired (`VULNERABILITY`, `DEADLINE_UNDER_48H`, `LEGAL_THREAT`, `HARDSHIP_LOCKOUT`).
- Seasonal volume (+40% in December and January) does not change tiers.

## BR-02 Regulatory clocks and deadline alert (DET)

| Clock | Rule |
|---|---|
| `src_due_at` | Close of business on the 3rd business day after receipt (DISP 1.5.1R / 1.5.4R). Close of business is 17:30 Europe/London `[inferred]`. Business days are Monday to Friday excluding England and Wales bank holidays from the fixture calendar `[inferred]` |
| `fca_final_response_due_at` | `received_at` + 56 calendar days (DISP 1.6.2R). A holding response also meets the limit, but holding-response issuance is deferred |
| `deadline_alert` | True when `fca_final_response_due_at − as_of` is under 48 hours and still positive. At zero or less the status is `DEADLINE_BREACHED`, shown as an alert and treated the same for gating |
| Re-evaluation | At intake, after each agent step, at final gate, on every Workbench read of a case, and by a 5-minute sweep over open cases `[inferred]` |

An alert raises priority to P1 (BR-01), blocks STP (BR-04), shows the "FCA deadline < 48h" guardrail, and queues a `DEADLINE_ALERT` notification to the reviewer role. FOS referral rights: 6-month statutory referral window following Final Response or after 8 weeks; letters must state this (BR-09).

## BR-03 Redress calculation (DET)

`total_redress = direct_loss + di_amount + interest_amount`

| Component | Rule |
|---|---|
| `direct_loss` | Sum of verified direct financial loss amounts, each traceable to an evidence record reference. A loss without a reference is not counted |
| `di_amount` | D&I band: `NONE` £0, `MINOR` £25, `MODERATE` £200, `SEVERE` £500. The Policy agent proposes the band with a rationale. Only these four amounts are valid |
| `interest_amount` | 8% per annum simple interest on `direct_loss` where the customer was deprived of funds: `direct_loss × 0.08 × deprivation_days / 365`. The 365-day year and the rule that D&I earns no interest are `[inferred]`. Zero when not deprived of funds |

Gold-standard vectors, which must reproduce exactly:

| Precedent | Facts | Direct loss | D&I | Interest | Total | Route / approver |
|---|---|---|---|---|---|---|
| `PREC-2025-0412` Duplicate Overdraft Fee (DISP 1.5, SRC) | £35 duplicate fee refunded, non-vulnerable | £35.00 | £25 Minor | £0.00 | **£60.00** | STP eligible at composite ≥ 0.90 → `SYSTEM_STP_AUTO` |
| `PREC-2025-1189` ATM Cash Non-Dispense (DISP 1.4) | £200 not dispensed | £200.00 | £200 Moderate | £0.00 | **£400.00** | HITL (above £150); Manager authority (above £250) |
| `PREC-2026-0094` Bereaved Customer Fee Waiver | VULN-05; £45 charges refunded | £45.00 | £200 Moderate | £0.00 | **£245.00** | P1 (4h); hard-stop; HITL; Team Lead approves (limit £250) |

The test fixtures built for the three vectors assume zero interest because the source states totals that contain none.

## BR-04 STP gate and final route (DET) — user-decided

`route = STP` only when **all** conditions hold. Otherwise `route = HITL`, and every failed condition is recorded in `gate_reasons`.

| ID | Condition | Failing reason code |
|---|---|---|
| G1 | `composite_confidence ≥ 0.90` | `LOW_CONFIDENCE` |
| G2 | `total_redress ≤ £150.00` (£150.01 and above is mandatory HITL) | `REDRESS_OVER_150` |
| G3 | `vulnerability_markers` empty, including markers found later by Evidence | `VULNERABILITY` |
| G4 | No legal threat | `LEGAL_THREAT` |
| G5 | No deadline alert and not breached | `DEADLINE_ALERT` |
| G6 | `outcome = UPHELD` (not-upheld and partially-upheld go to a human; see NC-3, configurable) | `NOT_UPHELD_REVIEW` |
| G7 | No agent failure, timeout, audit failure or dispatch failure in the run | `AGENT_FAILURE`, `AUDIT_FAILURE`, `DISPATCH_FAILED` |
| G8 | Letter checklist has no mandatory failure (BR-09 C1, C3, C8) `[inferred]` | `LETTER_COMPLIANCE_FAIL` |

**Composite confidence (user-decided):**

`composite_confidence = 0.25 × triage_confidence + 0.25 × evidence_completeness + 0.30 × policy_confidence + 0.20 × draft_compliance_score`

Components come from AGT-01, AGT-02, AGT-03 and AGT-04 outputs. Weights sum to 1.00. Compute in exact decimals, round half-up to four places, then compare to 0.9000. Store the four components and the result. A missing component counts as 0.

Rules of precedence: G3, G4 and G5 are hard stops that no confidence or amount can override. The model never sets `route`. If STP passes, ORC-01 records approval basis `SYSTEM_STP_AUTO`, dispatches through MCP-T03 and logs `STP_APPROVED` then `DISPATCHED`. If HITL, ORC-01 creates a `human_reviews` row with reason codes and `required_authority`.

Boundary tests required: composite 0.8999 vs 0.9000; redress £150.00 vs £150.01; one marker among otherwise perfect scores; deadline remaining 47h59m vs 48h00m.

## BR-05 Delegated authority (DET) — user-decided amounts

Required authority is the highest level produced by these rules:

| Total redress | Level |
|---|---|
| £0.00 to £50.00 | `ANALYST` |
| £50.01 to £250.00 | `TEAM_LEAD` |
| £250.01 to £1,000.00 | `MANAGER` |
| Above £1,000.00 | `INTERNAL_OMBUDSMAN` |

Adjustments:
- **Legal threat** → `INTERNAL_OMBUDSMAN` regardless of amount (source-stated; default for NC-1).
- **Vulnerable case** → at least `TEAM_LEAD` (default for NC-2). The case is also P1 and flagged for specialist review.
- Systemic risk is escalated by a human using "Escalate to Investigations"; no automatic systemic detection (deferred).
- A reviewer may approve a case only when their role level is at or above `required_authority`. Level order: `ANALYST` < `TEAM_LEAD` < `MANAGER` < `INTERNAL_OMBUDSMAN`.
- `SYSTEM_STP_AUTO` is a system approval basis, not a role. It is valid only for cases that passed BR-04 and has no human reviewer.
- Authority is evaluated by the server on every approve or override. The UI hides buttons as a convenience but is not the control.

## BR-06 Outcome routing (DET) — NC-3 default

`NOT_UPHELD` and `PARTIALLY_UPHELD` outcomes route to HITL with reason `NOT_UPHELD_REVIEW`. A configuration switch may later permit STP for these outcomes. Rejection wording must never be auto-sent without that change.

## BR-07 Vulnerability taxonomy and hard-stop (DET effect, LLM detection) — user-decided

| Marker | Description | FCA FG21/1 driver |
|---|---|---|
| VULN-01 | Physical Disability or Chronic Illness | Health |
| VULN-02 | Mental Health Condition | Health |
| VULN-03 | Cognitive Impairment or Neurodivergence | Health |
| VULN-04 | Sensory Impairment (Visual or Hearing) | Health |
| VULN-05 | Recent Bereavement | Life Events |
| VULN-06 | Job Loss or Sudden Income Shock | Life Events |
| VULN-07 | Relationship Breakdown or Domestic Abuse | Life Events |
| VULN-08 | Caring Responsibilities | Life Events |
| VULN-09 | Severe Financial Distress or Over-Indebtedness | Resilience |
| VULN-10 | Low Savings Buffer or Emergency Shock | Resilience |
| VULN-11 | Low Financial Literacy or Confidence | Capability |
| VULN-12 | Digital Exclusion or Low Digital Capability | Capability |
| VULN-13 | Language or Literacy Barrier | Capability |

Effects of **any** detected marker:
1. Priority P1 (4h) at once; `p1_triggers` includes `VULNERABILITY`.
2. STP blocked (G3), whatever the confidence or amount.
3. Case flagged for specialist human review; required authority at least `TEAM_LEAD` (BR-05).
4. Workbench shows the "Vulnerable customer" guardrail; audit event `VULNERABILITY_DETECTED`.
5. Letter uses plain language, avoids internal codes, and follows VULN-specific adjustments in BR-09.

Detection sources: Triage (complaint text and transcript, markers with confidence ≥ 0.50 `[inferred]`), and CRM `vulnerability_flags` read by Evidence. A CRM flag or a transcript marker found after Triage applies the same effects as a **late detection** with audit event `VULN_LATE_DETECTION`. The "possible" band (0.30 to 0.49 `[inferred]`) is shown to reviewers and does not block. Markers cannot be removed by an agent or reviewer in this build (`deferred`); a reviewer may add one, which re-applies all effects.

Privacy: the letter and the audit payload must not print marker codes or the words "vulnerable customer" to the customer.

## BR-08 Evidence completeness and Policy confidence (DET calculation)

Required sources by `issue_category` `[inferred]`; the CRM is always required because it carries vulnerability flags:

| Issue category | Required sources |
|---|---|
| Duplicate charges and wrong fees | T24, CRM |
| ATM and payment failures | CAMS, T24, CRM |
| Unauthorised transactions | CAMS, T24, CRM |
| Mortgage and loan disputes | T24, CRM |
| Account closure and switching | T24, CRM |
| Data and privacy concerns | CRM |

Verint is required only when `channel` is call centre and `transcript_ref` is present; otherwise `NOT_REQUIRED`.

`evidence_completeness` = mean over required sources of: `AVAILABLE` 1.0, `EMPTY` 0.5, `UNAVAILABLE` 0.0 `[inferred]`. With no required sources it is 1.0. A T24 `EMPTY` caused only by the 90-day window counts 0.5 and is flagged `window_limited`.

`policy_confidence = min(rule_match_score, cap)` where `cap` is 1.00 if the best precedent has `combined_score ≥ 0.70` and an outcome matching the proposed outcome; 0.85 if no precedent reaches 0.70; 0.60 if the best precedent's outcome contradicts the proposed outcome. All three numbers are `[inferred]` and are the main calibration points for the 300-case suite. **"Best precedent" `[inferred]` (user decision, recorded in `docs/ai-governance-live-validation.md`):** the best-ranked retrieved precedent whose outcome agrees with the proposed outcome (`selectCapPrecedent`); only when no retrieved precedent agrees is the top-ranked one used, which is then a contradiction and caps at 0.60. Reason: with a live model the intent summary changes retrieval ranking, and a contradicting precedent that ranked first by a small margin capped clean cases at 0.60 and sent almost all of them to HITL. A lower-ranked agreeing precedent can now raise the cap; the amount limit, vulnerability, legal-threat and 0.9000 composite gates are unchanged.

## BR-09 Letter compliance checklist (DET over drafted text)

`draft_compliance_score = checks_passed / checks_total`. Checks apply to the current letter version, including reviewer edits.

| ID | Check |
|---|---|
| C1 | States FOS referral rights, including the 6-month window following Final Response or after 8 weeks (mandatory) |
| C2 | States the outcome clearly (upheld, partially, not upheld) |
| C3 | Redress breakdown in the letter equals the decision exactly: direct loss, D&I, interest, total (mandatory) |
| C4 | Letter type valid for timing: `SRC` only when dispatch is on or before `src_due_at`; otherwise `FINAL_RESPONSE` |
| C5 | Contains the complaint reference |
| C6 | No defensive or blame wording from the banned-phrase list in `LETTER_LANGUAGE` |
| C7 | Vulnerable cases: acknowledges circumstances sensitively, offers a choice of contact method, no digital-only instructions when VULN-12 is present, plain-language rule from `LETTER_LANGUAGE` |
| C8 | No internal codes, marker ids, confidence values or system names leaked (mandatory) |

SRC letters follow DISP 1.5; Final Response letters follow DISP 1.6.2R. Brand voice: empathic, legally precise, non-defensive. Redress amounts in the letter come from the decision and are never generated by the model.

## BR-10 Reviewer action rules (DET)

| Action | Rule |
|---|---|
| Approve and Dispatch | Requires role ≥ `required_authority` (BR-05). The letter must pass C1, C3 and C8 after any edit. Writes `human_reviews` decision, dispatches through MCP-T03, logs `HUMAN_APPROVED` and `DISPATCHED` |
| Interactive Redress Override | Any reviewer in the case's queue may propose a new amount. A justification note of at least 20 characters `[inferred]` is mandatory. The override recomputes `total_redress` display, `required_authority` and the letter breakdown. If the new required authority exceeds the actor's role, the case stays in HITL reassigned to that level. Override cannot clear a gate reason, and it cannot use amounts that do not break down into direct loss + valid D&I band + interest unless a free-form adjustment line is recorded with the note `[inferred]` |
| Inline Letter Editor | Saving creates a new `letter.version` and re-runs BR-09. Edits are audited with a text diff |
| Request Agent Re-triage | Re-runs the pipeline from AGT-01 with `retriage_hint`. At most two re-triages per case `[inferred]`; a third request must escalate |
| Escalate to Investigations | Terminal hand-off state `ESCALATED` with reason note. No investigation workflow is built |
| Reviewer in a HITL case | Can never turn a blocked STP case into `SYSTEM_STP_AUTO`. Human approval basis is the reviewer's role |

## BR-11 Audit rules (DET)

- Every agent step start and end, every gate evaluation, every priority change, every guardrail trigger, every reviewer action, every dispatch and every deadline alert writes one event through MCP-T04 before the next step starts.
- Events carry the model identifier and `index_version` where used, so decisions are reproducible.
- No update or delete path exists. Chain verification must pass for all 300 seeded cases in the suite.
- The audit pack (DISP 1.4.1R explainability) for a case is the ordered event list plus evidence references. Every outcome statement cites evidence record ids.

## BR-12 Rule definitions still missing (open-question)

| Item | Current default |
|---|---|
| Real SRC and Final Response letter templates and banned-phrase list | Synthetic templates and list created for the build `[inferred]` |
| Real confidence scoring methods per component | BR-04 weights fixed; component scoring methods `[inferred]` as above |
| Legal-threat detection signals | Phrases such as intent to take legal action, solicitor involvement, FOS or court mention `[inferred]` |
| Channel weighting values | None affecting outcomes; see agent register |
| Whether SLA hours are calendar or business hours | Calendar `[inferred]` |
