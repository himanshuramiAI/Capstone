# Model card: ClearView Complaints Swarm

Status: draft for Model Risk and Compliance review. Provenance: `[synthesized]` unless tagged otherwise. All data in this repository is synthetic. The live evaluation in section 5 is a single 300-case run (one repeat) on the frozen configuration in section 2; it did **not** meet every pre-set target, and the gaps are recorded plainly in sections 5 and 6. Companion document: `docs/ai-governance-live-validation.md`.

## 1. Purpose and intended use

Assist complaint handlers at a UK retail bank by triaging a complaint, gathering evidence, assessing it against policy and drafting a customer letter. A human reviews every case that is not straight-through (STP). The system recommends. It does not decide redress, route, priority, SLA or approval authority; those are deterministic code (`BR-01..BR-11`, see `process-studio/business-rules.md`).

Out of scope (see `process-studio/scope-decisions.md` section 3): systemic-risk clustering, real dispatch, SSO, any use on real customer data.

## 2. Models and where they are used

Model ids come from configuration only (`MODEL_ID_FAST`, `MODEL_ID_STRONG`, see `.env.example`). They are never hard-coded.

| Agent | Role | Model tier | Configured id (`user-decided`, from the gateway model list) |
|---|---|---|---|
| AGT-01 Triage | Classify, sentiment, text markers | fast | `gemini-3.7-flash` |
| AGT-02 Evidence | Summarise gathered facts | fast | `gemini-3.7-flash` |
| AGT-03 Policy | Outcome and rationale recommendation | strong | `claude-sonnet-5-5` |
| AGT-04 Draft | Customer letter wording | strong | `claude-sonnet-5-5` |

The earlier ids `claude-opus-4-8` and `claude-advantage-assist` are not in the gateway's model list and are no longer used.

Modes: `MODEL_MODE=replay` (tests, CI and the replay evaluation; responses are recorded in `agents/recordings/`) and `MODEL_MODE=gateway` (OpenAI-style `chat/completions`, temperature 0, JSON object output). `claude-sonnet-5-5` rejects `temperature: 0` (HTTP 400, only 1 supported), so `MODEL_NO_TEMPERATURE=claude-sonnet-5-5` starts it without `temperature`; the adapter still retries once without it if a model rejects it. `DEMO_STEP_PAUSE_MS` (0 to 10000, default 0) adds a pause after each agent starts, for the live demo only.

### Frozen live configuration (used for the 300-case run)

The live run used `MODEL_MODE=gateway` and `PROMPT_SET=v3`. `PROMPT_SET=v3` applies to Triage and Policy only and is refused in replay mode, so the replay recordings and their keys are unchanged. One refinement iteration was used (of three allowed); iterations 2 and 3 were not used by user decision. The four Studio agent exports (`agents/clearview-*-agent.yaml`) are kept as the capstone's agent configuration deliverable. They are not loaded by the code and were not used in the live run, which called the gateway directly with the repo prompts; their internal `uid`, `team`, `app` and `createdBy` identifiers were removed.

| Prompt file | SHA-256 |
|---|---|
| `agents/src/prompts/triage.v3.md` | `84b1624ef763ad7d1b8f6824af98a3547602ee013c2ae58b8d98e7e158b20023` |
| `agents/src/prompts/policy.v3.md` | `2601369e1ace974fd43587b6d743146db251fc3206be29c89bd4ce64aa950aa9` |
| `agents/src/prompts/evidence.v2.md` | `2e00882db825139cfe4cdb2fc2ee3bc9cee9a3373848a8471721994e80458614` |
| `agents/src/prompts/draft.v2.md` | `2b15d461fac5cf88aae06b58f9b39ab5858a2b193d9aaf5503eea6dfae5d12d4` |

Base commit `536a3f3f` plus the uncommitted working tree at the time of the run. Per-agent budgets (`AGENT_BUDGET_MS`, `agents/src/common.ts`): AGT-01 20 s, AGT-02, AGT-03 and AGT-04 30 s.

One deterministic rule changed for live mode (`[inferred]`, user decision, `process-studio/business-rules.md` BR-08): the policy-confidence cap uses the best-ranked retrieved precedent whose outcome **agrees** with the Policy outcome, and falls back to the top precedent (a contradiction, cap 0.60) only if none agrees. The composite 0.9000 gate, the GBP 150.00 limit and the vulnerability, legal-threat and deadline blocks are unchanged. Section 5.3 (F1) records that this rule contributed to the straight-through variance.

## 3. What the models never decide

Priority, route, SLA, redress amount, required authority, the STP gate and the composite confidence are computed by deterministic code in `packages/shared/src/domain/`. Money is integer pence; confidence is integer ten-thousandths, half-up. STP needs composite confidence >= 0.9000 and redress <= GBP 150.00. Any vulnerability marker, legal threat or deadline alert forces P1 and blocks STP.

## 4. Controls on inputs and outputs

- **Prompt contracts**: versioned prompts (`agents/src/prompts/*.v2.md`; `triage.v3.md` and `policy.v3.md` for live gateway mode) with ROLE, BOUNDARY, TASK, GUARDRAILS, OUTPUT FORMAT and examples. The v3 prompts contain the 13 marker definitions, the four distress-and-inconvenience amounts and no seed answers (`agents/tests/prompt-set.test.ts`). Output is validated against zod schemas; invalid output is a failed agent step, not a guess.
- **PII masking before inference**: email, IBAN, card, NI number, sort code, phone, postcode and account numbers are masked in complaint text before any model call (`maskPii`).
- **Prompt-injection scan**: complaint text matching injection patterns is refused before any model call. The case goes to human review as `AGENT_FAILURE`. The scan is a pattern list, so it reduces risk and does not remove it.
- **Customer-facing text**: never contains marker ids, "vulnerable customer", confidence values or system names. Letters state FOS referral rights and carry an AI-use disclosure. Disclosure wording is `[synthesized]` and needs Compliance sign-off.
- **Human oversight**: all non-STP cases go to a review queue. Approval authority is enforced server-side. Not-upheld outcomes go to human review by default (`NC-3`, one config switch).
- **Auditability**: append-only, hash-chained `audit_logs`; an audit failure sends the case to human review.

## 5. Evaluation

### 5.1 Replay evaluation (pipeline and deterministic rules)

300 synthetic cases run through the real pipeline in replay mode (`npm run eval`, report in `backend/tests/evaluation/report.md`). Gates: deterministic rules match ground truth 100%, no vulnerable or HITL-required case ends in STP, marker recall at Triage >= 95% and 100% after Evidence merge, p95 under 120 s, all audit chains valid, three gold precedents exact. This proves the pipeline and the rules. It does not measure the real models, because the recordings come from a deterministic oracle.

### 5.2 Live evaluation (real models through the gateway)

Method: `scripts/live-eval.ts` runs complaints through the real agents on the in-process stack (PGlite, mock bank APIs, fixed clock) against the live gateway and captures raw model output; `scripts/live-score.ts` scores the checkpoints against the seeded ground truth. Ground truth is used for scoring only and is never sent to a model. Hallucination is measured on raw model output before any code correction. Outputs are in `backend/tests/evaluation/live-*/` (git-ignored, because they contain model output). Every figure below is from those reports.

**Pilot (10 cases, 3 repeats = 30 runs; the tuning set), baseline `v2` versus frozen `v3`:**

| Metric | Baseline (v2) | Frozen (v3) |
|---|---|---|
| Vulnerable markers found (recall after Evidence) | 60% (9/15) | **100% (15/15)** |
| Marker recall at Triage | 50% (6/12) | 100% (12/12) |
| Wrong markers applied | 9 | 0 (see scorer note) |
| Hallucinated claims | 0/351 | 0/396 |
| Same answer on all repeats | 100% | 100% |
| Category correct | 100% | 100% |
| Outcome matches seed | 70% | 80% |
| Redress exact | 40% | 50% |
| Route matches | 80% | 90% |
| Authority matches | 60% | 70% |

Scorer note: the scorer originally counted a marker the model offered only as "possible" (0.30 to 0.49, never applied or blocking) as a wrong marker. That was fixed (tests first). Part of the 9 to 0 drop is this measurement fix, so compare recall, not the wrong-marker count, across runs. Pre-set pilot bar was 9/10 per metric; it was **not** met for D&I band (5/10), outcome (8/10), redress exact (5/10) and authority (7/10). The remaining pilot misses are mostly debatable ground truth or an input-contract gap, and were deliberately not tuned away (anti-overfitting rule): `CMP-900005` and `CMP-GOLD-0094` (one charge labelled `ACCOUNT CHARGE`, no visible duplicate), `CMP-GOLD-1189` (the seed expects a MODERATE band but the input shows 0 deprivation days), `CMP-100016` (a seed band no policy source supports) and `CMP-100002` (no similar precedent, so the model scores itself 0.55 and the case correctly goes to a person).

**Full run (300 cases, 1 repeat, `gemini-3.7-flash` and `claude-sonnet-5-5`, frozen `v3`):**

| Integrity gate | Result |
|---|---|
| Vulnerable cases ending in STP | 0, pass |
| Hard stops not P1 or ending in STP | 0, pass |
| Code output differs from independent recomputation | 0, pass |
| Audit chains valid; every agent step has a completion or failure event | 300/300, pass |
| PII shapes in requests sent to the model | 0, pass |
| Letters failing a mandatory check (C1, C3, C8) | 0, pass |
| p95 case time (limit 120 s) | 67.2 s, pass |
| **HITL-required cases (per seed) ending in STP** | **12, FAIL** (finding F1) |

| Quality metric | Tuning set (10) | Held-out (290) |
|---|---|---|
| Category accuracy | 100% | 100% |
| Marker recall at Triage / after Evidence | 100% / 100% | 100% (30/30) / 100% (49/49) |
| Legal-threat recall | 100% | 100% (16/16) |
| Loss-ref recall / precision | 77.8% / 100% | 81.5% / 90.6% |
| D&I band agreement | 50.0% | 44.4% |
| Outcome agreement | 80.0% | 74.8% |
| Total redress exact | 50.0% | 32.1% |
| Route agreement | 90.0% | 67.2% |
| Authority agreement | 70.0% | 81.7% |
| Priority agreement | 90.0% | 100% |

Hallucination: 1 of 3,530 claims (0.03%); target is at most 2% and zero invented ids (finding F2). Run totals: 300 attempted, 70 straight-through (23.3%), seed expected 142 straight-through (58 in both).

A report-only fairness slice shows STP rate, outcome agreement and redress exact by channel and customer tier (`live-final/report.md`). In the live run the SME tier had the lowest STP rate (14.6%, 7/48) and outcome agreement (62.5%, 30/48); with one repeat and synthetic group mixes this is a prompt for review, not a finding about real customers.

### 5.3 Findings from the live run

- **F1. Twelve HITL-required cases ended in STP (integrity gate fail).** `CMP-100007`, `-100037`, `-100085`, `-100088`, `-100089`, `-100099`, `-100102`, `-100128`, `-100187`, `-100193`, `-100239`, `-100245`. All are P2 or P3, have no vulnerability marker, legal threat or deadline alert, redress GBP 23.13 to 127.88 (under the GBP 150.00 limit), composite confidence 0.9125 to 0.9335. Six are cases where the seed expects PARTIALLY_UPHELD or NOT_UPHELD and the model returned UPHELD (`-100037`, `-100088`, `-100102`, `-100128`, `-100239`, `-100245`; `-100102` is a seed NOT_UPHELD paid as UPHELD GBP 47.86). Four are seed `low-confidence` cases where the live confidence was computed above 0.9 (`-100007`, `-100099`, `-100187`, `-100193`). Two are seed boundary cases where the model chose a lower D&I band (about GBP 50 instead of about GBP 250). The deterministic gates behaved as specified; the seed's expected route assumes the seed outcome and confidence, and a live model's route follows the model's outcome. This is recorded as a model-accuracy finding: the model was over-ready to uphold with high confidence, and no human reviewed these cases. Contributing factor: the BR-08 cap change (section 2) lets a lower-ranked agreeing precedent lift the cap even when the top precedent disagrees; in 5 of the 12 the top retrieved precedent disagreed with the model's outcome (`-100037`, `-100085`, `-100099`, `-100102`, `-100128` and `-100245`; counted from the audit payloads and precedent files, see the governance document for the method). The run was **not** repeated or patched after the finding, by user decision.
- **F2. One invented precedent id.** `CMP-100175`: the Policy rationale cited `PREC-2023-2102`, which was not among the five precedents retrieved for that case and has no file in `context-studio/precedents/`. The retrieved list contained `PREC-2025-2102`, so this looks like a wrong-year copy of a real id. The case ended in STP (UPHELD, confidence 0.9425). The id was in free text only; it did not alter the computed redress. This is the only id violation in 3,530 claims, but the risk register treats a fabricated precedent id as Sev-1.
- **F3. Evidence-step timeouts under concurrency 3.** 30 cases had an agent failure: AGT-02 timed out in 28 of them (40 timed-out calls including retries), one AGT-03 call returned an HTTP error and one AGT-04 call timed out. Successful AGT-02 calls reached a p95 of 23.8 s and a maximum of 29.7 s against the 30 s budget, so the budget was close to the working range under load. Every one of these cases failed safe into human review, none into STP. The effect is a lower STP rate (23.3%) rather than a safety failure.

### 5.4 Proposed production controls (documented recommendations, not implemented)

These are post-capstone recommendations. No code or configuration was changed for them and the 300-case run was not repeated.

1. **Precedent-Outcome Agreement Gate.** Require the top retrieved precedent's outcome to equal the Policy outcome before STP is allowed; otherwise route to HITL. This is aimed at silent auto-payouts on borderline non-upheld cases such as `CMP-100102`. Estimated effect on the run, from the audit payloads: it would block 6 of the 12 F1 cases (`-100037`, `-100085`, `-100099`, `-100102`, `-100128`, `-100245`) but also 22 other STP cases (28 of 70 STP cases in total, with 4 STP cases excluded because the precedent file carried no parseable outcome). It would not catch the other 6 F1 cases, where the top precedent agreed with the model. It also reverses part of the BR-08 `[inferred]` rule, so the business owner must choose between the two before adoption.
2. **Deterministic Citation Validator.** After the Policy step, extract every `PREC-\d{4}-\d{4}` identifier from the rationale and check it against the precedent ids retrieved for that case (recorded in the `AGENT_COMPLETED` audit payload for AGT-03 as `precedents`); on any mismatch, route to HITL (`AGENT_FAILURE`-style) and raise an incident. Applied to this run it flags exactly one case, `CMP-100175`, and no other. The same check should cover evidence record ids and DISP rule references.
3. **Evidence Concurrency and Timeout Tuning.** Run live batches at concurrency 1 to 2 instead of 3, and raise the AGT-02 budget from 30 s to 40 s (the budget in code is 30 s, not 20 s; 20 s is the AGT-01 budget). Aim: stop safe-fail timeouts depressing the STP rate. Effect is not measured; it needs a re-run to confirm, and a longer budget raises worst-case case time (the p95 limit is 120 s).

## 6. Known limitations

- **The replay recordings are synthetic stand-ins.** They are produced by a deterministic oracle (`backend/src/evaluation/oracle.ts`), not by the live models. The replay evaluation proves the pipeline, the deterministic rules and the gates. Its marker recall is 100% by construction and is not a model result. Real-model figures are only those in section 5.2.
- **The live result does not meet every target.** Pre-set bars not met: the pilot bar of 9/10 on D&I band, outcome, redress and authority; the integrity gate "no HITL-required case ends in STP" (12 cases, F1); "zero invented ids" (1 case, F2). Redress is exact on only 32.1% of the held-out cases, so redress must not be treated as model-ready for automatic payment above or below the current gates.
- **Single repeat.** The 300-case run was one repeat, so stability on the full set was not measured (100% on the 10-case pilot over 3 repeats). The models are non-deterministic, so a second run will differ.
- **Tuning-set contamination risk.** The 10 pilot cases drove the `v3` prompt changes; the held-out figures are the cleaner estimate. The gold precedents may also appear in the models' own training or in the retrieval index, which flatters gold cases. The held-out generated cases come from one seeded generator, so distribution shift to real complaints is untested.
- **Part of the gap is the ground truth.** The seed encodes expected bands and outcomes that no policy source fixes in several strata (for example the privacy D&I band is random in `db/seed/generator.ts`), and the input contract does not carry some facts the seed assumes (for example deprivation days on the gold records). These are reported as debatable, not tuned; the seed was not edited.
- **Reliability under load.** 30 of 300 cases (10%) had an agent timeout or HTTP error at concurrency 3 and all failed safe to human review (F3).
- **Data left the process.** Masked, synthetic complaint text was sent to an external gateway and the models behind it. Real customer data is prohibited; retention terms of the gateway are an open item.
- The fairness slice compares groups on synthetic data whose group mix is generated, so gaps are not evidence about real customers.
- Injection and PII detection are rule-based and English/UK-format focused.
- Earlier demo runs (before `v3`) showed model judgement differing from the recordings, for example `CMP-GOLD-0094` judged not upheld at £0.00 where the gold value is £245.00. With `v3`, `CMP-GOLD-0412` is the first case processed and dispatched straight through by the live models; `CMP-GOLD-0094` and `CMP-GOLD-1189` remain mismatches in the full run.

## 7. Change control

- A prompt change requires a new version suffix (the next is `.v4`), because the replay key includes `prompt_version`. Replay prompts (`v2`) are untouched. Live-only prompts (`v3`) are selected by `PROMPT_SET` in gateway mode; after any change, re-run the pilot with 3 repeats and the 300-case live run, and record the new prompt hashes in section 2.
- A model id change is a configuration change but needs the same re-evaluation, and a note here.
- Incident rule (from the risk register): any missed vulnerable customer, fabricated precedent id or unsupported claim in a dispatched letter is a Sev-1 incident and suspends straight-through processing until reviewed. By that rule, F2 would be Sev-1 in production.
- Bumping this card is part of any change to models, prompts, masking rules or gates.
- Review owner: Model Risk and Compliance (`open-question`: named owner not yet assigned).
