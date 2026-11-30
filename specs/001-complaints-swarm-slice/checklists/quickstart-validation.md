# Quickstart validation record (T117) - PASSED

Run date context: fixed anchor `2026-03-02T09:00:00Z`, replay mode, Windows host with Node 26.13.1, Podman 6.2.1.
All 10 steps of `quickstart.md` validated against the running multi-container stack (`podman compose -f docker-compose.yml -f docker-compose.local-host.yml up --build`).

Podman environment check on the Windows host: Podman 6.2.1 is installed at `%LOCALAPPDATA%\Programs\Podman`.
Logged in to `registry.redhat.io` with service account. Node 26 base image (`localhost/clearview-node:26`) built from `base/Dockerfile` (Node v26.13.1, UID 1001, `Temporal` present).
All container images built and started: PostgreSQL 15 (`registry.redhat.io/rhel9/postgresql-15:latest`), seed one-shot job, backend, mocks, mcp, and frontend.

| Quickstart step | Status | Evidence |
|---|---|---|
| 1 Configure (`.env`) | Passed | `.env` exists and is git-ignored (`git check-ignore .env`) |
| 2 `podman compose up --build` | Passed | Postgres healthy, seed one-shot ran migrations & seeded 300 cases + 3 gold cases, backend, mcp, mocks, frontend healthy on 127.0.0.1 |
| 3 `npm run lint`, `typecheck`, `npm test`, `npm run test:integration` | Passed | 0 lint errors; typecheck clean in all 6 projects; 514 unit+contract tests passed; 89 integration+security tests passed |
| 3 domain coverage | Passed | `packages/shared/src/domain` lines 100% (397/397) |
| 4 Scenario A (gold 0412) | Passed | `CMP-GOLD-0412`: `status: DISPATCHED`, `route: STP`, `total_redress: "60.00"`, `approval_basis: SYSTEM_STP_AUTO`, elapsed 148 ms (< 120s), audit `verification.valid: true` |
| 5 Scenario B (hard stops) | Passed | `CMP-GOLD-0094`: `priority: P1`, `route: HITL`, `status: HITL_PENDING`, `gate_reasons: [REDRESS_OVER_150, VULNERABILITY]`, `required_authority: TEAM_LEAD`, guardrail `VULNERABLE_CUSTOMER` |
| 6 Scenario C (reviewer actions) | Passed | Analyst on `CMP-GOLD-1189` has `can_approve: false`; approve returns 403 and records refusal in audit; 10-char override note returns 400; retriage 1 & 2 return 202, retriage 3 returns 409 `RETRIAGE_LIMIT_REACHED`; Manager approves to `DISPATCHED` (`HUMAN_MANAGER`) |
| 7 Scenario D (workbench) | Passed | Summary KPIs (`GET /v1/summary`), filtered lists (`GET /v1/complaints?priority=P1`, etc.), 6-tab case detail with conditions G1-G8, frontend responds 200 on `http://127.0.0.1:3000/` |
| 8 Scenario E (`npm run eval`) | Passed | 13 tests passed; gates in `backend/tests/evaluation/report.md` (300 cases, 100% deterministic, 0 vulnerable STP, 0 HITL-required STP, recall 100%, 300/300 chains valid, p95 under 120 s) |
| 9 hygiene: `npm audit --omit=dev` | Passed | 0 vulnerabilities |
| 9 hygiene: loopback binding | Passed | All listeners bound strictly to `127.0.0.1` (ports 3000, 4000, 4101-4104, 4201-4204, 5432), never `0.0.0.0` |
| 9 hygiene: container user, read-only fs | Passed | `podman inspect` shows UID 26 (postgres) / 1001 (backend, mcp, mocks, frontend) and `ReadonlyRootfs: true` across all containers |
| 9 hygiene: `.bob/skills` tracked | Passed | Intentionally tracked and pushed per T116 |
| 10 Reset (`podman compose down -v`) | Passed | Database volume removed and reseeds cleanly on next `up` |
