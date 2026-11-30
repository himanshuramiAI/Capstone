# Open items and concerns

Single list of what is still open after commit `1498c33`. Sources: `specs/001-complaints-swarm-slice/tasks.md`,
`specs/001-complaints-swarm-slice/checklists/quickstart-validation.md`, `process-studio/README-implementation.md`
("Items to settle") and the validation runs. All data is synthetic.

Status key: **BLOCKER** = needed before the slice can be called done; **DECISION** = needs a business or owner answer;
**RISK** = known limitation to keep in mind; **HOUSEKEEPING** = small cleanup.

## 1. Open task

| ID | Kind | Item | What to do |
|---|---|---|---|
| T117 | BLOCKER | Quickstart validation is still partial. Done: Podman 6.2.1 runs (not on `PATH`; add it per shell), `.env` exists, the WSL VM has about 6 GB (`%USERPROFILE%\.wslconfig`), the Node 26 base image (`base/Dockerfile`) and the seed image build. Still blocked: `registry.redhat.io/rhel9/postgresql-15` needs `podman login registry.redhat.io` (Red Hat Customer Portal account), so the stack cannot start. | Run `podman login registry.redhat.io`, then `quickstart.md` steps 1-10. Update `checklists/quickstart-validation.md` and tick T117. |

Steps never run: `podman compose up --build`, live Workbench browser flow (scenarios C and D against a running stack),
reset with `podman compose down -v`, container hygiene checks (non-root user, read-only root fs, no `0.0.0.0` listener).
The backend, mocks, mcp, agents and frontend images were not confirmed to build.

## 2. Container and supply chain (partly verified)

- **RISK** The Node 26 base is now built from `base/Dockerfile` on `ubi9/ubi-minimal` (the `ubi9/nodejs-26-minimal` image does not exist); the CI `images` job was changed to do the same. It has not run on GitHub. Locally the base was built from `registry.access.redhat.com` with no signature check. No image has been scanned (Trivy, HIGH/CRITICAL).
- **RISK** Integration tests use in-process PGlite, not the compose PostgreSQL 15. Prisma migrations and the INSERT/SELECT-only app role have not been exercised against a real Postgres.
- **RISK** Compose hardening (limits, healthchecks, tmpfs, `cap_drop`) was checked by parsing the file only.

## 3. Decisions the business or owner must confirm (`process-studio/README-implementation.md`)

1. **DECISION** Model ids: `claude-opus-4-8` and `claude-advantage-assist` are not in the gateway model list. `gemini-3.7-flash` and `claude-sonnet-5-5` are configured instead (`docs/model-card.md`). The model list call returned 200; a live `chat/completions` call has not been run. Confirm the choice.
2. **DECISION** NC-3: not-upheld outcomes route to HITL (`NOT_UPHELD_REVIEW`). Stricter than the stated STP rule; it is a single config switch.
3. **DECISION** NC-1 (legal threat requires Internal Ombudsman) and NC-2 (vulnerable cases floor at Team Lead).
4. **DECISION** Real SRC and Final Response templates and the banned-phrase list. Synthetic versions are used until then.
5. **DECISION** Verint access method and bank authentication standards. Mocks use placeholders.

## 4. Quality limitations to keep in mind

- **RISK** Replay recordings (`agents/recordings/`, 1,200 files + `MANIFEST.json`) are synthetic stand-ins from the seeded oracle, regenerated for the v2 prompts. The evaluation gates (300 cases, 0 vulnerable STP, recall 100%, 300/300 audit chains valid) prove the pipeline and deterministic rules, not live model quality. Re-record against the real gateway (`MODEL_MODE=gateway`), then re-run `npm run eval`.
- **RISK** The AI-use disclosure paragraph in customer letters is `[synthesized]` wording and needs Compliance sign-off.
- **RISK** PII masking and the prompt-injection scan are rule-based (English, UK formats). They reduce risk and do not remove it.
- **RISK** The fairness slice in the evaluation report is report-only and runs on synthetic data with a generated group mix. It shows the mechanism, not real-world fairness.
- **RISK** Auth is dev-only (`POST /v1/auth/dev-token`). It is not production identity; SSO is deferred (`process-studio/scope-decisions.md` section 3).
- **RISK** `openapi-diff.test.ts` compares method and path only, not request/response schemas.
- **RISK** Deferred by scope: systemic-risk clustering, real dispatch, SSO. Do not add without checking `scope-decisions.md`.
- **RISK** TypeScript is pinned to 6.0.3 on purpose (typescript-eslint 8.74 caps at <6.1). Re-check before bumping.

## 5. Housekeeping

- **DONE** `SAP_SE_AI_Academy_Capstone_Student_Briefing_v1 (4).pptx` added to `.gitignore`.
- **HOUSEKEEPING** GitHub has both `origin/master` (pushed) and `origin/main`. Decide on the default branch and merge or open a PR if it is `main`.
- **DONE** The `.bob/skills` row in `quickstart-validation.md` and the matching line in `quickstart.md` were reworded to say the folder is intentionally tracked (T116).
- **DONE** Added `.gitattributes` (`* text=auto eol=lf`) to stop the LF-to-CRLF warnings. Existing CRLF files are normalised on their next edit, or run `git add --renormalize .` once.
- **HOUSEKEEPING** CI has a CodeQL (SAST) job and `npm audit`, but neither has run on GitHub yet, and no Mend scan is configured (the security policy names Mend). Check the first Actions run after pushing.

## 6. Last known validation (all passing)

`npm run lint` clean; `npm run typecheck` clean (6 projects); `npm test` 514 pass; `npm run test:integration` 89 pass;
`npm run eval` 13 pass; `npm run check:graph` clean; `packages/shared/src/domain` line coverage 100%.
