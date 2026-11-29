# Quickstart validation record (T117) - PARTIAL

Run date context: fixed anchor `2026-03-02T09:00:00Z`, replay mode, Windows host with Node 26.13.1. **No container engine
(Docker or Podman) is installed on this machine and `registry.redhat.io` was not reachable**, so every step that needs
containers was not run. T117 therefore stays open until a clean checkout is validated on a machine with compose.

| Quickstart step | Status | Evidence |
|---|---|---|
| 1 Configure (`.env`) | Not run | `.env.example` exists; `.env` is git-ignored (`git check-ignore .env`) |
| 2 `docker compose up --build` | **Not run** | no container engine; compose file parsed and hardening keys checked only |
| 3 `npm run lint`, `typecheck`, `npm test`, `npm run test:integration` | Passed | 0 lint errors; typecheck clean in all 6 projects; 432 unit+contract tests; 85 integration+security tests. Integration uses in-process PGlite, not the compose Postgres |
| 3 domain coverage | Passed | `packages/shared/src/domain` lines 100% (382/382) |
| 4 Scenario A (gold 0412) | Passed in-process | `pipeline-stp.test.ts`: DISPATCHED, STP, 60.00, `SYSTEM_STP_AUTO`; evaluation gold check exact |
| 5 Scenario B (hard stops) | Passed in-process | `hard-stops.test.ts`, evaluation: 0 vulnerable cases ended in STP |
| 6 Scenario C (reviewer actions) | Passed in-process | `review-api.test.ts`, `review-flow.test.ts`; browser flow not exercised |
| 7 Scenario D (workbench) | Component tests only | `frontend/tests/components/workbench.test.tsx`; not run against a live stack |
| 8 Scenario E (`npm run eval`) | Passed | 13 tests; gates in `backend/tests/evaluation/report.md` (300 cases, 100% deterministic, 0 vulnerable STP, 0 HITL-required STP, recall 100%, 300/300 chains valid, p95 about 1.3 s) |
| 9 hygiene: `npm audit --omit=dev` | Passed | 0 vulnerabilities |
| 9 hygiene: loopback binding | Passed in-process | `hardening.test.ts` (API, mock, MCP bind `127.0.0.1`, unreachable on the external interface) |
| 9 hygiene: container user, read-only fs, no `0.0.0.0` listeners | **Not run** | needs running containers |
| 9 hygiene: `.bob/skills` untracked | **Fails** | `git ls-files .bob/skills` lists tracked skill files; see T116 |
| 10 Reset | Not run | needs compose |

Caveats: the replay recordings are synthetic stand-ins from the seeded oracle (`agents/recordings/MANIFEST.json`), so the
gate results prove the pipeline and the deterministic rules, not live model quality. The base image tag
`registry.redhat.io/ubi9/nodejs-26-minimal:latest` is unconfirmed and no image has been built, scanned or signature-checked.
