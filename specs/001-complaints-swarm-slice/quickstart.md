# Quickstart: Clearview Complaints Swarm — Vertical Slice

Validation guide for the finished slice. It is a run and check guide only; implementation details live in
`tasks.md`. Contract and data references: [data-model.md](./data-model.md), [contracts/](./contracts/).

## Prerequisites

- Node.js 26.x and npm 11 or newer (checked: 26.13.1 installed).
- Podman v5 or newer with compose support (**not installed on the planning machine; install it before step 2**). On Windows run
  `podman machine init` then `podman machine start`. `podman compose` needs a compose provider (`podman-compose` or `docker-compose`) on the PATH.
- Registry access to `registry.redhat.io` (`podman login registry.redhat.io`).
- A model gateway is needed to run the stack (`MODEL_GATEWAY_URL`, `MODEL_GATEWAY_TOKEN`, `MODEL_ID_STRONG`). Validation, CI and `npm run eval` need none: they use the built-in synthetic oracle.

## 1. Configure

```powershell
Copy-Item .env.example .env        # .env is git-ignored; never commit it
# Edit .env and set strong random values for:
#   POSTGRES_PASSWORD, APP_RW_PASSWORD, AUDIT_WRITER_PASSWORD, MCP_RO_PASSWORD, EVAL_RO_PASSWORD,
#   JWT_SIGNING_SECRET (>= 32 random bytes), MCP_SERVICE_TOKEN, MOCK_SERVICE_TOKEN,
#   MODEL_GATEWAY_URL, MODEL_GATEWAY_TOKEN (plus MODEL_ID_FAST and MODEL_ID_STRONG)
# Keep: DEV_AUTH_ENABLED=true, CLOCK_MODE=fixed
```
Optional, live demo only: set `DEMO_STEP_PAUSE_MS=2000` (0 to 10000, pause after each agent starts so the monitor shows progress), then restart the stack. Run the five demo cases from the Manager-only "Run demo cases" panel, or check them with `scripts/e2e-demo.ps1`.



Generate secrets with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.

## 2. Start everything with one command

```powershell
podman compose up --build
```

Expected: PostgreSQL healthy, migrations applied, seed job exits 0 after inserting 300 complaints (all `RECEIVED`),
backend on `http://127.0.0.1:4000`, workbench on `http://127.0.0.1:3000`. All published ports are bound to 127.0.0.1.

## 3. Unit and contract tests (no containers needed except Postgres for integration)

```powershell
npm ci
npm run lint
npm run typecheck
npm test                              # unit + contract
npm run test:integration              # needs the compose Postgres
```

Expected: all green. The named tests must exist and pass:

| Test | Proves |
|---|---|
| `gate.boundary` composite 0.8999 vs 0.9000 | SC-008 |
| `gate.boundary` redress 150.00 vs 150.01 | SC-008, FR-020 |
| `gate.boundary` deadline 47h59m vs 48h00m | SC-008, FR-032 |
| `gate.boundary` one marker with perfect scores | SC-003 |
| `redress.gold` three precedents | SC-006 |
| `mcp-t01.write-denied` | constitution V |
| `audit.tamper` altered, deleted, reordered | SC-007 |
| `review.authority-refused` Analyst on Manager case | US3 sc.1 |
| `notify.idempotent` and `notify.vuln12-no-push` | FR-022 |

## 4. Scenario A: automatic resolution (US1)

```powershell
# Get a Manager token (dev only)
$t = (Invoke-RestMethod -Method Post http://127.0.0.1:4000/v1/auth/dev-token -ContentType application/json -Body '{"role":"MANAGER"}').token
$h = @{ Authorization = "Bearer $t" }
# Run the seeded gold case PREC-2025-0412 through the pipeline
Invoke-RestMethod -Method Post http://127.0.0.1:4000/v1/batch/run -Headers $h -ContentType application/json -Body '{"limit":1}'
Invoke-RestMethod http://127.0.0.1:4000/v1/complaints/CMP-GOLD-0412 -Headers $h
```

Expected: `status: DISPATCHED`, `route: STP`, `total_redress: "60.00"`, `approval_basis: SYSTEM_STP_AUTO`, pipeline elapsed under
120 000 ms, and `GET /v1/complaints/CMP-GOLD-0412/audit` shows `verification.valid: true`.

## 5. Scenario B: hard stops (US2)

Process `CMP-GOLD-0094` (bereavement, VULN-05) and any seeded legal-threat case. Expected: `priority: P1`, `route: HITL`,
`gate_reasons` includes `VULNERABILITY` or `LEGAL_THREAT`, `required_authority` is `TEAM_LEAD` (245.00) and
`INTERNAL_OMBUDSMAN` respectively, guardrail banner present in the workbench with no dismiss control.

## 6. Scenario C: reviewer actions (US3)

1. Workbench at `http://127.0.0.1:3000`, choose role `ANALYST`, open `CMP-GOLD-0094`: approve control hidden.
2. `POST /v1/reviews/CMP-GOLD-0094/approve` with the Analyst token: expect `403 INSUFFICIENT_AUTHORITY` and a refusal row in the audit trail.
3. Switch to `TEAM_LEAD`, approve: expect `DISPATCHED`, `approval_basis: HUMAN_TEAM_LEAD`.
4. Try a redress override with a 10-character note: expect `400`.
5. Request a re-triage three times on one case: the third returns `409 RETRIAGE_LIMIT_REACHED`.

## 7. Scenario D: workbench (US4)

Check the five KPI cards, filters (P1, vulnerable, channel), the six-tab case detail, the stage monitor with running total
against 120 s, composite confidence with four weighted components, G1 to G8 pass or fail, and audit hash status.

### Filing complaints from the workbench (T124)

The "New complaint" panel files a complaint with the form, or from up to 10 JSON files at once (one complaint per file, 256 KB
each). Each file is sent to `POST /v1/complaints` in turn, and the case appears in the list as `RECEIVED` and then runs through
the pipeline. The `customer_id` must already exist (seeded ids look like `CUST-000001`); an unknown id is refused with a
generic reason. Example file (synthetic):

```json
{
  "customer_id": "CUST-000001",
  "channel": "EMAIL",
  "raw_text": "I was charged twice for the same card payment on 14 February and want the duplicate refunded."
}
```

Allowed fields: `customer_id`, `channel` (`CALL_CENTRE`, `BRANCH`, `MOBILE_APP`, `EMAIL`, `SOCIAL_MEDIA`), `raw_text` (up to
10,000 characters), and optional `transcript_ref` (`CALL_CENTRE` only) and `received_at` (UTC, not in the future). Unknown
fields are refused. Cases filed this way behave as in the live run, including the findings F1 to F3 in `docs/model-card.md`.



## 8. Scenario E: full evaluation (US5)

```powershell
npm run eval            # synthetic oracle model; no network
```

Expected report (written to `backend/tests/evaluation/report.md`) shows: deterministic rules 100% match; vulnerable cases ending
in STP = 0; HITL-required cases ending in STP = 0; marker recall >= 95% at triage and 100% after merge; confusion matrices for
route and authority; p95 latency under 120 s; all 300 audit chains valid; three gold precedents exact.

## 9. Security and hygiene checks before sign-off

- `git status` shows no `.env` and no `node_modules` committed. (`.bob/skills` is intentionally tracked; user-decided under T116.)
- `podman ps` shows every container running; `podman inspect --format '{{.Config.User}} {{.HostConfig.ReadonlyRootfs}}' <container>` shows a non-root user and `true` for each.
- `Get-NetTCPConnection -State Listen | Where-Object LocalPort -in 3000,4000,4101,4102,4103,4104,4201,4202,4203,4204,5432` shows `127.0.0.1` only, never `0.0.0.0`.
- `npm audit --omit=dev` reports no high or critical findings; the dependency scan in CI is green.

## 10. Reset

```powershell
podman compose down -v      # removes the database volume; the next `up` reseeds identically
```
