# Model card: ClearView Complaints Swarm

Status: draft for Model Risk and Compliance review. Provenance: `[synthesized]` unless tagged otherwise. All data in this repository is synthetic.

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

Modes: `MODEL_MODE=replay` (tests, CI and the evaluation; responses are recorded in `agents/recordings/`) and `MODEL_MODE=gateway` (OpenAI-style `chat/completions`, temperature 0, JSON object output).

## 3. What the models never decide

Priority, route, SLA, redress amount, required authority, the STP gate and the composite confidence are computed by deterministic code in `packages/shared/src/domain/`. Money is integer pence; confidence is integer ten-thousandths, half-up. STP needs composite confidence >= 0.9000 and redress <= GBP 150.00. Any vulnerability marker, legal threat or deadline alert forces P1 and blocks STP.

## 4. Controls on inputs and outputs

- **Prompt contracts**: four versioned prompts (`agents/src/prompts/*.v2.md`) with ROLE, BOUNDARY, TASK, GUARDRAILS, OUTPUT FORMAT and examples. Output is validated against zod schemas; invalid output is a failed agent step, not a guess.
- **PII masking before inference**: email, IBAN, card, NI number, sort code, phone, postcode and account numbers are masked in complaint text before any model call (`maskPii`).
- **Prompt-injection scan**: complaint text matching injection patterns is refused before any model call. The case goes to human review as `AGENT_FAILURE`. The scan is a pattern list, so it reduces risk and does not remove it.
- **Customer-facing text**: never contains marker ids, "vulnerable customer", confidence values or system names. Letters state FOS referral rights and carry an AI-use disclosure. Disclosure wording is `[synthesized]` and needs Compliance sign-off.
- **Human oversight**: all non-STP cases go to a review queue. Approval authority is enforced server-side. Not-upheld outcomes go to human review by default (`NC-3`, one config switch).
- **Auditability**: append-only, hash-chained `audit_logs`; an audit failure sends the case to human review.

## 5. Evaluation

300 synthetic cases run through the real pipeline in replay mode (`npm run eval`, report in `backend/tests/evaluation/report.md`). Gates: deterministic rules match ground truth 100%, no vulnerable or HITL-required case ends in STP, marker recall at Triage >= 95% and 100% after Evidence merge, p95 under 120 s, all audit chains valid, three gold precedents exact.

A report-only fairness slice shows STP rate, mean composite confidence and marker recall by channel, customer tier and marker type. It is a prompt for review, not a pass/fail gate.

## 6. Known limitations

- **The recordings are synthetic stand-ins.** They are produced by a deterministic oracle (`backend/src/evaluation/oracle.ts`), not by the live models. The evaluation therefore proves the pipeline, the deterministic rules and the gates. It does not measure the real models' accuracy, hallucination rate or bias. Those need a recorded or live run against the gateway with labelled data.
- The synthetic oracle's marker recall is 100% by construction; do not read it as a model result.
- The fairness slice compares groups on synthetic data whose group mix is generated, so gaps are not evidence about real customers.
- Injection and PII detection are rule-based and English/UK-format focused.
- No live gateway evaluation has been run as part of this change.

## 7. Change control

- A prompt change requires a new version suffix (`.v3`), because the replay key includes `prompt_version`. Recordings are then regenerated (`npm run recordings`) and `npm run eval` re-run.
- A model id change is a configuration change but needs the same re-evaluation, and a note here.
- Bumping this card is part of any change to models, prompts, masking rules or gates.
- Review owner: Model Risk and Compliance (`open-question`: named owner not yet assigned).
