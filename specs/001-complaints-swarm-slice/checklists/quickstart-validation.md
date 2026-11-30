# Quickstart validation record (T117) - PARTIAL

Run date context: fixed anchor `2026-03-02T09:00:00Z`, replay mode, Windows host with Node 26.13.1. Every step that needs
containers was not run. T117 therefore stays open until a clean checkout is validated with Podman and compose.

Podman environment check on the Windows host (latest pass): Podman 6.2.1 is installed at
`%LOCALAPPDATA%\Programs\Podman` (not on `PATH`; add it per shell). The WSL machine `podman-machine-default` now has about
6 GB (`%USERPROFILE%\.wslconfig` `memory=6GB`; `podman machine set --memory` is unsupported for WSL machines). `.env` exists
(git-ignored). `localhost/clearview-node:26` builds from `base/Dockerfile` (Node v26.13.1, UID 1001, `Temporal` present),
using `registry.access.redhat.com/ubi9/ubi-minimal` because no `registry.redhat.io` login exists. The seed image
(`localhost/clearview-seed:local`) builds. The backend, mocks, mcp, agents and frontend image builds were started and not
confirmed. `podman compose` resolves to the external provider `docker-compose` v5.8.1.
**Remaining blocker for step 2:** `registry.redhat.io/rhel9/postgresql-15` requires `podman login registry.redhat.io` with a
Red Hat Customer Portal account; it is not on `registry.access.redhat.com`. No stack has been started.

| Quickstart step | Status | Evidence |
|---|---|---|
| 1 Configure (`.env`) | Done | `.env` exists and is git-ignored (`git check-ignore .env`) |
| 2 `podman compose up --build` | **Not run** | Blocked: Postgres image needs `podman login registry.redhat.io`. Base and seed images build |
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
| 9 hygiene: `.bob/skills` untracked | Superseded | User decided `.bob/skills` is intentionally tracked and pushed (T116); the quickstart check should be dropped or reversed when T117 is re-run |
| 10 Reset (`podman compose down -v`) | Not run | needs Podman compose |

Caveats: the replay recordings are synthetic stand-ins from the seeded oracle (`agents/recordings/MANIFEST.json`), so the
gate results prove the pipeline and the deterministic rules, not live model quality. `ubi9/nodejs-26-minimal` does not
exist; the Node 26 base is built from `base/Dockerfile`. No image has been scanned or signature-checked.
