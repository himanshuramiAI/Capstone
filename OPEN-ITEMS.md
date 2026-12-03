# Open items and concerns

Single list of what is still open after commit `1498c33`. Sources: `specs/001-complaints-swarm-slice/tasks.md`,
`specs/001-complaints-swarm-slice/checklists/quickstart-validation.md`, `process-studio/README-implementation.md`
("Items to settle") and the validation runs. All data is synthetic.

Status key: **BLOCKER** = needed before the slice can be called done; **DECISION** = needs a business or owner answer;
**RISK** = known limitation to keep in mind; **HOUSEKEEPING** = small cleanup.

## 1. Open task

| ID | Kind | Item | What to do |
|---|---|---|---|
| T117 | DONE | Quickstart validation completed and passed. Multi-container stack (`podman compose -f docker-compose.yml -f docker-compose.local-host.yml up --build`) validated across all 10 steps of `quickstart.md`: scenarios A-D, audit chain, container users & read-only rootfs, loopback binding, eval run, and clean compose reset. | Checklist recorded in `specs/001-complaints-swarm-slice/checklists/quickstart-validation.md` and T117 ticked in `tasks.md`. |

## 2. Container and supply chain (partly verified)

- **RISK** The Node 26 base is now built from `base/Dockerfile` on `ubi9/ubi-minimal` (the `ubi9/nodejs-26-minimal` image does not exist); the CI `images` job was changed to do the same. It has not run on GitHub. Locally the base was built from `registry.access.redhat.com` with no signature check. No image has been scanned (Trivy, HIGH/CRITICAL).
- **RISK** Integration tests use in-process PGlite, not the compose PostgreSQL 15. Prisma migrations and the INSERT/SELECT-only app role have not been exercised against a real Postgres.
- **RISK** Compose hardening (limits, healthchecks, tmpfs, `cap_drop`) was checked by parsing the file only.

## 3. Decisions the business or owner must confirm (`process-studio/README-implementation.md`)

1. **DECISION** Model ids: `claude-opus-4-8` and `claude-advantage-assist` are not in the gateway model list. `gemini-3.7-flash` and `claude-sonnet-5-5` are configured instead (`docs/model-card.md`). Live `chat/completions` calls are now confirmed: the five demo cases ran end to end against the gateway on the Podman stack (`scripts/e2e-demo.ps1`, 0 failures). `claude-sonnet-5-5` rejects `temperature: 0`, so the gateway adapter retries once without it. Confirm the choice.
2. **DECISION** NC-3: not-upheld outcomes route to HITL (`NOT_UPHELD_REVIEW`). Stricter than the stated STP rule; it is a single config switch.
3. **DECISION** NC-1 (legal threat requires Internal Ombudsman) and NC-2 (vulnerable cases floor at Team Lead).
4. **DECISION** Real SRC and Final Response templates and the banned-phrase list. Synthetic versions are used until then.
5. **DECISION** Verint access method and bank authentication standards. Mocks use placeholders.

## 3a. Live evaluation result and findings (300 cases, frozen `v3`, one repeat)

Details: `docs/model-card.md` section 5 and `docs/ai-governance-live-validation.md`. Run output (git-ignored): `backend/tests/evaluation/live-final/report.md`. The run was not repeated or patched after these findings, by user decision.

| ID | Kind | Finding | Next step |
|---|---|---|---|
| F1 | **RISK (high)** | 12 cases the seed marks as needing human review ended in STP (e.g. `CMP-100102`, a seed not-upheld case, paid as upheld GBP 47.86). Integrity gate failed. 0 vulnerable or hard-stop cases reached STP. | Production control 1: Precedent-Outcome Agreement Gate (business owner must choose between it and the BR-08 `[inferred]` cap rule). Not implemented. |
| F2 | **RISK (Sev-1 by risk register)** | 1 invented precedent id in 3,530 claims (`CMP-100175` cited `PREC-2023-2102`; retrieved `PREC-2025-2102`). | Production control 2: Deterministic Citation Validator. Not implemented. |
| F3 | **RISK (medium)** | 30 cases had an agent failure at concurrency 3 (AGT-02 timed out in 28); all failed safe to review. STP rate 23.3%. | Production control 3: concurrency 1 to 2 and AGT-02 budget 30 s to 40 s. Not implemented. |
| F4 | **RISK** | Accuracy below the 9/10 pilot bar on D&I band, outcome, redress, authority; held-out redress exact 32.1%. Part is debatable seed ground truth. | Business review of the seed expectations; a further prompt iteration only with sign-off. |
| F5 | **RISK** | Single repeat on the 300-case run; stability measured on the pilot only. | Repeat the run before any real use. |
| - | **DECISION** | Gateway data retention terms and a named model-risk owner. | Owner to confirm. |
| - | **DECISION** | Recommend adding `prompt_version` to agent audit payloads (today only `model_id`). | Owner to confirm. |

## 4. Quality limitations to keep in mind

- **RISK** Replay recordings (`agents/recordings/`, 1,200 files + `MANIFEST.json`) are synthetic stand-ins from the seeded oracle, regenerated for the v2 prompts. The replay evaluation gates (300 cases, 0 vulnerable STP, recall 100%, 300/300 audit chains valid) prove the pipeline and deterministic rules, not live model quality. Live model quality is in section 3a.
- **RISK** The AI-use disclosure paragraph in customer letters is `[synthesized]` wording and needs Compliance sign-off.
- **RISK** PII masking and the prompt-injection scan are rule-based (English, UK formats). They reduce risk and do not remove it.
- **RISK** The fairness slice in the evaluation report is report-only and runs on synthetic data with a generated group mix. It shows the mechanism, not real-world fairness.
- **RISK** Auth is dev-only (`POST /v1/auth/dev-token`). It is not production identity; SSO is deferred (`process-studio/scope-decisions.md` section 3).
- **RISK** `openapi-diff.test.ts` compares method and path only, not request/response schemas.
- **RISK** Workbench intake (T124, `user-decided`) accepts any existing `customer_id` but offers no customer lookup or creation, so a mistyped id is refused with a generic message. Any signed-in role can file a complaint, as the backend allows. Complaints filed this way get the live-run behaviour, including findings F1 to F3 in section 3a. Client-side checks are convenience only.
- **RISK** Deferred by scope: systemic-risk clustering, real dispatch, SSO. Do not add without checking `scope-decisions.md`.
- **RISK** TypeScript is pinned to 6.0.3 on purpose (typescript-eslint 8.74 caps at <6.1). Re-check before bumping.

## 5. Housekeeping

- **DONE** `SAP_SE_AI_Academy_Capstone_Student_Briefing_v1 (4).pptx` added to `.gitignore`.
- **HOUSEKEEPING** GitHub has both `origin/master` (pushed) and `origin/main`. Decide on the default branch and merge or open a PR if it is `main`.
- **DONE** The `.bob/skills` row in `quickstart-validation.md` and the matching line in `quickstart.md` were reworded to say the folder is intentionally tracked (T116).
- **DONE** Added `.gitattributes` (`* text=auto eol=lf`) to stop the LF-to-CRLF warnings. Existing CRLF files are normalised on their next edit, or run `git add --renormalize .` once.
- **HOUSEKEEPING** CI has a CodeQL (SAST) job and `npm audit`, but neither has run on GitHub yet, and no Mend scan is configured (the security policy names Mend). Check the first Actions run after pushing.

## 6. Last known validation (all passing)

`npm run lint` clean; `npm run typecheck` clean (6 projects); `npm test` 630 pass; `npm run test:integration` 104 pass;
`npm run eval` 13 pass; `npm run check:graph` clean; `packages/shared/src/domain` line coverage 100%.
