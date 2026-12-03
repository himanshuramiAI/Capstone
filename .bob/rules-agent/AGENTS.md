# Project Coding Rules (Non-Obvious Only)
- The slice is implemented; build to `specs/001-complaints-swarm-slice/tasks.md` (test tasks first) and the contracts in `process-studio/` (data-contracts, business-rules, agent-register, mcp-tool-register). Check `scope-decisions.md` §3 "deferred" before adding features (no systemic-risk clustering, no real dispatch, no SSO).
- Deterministic domain code goes only in `packages/shared/src/domain/` (no I/O, no workspace imports, 100% line coverage). Its unit tests live in `backend/tests/unit/`. `frontend` may import only `@clearview/shared`; never `agents`/`backend`/`db`. Run `npm run check:graph` after touching any `package.json`.
- Money = integer pence via own BigInt fixed-point; confidence = integer ten-thousandths, half-up. Do not add `decimal.js`, `seedrandom` or `date-fns-tz`; use native `Temporal` (Europe/London).
- Boundary tests required (BR-04): composite 0.8999 vs 0.9000, £150.00 vs £150.01, one marker with perfect scores, 47h59m vs 48h00m. Three gold precedents (`PREC-2025-0412` £60.00, `PREC-2025-1189` £400.00, `PREC-2026-0094` £245.00) must reproduce exactly with zero interest.
- Single test: `npx vitest run <file> --project unit` (projects: `unit`, `contract`, `integration`, `evaluation`). Real commands are listed in root `AGENTS.md` and `README.md`.
- Model calls go through the `ModelClient` port; tests/CI use the replay adapter (`MODEL_MODE=replay`, recordings in `agents/recordings/`). Model ids come from config only.
- Mock bank APIs: deterministic per `customer_id`/`account_id`, configurable latency (zero for unit tests), fault injection (503/empty/timeout), T24 limited to 90 days with `window_limited`. Evidence agent records faults as source status, never fails the pipeline. Fixtures live once in `db/seed/fixtures/` and are shared with `backend/src/mocks`.
- Agents hold no DB credentials; only MCP-T04 writes via MCP. Audit insert must precede the next pipeline step.
- MCP-T03 dispatch idempotency key = `complaint_id` + `letter_id` + `letter.version`; VULN-12 customers never get `PUSH`.
- NC-3 (not-upheld => HITL `NOT_UPHELD_REVIEW`) must be a single config switch.
- Services bind `127.0.0.1` only; never `0.0.0.0`. Never commit `.env`.
- Local Podman runs must use `-f docker-compose.yml -f docker-compose.local-host.yml`; do not "fix" connectivity by rebinding services to `0.0.0.0`. Exact commands are in root `AGENTS.md`.

