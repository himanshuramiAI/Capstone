# AI governance: live validation of the ClearView Complaints Swarm

Status: draft for Model Risk and Compliance review. All data is synthetic. This document maps each control to IBM's trust pillars (explainability, fairness, robustness, transparency, privacy), names the evidence file for each, and records the open findings from the 300-case live run. Companion: `docs/model-card.md` (figures and method). Provenance: `[synthesized]` unless tagged.

## 1. Summary for reviewers

| Question | Answer |
|---|---|
| Was every case run through the real models? | Yes: 300 of 300, one repeat, `MODEL_MODE=gateway`, `PROMPT_SET=v3`. Pilot: 10 cases x 3 repeats. |
| Did any vulnerable or hard-stop case reach straight-through processing (STP)? | No (0 of 300). |
| Did every integrity gate pass? | **No.** 12 cases the seed marks as needing human review ended in STP (finding F1). |
| Were there invented facts? | 1 of 3,530 claims (0.03%): one precedent id in free text (F2). Within the 2% target, not within "zero invented ids". |
| Is the model ready to pay redress without a person? | No. Redress was exact on 32.1% of held-out cases and outcome matched the seed on 74.8%. |
| What stopped bad outcomes? | Deterministic code, not the model: priority, route, SLA, redress, authority and the STP gate are code (`packages/shared/src/domain/`). |

The run was not repeated or patched after the findings, by user decision. The three production controls in section 5 are recommendations only.

## 2. Frozen configuration (change control)

| Item | Value |
|---|---|
| Models | `gemini-3.7-flash` (AGT-01, AGT-02), `claude-sonnet-5-5` (AGT-03, AGT-04, started without `temperature` via `MODEL_NO_TEMPERATURE`) |
| Prompt set | `PROMPT_SET=v3` for Triage and Policy, `v2` for Evidence and Draft |
| Prompt SHA-256 | triage.v3 `84b1624e...b20023`, policy.v3 `2601369e...950aa9`, evidence.v2 `2e00882d...458614`, draft.v2 `2b15d461...e12d4` (full values in `docs/model-card.md` section 2) |
| Base commit | `536a3f3f` plus the uncommitted working tree |
| Refinement iterations | 1 of 3 used; stopped by user decision |
| Studio agents (`agents/clearview-*-agent.yaml`) | not edited |
| Replay prompts and recordings | untouched; `PROMPT_SET=v3` is refused in replay mode |
| Business-rule change | BR-08 cap precedent selection, `[inferred]`, user decision (`process-studio/business-rules.md`) |

A change to a model id, prompt, masking rule or gate needs a new prompt version, a 3-repeat pilot and a full live run, and a note in the model card. The agent version is recorded in every audit event (`model_id`, `prompt_version`).

## 3. Controls mapped to trust pillars

| Pillar | Control | Evidence |
|---|---|---|
| Explainability | The Policy rationale cites retrieved precedents and evidence record ids; reviewers see the recommendation, the rationale and the precedent list beside the deterministic result. | `AGENT_COMPLETED` audit payload for AGT-03 (`precedents`, `policy_confidence`, `model_id`); Workbench case detail; `backend/tests/evaluation/live-final/report.md` |
| Explainability | Every agent step and every decision is an append-only, hash-chained audit event. | Integrity gate "audit chains valid": 300/300 |
| Fairness | Report-only slice by channel and customer tier (STP rate, outcome agreement, redress exact). Group mix is generated, so it shows the mechanism only. SME had the lowest STP rate (14.6%) and outcome agreement (62.5%) in this run; a person should look before any real use. | `live-final/report.md` "Fairness slice" |
| Fairness | Vulnerable-customer handling is by rule: any VULN-01..13 marker, legal threat or deadline alert gives P1 and blocks STP regardless of confidence or amount. Marker recall 100% (pilot 15/15, held-out 49/49). | Gates "vulnerable STP" and "hard-stop violations": 0 |
| Robustness | Fail-closed: an agent timeout, schema failure, injection match or audit failure sends the case to human review. All 30 agent failures in the run ended in review, none in STP. | `live-final/report.md` "Failures"; finding F3 |
| Robustness | Code recomputes redress, route and authority independently of the model output: 0 differences in 300. | Gate "code output differs from recomputation" |
| Robustness | Output is validated against zod schemas; invalid output is a failed step, not a guess. | `agents/src/*/index.ts`, `agents/tests/prompt-contracts.test.ts` |
| Transparency | Every letter states FOS referral rights and carries an AI-use disclosure; no marker ids, confidence values or system names reach the customer. The disclosure wording is `[synthesized]` and needs Compliance sign-off. | Gate "letters failing C1/C3/C8": 0 |
| Transparency | The right to a human review is preserved: all non-STP cases are queued and approval authority is enforced server-side, not by hiding UI. | `backend/tests/security/` |
| Privacy | PII (email, IBAN, card, NI number, sort code, phone, postcode, account number) is masked before any model call. Verified on the captured gateway requests: 0 PII shapes in 300 cases. | Gate "PII shapes in requests": 0 |
| Privacy | Data is synthetic. Real customer data is prohibited with an external gateway; the gateway's retention terms are an open item (section 6). | `docs/model-card.md` section 6 |
| Human oversight | LLMs never set route, SLA, redress, authority or the STP gate. NC-3 (not-upheld goes to review) is one config switch. | `docs/model-card.md` section 3 |
| Change control | Versioned prompts with hashes, frozen before the run; test that the v3 prompts name no seed case, gold precedent or gold amount and carry only policy-derived guidance (the four D&I amounts, the 13 marker definitions). | `agents/tests/prompt-set.test.ts` |
| Incident rule | Any missed vulnerable customer, fabricated precedent id or unsupported claim in a dispatched letter is Sev-1 and suspends STP until reviewed (risk register AGN1, AGN3, AGN4). | `process-studio/retail-banking-complaints-management.md` lines 641 to 661 |

## 4. Open findings from the live run

| ID | Finding | Severity | Status |
|---|---|---|---|
| F1 | 12 cases the seed marks as needing review ended in STP. All under GBP 150, P2 or P3, no marker, legal threat or deadline alert, confidence 0.9125 to 0.9335. Six are partly or not upheld in the seed but paid as upheld (`CMP-100102`, a seed not-upheld case, was paid GBP 47.86). Four are seed `low-confidence` cases. Two are boundary cases with a lower D&I band. | High: unreviewed incorrect outcomes. In production this blocks go-live. | Open. Control 1 proposed. |
| F2 | One invented precedent id: `CMP-100175` cited `PREC-2023-2102`; the retrieved id was `PREC-2025-2102`. The case went to STP; the redress amount was computed in code and was not affected. | Sev-1 under the risk register, even at 0.03%. | Open. Control 2 proposed. |
| F3 | 30 cases had an agent failure at concurrency 3: AGT-02 timed out in 28 cases, one AGT-03 HTTP error, one AGT-04 timeout. Successful AGT-02 calls had a p95 of 23.8 s and a maximum of 29.7 s against a 30 s budget. All failed safe to review. | Medium: lowers the STP rate (23.3%), not a safety failure. | Open. Control 3 proposed. |
| F4 | Accuracy below the pre-set pilot bar (9/10) on D&I band, outcome, redress and authority; held-out redress exact 32.1%, route 67.2%. Part is debatable seed ground truth (for example the seed's privacy D&I band is random in `db/seed/generator.ts`) and part is an input-contract gap (deprivation days not carried for gold records). Not tuned away, to avoid overfitting. | Medium | Open. Reported, not remediated. |
| F5 | The 300-case run was one repeat; stability was measured only on the 10-case pilot (100%). | Low | Open. |

### How F1 and F2 were measured

- F1 list: `live-final/report.md` integrity gate "HITL-required cases ending in STP" and the per-case checkpoints in `backend/tests/evaluation/live-final/run-1/`.
- Top-precedent disagreement: for each of the 70 STP cases, the first id in the AGT-03 `AGENT_COMPLETED.precedents` list was looked up in `context-studio/precedents/<id>.md`, its `outcome` field was read, and it was compared with the case's final outcome. Result: 28 of 70 STP cases had a top precedent that disagreed; 6 of those are in the F1 list; 4 STP cases were excluded because the precedent file had no parseable outcome. This is an analysis of the checkpoints, not a model metric.
- F2: every `PREC-\d{4}-\d{4}` token in each Policy rationale was compared with that case's retrieved ids; 1 mismatch in 300 cases.
- The run directory is git-ignored because it contains model output.

## 5. Proposed post-capstone production controls (recommendations, not implemented)

No code or configuration was changed for these, and the 300-case suite was not re-run. Each needs tests written first (Constitution Principle V), a business-owner decision where noted, and a fresh 3-repeat pilot plus a full live run before adoption.

| # | Control | Closes | Design | Measured effect on this run | Caveats |
|---|---|---|---|---|---|
| 1 | **Precedent-Outcome Agreement Gate** | F1 | Allow STP only when the top retrieved precedent's outcome equals the Policy outcome; otherwise HITL with a new reason code. Deterministic, in `packages/shared/src/domain/`. | Blocks 6 of the 12 F1 cases (`CMP-100037`, `-100085`, `-100099`, `-100102`, `-100128`, `-100245`) and 22 other STP cases (28 of 70). Does not catch the other 6, where the top precedent agreed with the model. | It partly reverses the BR-08 `[inferred]` cap rule, so the business owner must decide between them. It halves the STP count, so the STP-rate target needs revisiting. It cannot stop an over-generous outcome that precedents also support. |
| 2 | **Deterministic Citation Validator** | F2 | After the Policy step, extract every `PREC-\d{4}-\d{4}` from the rationale and check it against the precedent ids retrieved for the case (the `precedents` list in the AGT-03 `AGENT_COMPLETED` audit payload). Any mismatch routes to HITL as a failed step and raises an incident. Extend to evidence record ids and DISP references. | Flags exactly 1 case in 300 (`CMP-100175`) and no false positives. | The check only proves the id was retrieved, not that the cited text supports the claim. |
| 3 | **Evidence Concurrency and Timeout Tuning** | F3 | Run live batches at concurrency 1 to 2 (from 3) and raise the AGT-02 budget from 30 s to 40 s. | Not measured; needs a re-run. | The Evidence budget in code is 30 s (`AGENT_BUDGET_MS`, `agents/src/common.ts`); 20 s is the Triage budget, so the change is 30 s to 40 s. A longer budget raises worst-case case time against the 120 s p95 limit. Lower concurrency lengthens a 300-case run (about 64 minutes at concurrency 3). |

Residual risk even with all three: F4 (accuracy) is not addressed. Redress and outcome should stay behind human approval until a later iteration, with the seed ground truth reviewed by the business.

## 6. Risks and open items

| Risk | Mitigation or status |
|---|---|
| Data sent to an external platform (the gateway and the models behind it) | Synthetic data only; PII masked before calls; real data prohibited; **retention terms are an open item** for the owner. |
| Studio agents editable outside the repo | Not used in the live run; prompts are repo-versioned with hashes. If Studio agents are adopted, record their version in every audit event and abort on a version change. |
| Prompt injection | Rule-based scan before any model call; reduces risk, does not remove it. |
| Model drift or model change | Re-run the pilot and the full live run on any model or prompt change. |
| Automation bias | Reviewers see the recommendation, but approval authority is code-enforced server-side. F1 shows the cost of a missing review step. |
| Vulnerable-customer miss | 0 in 300 and 100% recall in this run; a single miss is Sev-1 and suspends STP. One synthetic run is not proof for real customers. |
| Gold cases possibly in model training or in the retrieval index | The held-out 290 are the cleaner estimate. |
| Disclosure wording, banned phrases and templates | `[synthesized]`; need Compliance sign-off. |
| Named model-risk owner | `open-question`: not assigned. |

## 7. Evidence index

| Evidence | Location |
|---|---|
| Full 300-case live report | `backend/tests/evaluation/live-final/report.md` (git-ignored) |
| Pilot baseline and iteration reports | `backend/tests/evaluation/live-baseline/`, `live-iter1/` (git-ignored) |
| Pilot baseline versus frozen `v3` results and the iteration change list | `docs/model-card.md` section 5.2 |
| Model card | `docs/model-card.md` |
| Business rules including the BR-08 `[inferred]` change | `process-studio/business-rules.md` |
| Open items | `OPEN-ITEMS.md` |
| Replay evaluation (pipeline and rules, not model quality) | `npm run eval`, `backend/tests/evaluation/report.md` |
