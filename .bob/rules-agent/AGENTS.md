# Project Coding Rules (Non-Obvious Only)
- No code exists yet; build to the contracts in `process-studio/` (data-contracts, business-rules, agent-register, mcp-tool-register). Check `scope-decisions.md` §3 "deferred" before adding features (no systemic-risk clustering, no real dispatch, no SSO).
- Gate/SLA/redress/authority/deadline/letter-checklist logic is plain deterministic code, unit-tested at the boundaries in BR-04: composite 0.8999 vs 0.9000, £150.00 vs £150.01, one marker with perfect scores, 47h59m vs 48h00m.
- The three gold precedents (`PREC-2025-0412` £60.00, `PREC-2025-1189` £400.00, `PREC-2026-0094` £245.00) must reproduce exactly with zero interest.
- Model calls need a replay (recorded-response) mode so CI runs without gateway access.
- Mock bank APIs: deterministic per `customer_id`/`account_id`, configurable latency (zero for unit tests), fault injection (503/empty/timeout), T24 limited to 90 days with `window_limited`. Evidence agent records faults as source status, never fails the pipeline.
- MCP-T03 dispatch idempotency key = `complaint_id` + `letter_id` + `letter.version`; VULN-12 customers never get `PUSH`.
- NC-3 (not-upheld => HITL `NOT_UPHELD_REVIEW`) must be a single config switch.
