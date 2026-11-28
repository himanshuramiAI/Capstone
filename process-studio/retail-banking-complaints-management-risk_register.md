# Risk Register — Retail Banking Complaints Management

> Generated from blueprint guardrails (X.3.7), error handling (X.3.8), HITL (X.1.4), data products (X.1.5), and context payloads (X.2.1). Uses STRIDE + a GenAI category. Likelihood / impact are seed values from `risk_taxonomy.md` — refine for client context.

## Summary

- Total risks: **34** (4 OPEN, 30 with documented mitigation)

| Category | Count |
| --- | ---: |
| Spoofing | 0 |
| Tampering | 0 |
| Repudiation | 1 |
| Information Disclosure | 10 |
| Denial of Service | 13 |
| Elevation of Privilege | 1 |
| GenAI-Specific | 9 |

## Top residual risks

| ID | Category | Risk | L × I | Status |
| --- | --- | --- | ---: | --- |
| GEN-01 | GenAI-Specific | No pre-filters defined — raw input reaches the model unvalidated. | 5×4=20 | OPEN |
| INF-09 | Information Disclosure | Raw PII / financial data in prompt persists in provider logs or is captured in transit. | 4×4=16 | MITIGATED |
| DOS-01 | Denial of Service | No circuit breakers — cost / latency runaway cannot be contained. | 4×4=16 | OPEN |
| GEN-02 | GenAI-Specific | No post-validators — outputs flow to downstream actions without verification. | 4×4=16 | OPEN |
| GEN-03 | GenAI-Specific | Rubber-stamp override by Vulnerable Customer Support Specialist (Senior Complaints Handler, FG21/1 trained) at step ATS4 — agent error propagates with human cover. | 4×4=16 | MITIGATED |

## Spoofing

_No spoofing risks seeded from the blueprint. Add manually if applicable._

## Tampering

_No tampering risks seeded from the blueprint. Add manually if applicable._

## Repudiation

| ID | Risk | Source | L | I | Residual | Mitigation | Owner | Status |
| --- | --- | --- | ---: | ---: | ---: | --- | --- | --- |
| REP-01 | Insufficient audit evidence for access to regulated data products — attribution gap. | X.1.5 + X.2.3 | 2 | 3 | 6 | Ensure X.2.3 Audit Trace covers every data-product read with principal + purpose. | Data Governance | MITIGATED |

## Information Disclosure

| ID | Risk | Source | L | I | Residual | Mitigation | Owner | Status |
| --- | --- | --- | ---: | ---: | ---: | --- | --- | --- |
| INF-01 | DPS1 Unified Complaint Case Record (class: PII, Financial) leaks via prompt, log, or output. | X.1.5 Data Products | 3 | 5 | 15 | Retention 6 years from case closure (exceeds the 3-year DISP minimum); access governance per X.2.3 (see blueprint §X.1.5) | Head of Complaints Operations | MITIGATED |
| INF-02 | DPS2 Customer Profile and Vulnerability Flags (class: PII, Special Category (health and vulnerability data)) leaks via prompt, log, or output. | X.1.5 Data Products | 3 | 5 | 15 | Retention Life of relationship plus 6 years; access governance per X.2.3 (see blueprint §X.1.5) | Head of Customer Data and Vulnerable Customer Lead | MITIGATED |
| INF-03 | DPS3 Account, Fee Ledger and Transaction Evidence (class: Financial, PII) leaks via prompt, log, or output. | X.1.5 Data Products | 3 | 5 | 15 | Retention 7 years (financial record); access governance per X.2.3 (see blueprint §X.1.5) | Head of Core Banking Operations | MITIGATED |
| INF-04 | DPS4 Card, Merchant, ATM and Chargeback Evidence (class: Financial, PII) leaks via prompt, log, or output. | X.1.5 Data Products | 3 | 5 | 15 | Retention 7 years; access governance per X.2.3 (see blueprint §X.1.5) | Head of Cards and Payments Operations | MITIGATED |
| INF-05 | DPS5 Interaction Recordings and Transcripts (class: PII, Voice Biometric (restricted)) leaks via prompt, log, or output. | X.1.5 Data Products | 3 | 5 | 15 | Retention 6 years for transcripts; recordings per call-recording policy; access governance per X.2.3 (see blueprint §X.1.5) | Head of Contact Centre | MITIGATED |
| INF-06 | DPS6 Regulatory Rule Base and Redress Policy (class: Regulatory, Non-PII) leaks via prompt, log, or output. | X.1.5 Data Products | 3 | 5 | 15 | Retention Permanent, with all superseded versions kept 10 years; access governance per X.2.3 (see blueprint §X.1.5) | Head of Compliance and Conduct Risk | MITIGATED |
| INF-07 | DPS7 Upheld-Case Precedent Archive (class: Anonymised PII, Confidential) leaks via prompt, log, or output. | X.1.5 Data Products | 3 | 5 | 15 | Retention 10 years; access governance per X.2.3 (see blueprint §X.1.5) | Head of Complaints Quality | MITIGATED |
| INF-08 | DPS8 Decision, Review and Audit Trail (class: Regulatory, Financial, PII) leaks via prompt, log, or output. | X.1.5 Data Products | 3 | 5 | 15 | Retention 6 years minimum from closure (extend to 10 years where a FOS referral applies); access governance per X.2.3 (see blueprint §X.1.5) | Chief Compliance Officer | MITIGATED |
| INF-09 | Raw PII / financial data in prompt persists in provider logs or is captured in transit. | X.2.1 Context Payloads | 4 | 4 | 16 | Redact PII before inference; prefer tokenization; enforce provider data-retention agreements. | Data Governance | MITIGATED |
| INF-10 | Context window includes historical data beyond the data-product retention window. | X.2.1 + X.1.5 | 3 | 3 | 9 | Clip context to the retention window; document in X.2.2 session-memory policy. | Platform Engineering | MITIGATED |

## Denial of Service

| ID | Risk | Source | L | I | Residual | Mitigation | Owner | Status |
| --- | --- | --- | ---: | ---: | ---: | --- | --- | --- |
| DOS-01 | No circuit breakers — cost / latency runaway cannot be contained. | X.3.7 (missing) | 4 | 4 | 16 |  | SRE | OPEN |
| DOS-02 | Stage latency (p50/p95/p99); tokens and cost per case; classification accuracy against sampled human labels; first-triage mis-routing rate (As-Is 40%, target ~0%); ATS4 vulnerability recall on the canary set and flagged share vs the expected ~14%; escalation volume (RED); sentiment score distribution; confidence distribution; repeat-complaint rate; error rate; guardrail triggers by type in AGN1 – Triage Agent (model unavailability). | X.3.8 Error Handling | 3 | 4 | 12 | Triage Quality and Vulnerability dashboard, with channel-mix view (Call Centre 34%, Branch 22%, Mobile App 21%, Email 14%, Social Media 9%) (see blueprint §X.3.8) | AGN1 – Triage Agent owner | MITIGATED |
| DOS-03 | Per-source query latency and success rate (T24, CAMS, Salesforce FSC, Verint); source-availability rate; evidence completeness (share of cases "Sufficient"); loss-verification discrepancy rate; stage latency; tool-call success rate; query volume per source in AGN2 – Evidence Agent (model unavailability). | X.3.8 Error Handling | 3 | 4 | 12 | Evidence and Integration Health dashboard, with a source-system status grid (see blueprint §X.3.8) | AGN2 – Evidence Agent owner | MITIGATED |
| DOS-04 | Stage latency; tokens and cost per case; merits-outcome distribution (upheld / partially / not); citation validity rate (target hallucination ≤ 2%); decision stability on repeat runs (≥ 95%); precedent-match rate; redress engine vs validator mismatch count (target 0); STP vs HITL split; reviewer override rate; escalation accuracy (≥ 90%); approver-level distribution in AGN3 – Policy Agent (model unavailability). | X.3.8 Error Handling | 3 | 4 | 12 | Policy Decisions and Redress dashboard, with HITL queue and approver-load view (see blueprint §X.3.8) | AGN3 – Policy Agent owner | MITIGATED |
| DOS-05 | Stage latency; tokens and cost per case; validator pass rate on first draft; tone and brand-voice score; template-fallback rate; reviewer edit rate on drafts; dispatch success and time-to-dispatch by channel; DISP 1.5 and DISP 1.6 compliance rate (target 100%); cases within 48 hours of DISP 1.6 deadline; reviewer SLA adherence; closure rate; customer re-complaint rate in AGN4 – Draft Agent (model unavailability). | X.3.8 Error Handling | 3 | 4 | 12 | Response Compliance and Deadlines dashboard, with a DISP clock heat map (see blueprint §X.3.8) | AGN4 – Draft Agent owner | MITIGATED |
| DOS-06 | End-to-end machine processing time per case (p50/p95, target ≤ 120 s); total cost per case against the 2× saving target (≤ £24 vs £48 As-Is, including human review time); throughput and backlog by priority tier; STP rate; HITL volume by reviewer role; zone-compliance rate (target 100%); trace coverage (100%); circuit-breaker trips; fallback activations by type; surge indicator (+40% in December/January) in End-to-end workflow (all agents) (model unavailability). | X.3.8 Error Handling | 3 | 4 | 12 | Executive Complaints Operations dashboard in Control Tower, with weekly outcome reporting against the As-Is baselines (7–10 days, £48, 40% mis-routing, £12M exposure) (see blueprint §X.3.8) | End-to-end workflow (all agents) owner | MITIGATED |
| DOS-07 | HITL queue depth exceeds Vulnerable Customer Support Specialist (Senior Complaints Handler, FG21/1 trained) capacity for step ATS4; items time out without review. | X.1.4 HITL | 3 | 3 | 9 | SLA P1: 4 hours from case creation + override rules (see blueprint §X.1.4) | Vulnerable Customer Support Specialist (Senior Complaints Handler, FG21/1 trained) | MITIGATED |
| DOS-08 | HITL queue depth exceeds Complaints Analyst capacity for step ATS9; items time out without review. | X.1.4 HITL | 3 | 3 | 9 | SLA P1: 4h, P2: 24h, P3: 72h + override rules (see blueprint §X.1.4) | Complaints Analyst | MITIGATED |
| DOS-09 | HITL queue depth exceeds Complaints Team Lead capacity for step ATS9; items time out without review. | X.1.4 HITL | 3 | 3 | 9 | SLA P1: 4h, P2: 24h + override rules (see blueprint §X.1.4) | Complaints Team Lead | MITIGATED |
| DOS-10 | HITL queue depth exceeds Complaints Manager capacity for step ATS9; items time out without review. | X.1.4 HITL | 3 | 3 | 9 | SLA P1: 4h, P2: 24h + override rules (see blueprint §X.1.4) | Complaints Manager | MITIGATED |
| DOS-11 | HITL queue depth exceeds Internal Ombudsman / Executive Escalation capacity for step ATS9; items time out without review. | X.1.4 HITL | 3 | 3 | 9 | SLA P1: 4h, P2: 24h + override rules (see blueprint §X.1.4) | Internal Ombudsman / Executive Escalation | MITIGATED |
| DOS-12 | HITL queue depth exceeds Complaints Analyst (letter review), with the approver from the ATS11 tier signing the redress capacity for step ATS12; items time out without review. | X.1.4 HITL | 3 | 3 | 9 | SLA P1: 4h, P2: 24h, P3: 72h. The SRC must be dispatched by close of business on the 3rd business day. + override rules (see blueprint §X.1.4) | Complaints Analyst (letter review), with the approver from the ATS11 tier signing the redress | MITIGATED |
| DOS-13 | HITL queue depth exceeds Complaints QA and Compliance Reviewer capacity for step ATS12; items time out without review. | X.1.4 HITL | 3 | 3 | 9 | SLA 5 business days per sample + override rules (see blueprint §X.1.4) | Complaints QA and Compliance Reviewer | MITIGATED |

## Elevation of Privilege

| ID | Risk | Source | L | I | Residual | Mitigation | Owner | Status |
| --- | --- | --- | ---: | ---: | ---: | --- | --- | --- |
| EOP-01 | No compliance gates — regulated actions may progress without approval. | X.3.7 (missing) | 3 | 5 | 15 |  | Compliance / Risk | OPEN |

## GenAI-Specific

| ID | Risk | Source | L | I | Residual | Mitigation | Owner | Status |
| --- | --- | --- | ---: | ---: | ---: | --- | --- | --- |
| GEN-01 | No pre-filters defined — raw input reaches the model unvalidated. | X.3.7 (missing) | 5 | 4 | 20 |  | Security Engineering | OPEN |
| GEN-02 | No post-validators — outputs flow to downstream actions without verification. | X.3.7 (missing) | 4 | 4 | 16 |  | Platform Engineering | OPEN |
| GEN-03 | Rubber-stamp override by Vulnerable Customer Support Specialist (Senior Complaints Handler, FG21/1 trained) at step ATS4 — agent error propagates with human cover. | X.1.4 HITL | 4 | 4 | 16 | Authority: Confirm, reject, modify markers, or escalate to Complaints Manager; sampled QA of approvals (see blueprint §X.1.4) | Vulnerable Customer Support Specialist (Senior Complaints Handler, FG21/1 trained) | MITIGATED |
| GEN-04 | Rubber-stamp override by Complaints Analyst at step ATS9 — agent error propagates with human cover. | X.1.4 HITL | 4 | 4 | 16 | Authority: Approve, reject, modify outcome or D&I band, or escalate; sampled QA of approvals (see blueprint §X.1.4) | Complaints Analyst | MITIGATED |
| GEN-05 | Rubber-stamp override by Complaints Team Lead at step ATS9 — agent error propagates with human cover. | X.1.4 HITL | 4 | 4 | 16 | Authority: Approve, reject, modify or escalate; sampled QA of approvals (see blueprint §X.1.4) | Complaints Team Lead | MITIGATED |
| GEN-06 | Rubber-stamp override by Complaints Manager at step ATS9 — agent error propagates with human cover. | X.1.4 HITL | 4 | 4 | 16 | Authority: Approve, reject, modify or escalate to Internal Ombudsman; sampled QA of approvals (see blueprint §X.1.4) | Complaints Manager | MITIGATED |
| GEN-07 | Rubber-stamp override by Internal Ombudsman / Executive Escalation at step ATS9 — agent error propagates with human cover. | X.1.4 HITL | 4 | 4 | 16 | Authority: Final decision, and referral to Legal and Compliance; sampled QA of approvals (see blueprint §X.1.4) | Internal Ombudsman / Executive Escalation | MITIGATED |
| GEN-08 | Rubber-stamp override by Complaints Analyst (letter review), with the approver from the ATS11 tier signing the redress at step ATS12 — agent error propagates with human cover. | X.1.4 HITL | 4 | 4 | 16 | Authority: Approve, edit, reject (regenerate), or escalate; sampled QA of approvals (see blueprint §X.1.4) | Complaints Analyst (letter review), with the approver from the ATS11 tier signing the redress | MITIGATED |
| GEN-09 | Rubber-stamp override by Complaints QA and Compliance Reviewer at step ATS12 — agent error propagates with human cover. | X.1.4 HITL | 4 | 4 | 16 | Authority: Pass, flag, or trigger customer remediation; sampled QA of approvals (see blueprint §X.1.4) | Complaints QA and Compliance Reviewer | MITIGATED |

## Next Steps

1. Review seeded L / I against client-specific context; use the rubric in `risk_taxonomy.md`.
2. Assign real owners — replace `TBD` placeholders.
3. Close every `OPEN` row — either add a mitigation to the blueprint or formally accept the risk.
4. Load the CSV into your GRC tool for tracking.
