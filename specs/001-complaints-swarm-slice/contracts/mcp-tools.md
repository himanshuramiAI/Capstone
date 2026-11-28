# MCP Tool Contracts

Four MCP servers over Streamable HTTP, each bound to `127.0.0.1` (ports from env: T01 `4201`, T02 `4202`, T03 `4203`,
T04 `4204`). Every call requires `Authorization: Bearer <static service token>` (constant-time compare, token from env)
and a `caller_id`. A call without `caller_id`, or with an unknown one, returns `status: DENIED`. Per-call timeout 5 s;
a caller treats a timeout as `UNAVAILABLE`. Field names are those in `process-studio/mcp-tool-register.md` and
`data-contracts.md`.

Shared `status` values: `OK`, `EMPTY`, `UNAVAILABLE`, `DENIED`, `INVALID_REQUEST`.

Common caller ids: `AGT-01`..`AGT-04`, `ORC-01`, or a reviewer id. Allowed callers per tool are listed below and checked.

## MCP-T01 `secure-query-executor` (read-only)

Allowed callers: `AGT-01`, `AGT-02`, `ORC-01`. Database role: `mcp_ro` (SELECT only; a write attempt must fail and has a test).

Tool `execute_query`

| Input | Type | Rules |
|---|---|---|
| `query_name` | enum | `PG_CUSTOMER_PROFILE`, `PG_PRIOR_COMPLAINTS_90D`, `PG_COMPLAINT_CASE`, `PG_EVIDENCE_FOR_COMPLAINT`, `PG_REVIEW_QUEUE`, `T24_ACCOUNTS`, `T24_TRANSACTIONS`. Anything else is `INVALID_REQUEST`. No raw SQL field exists |
| `params` | object | Validated by a per-query zod schema with `additionalProperties: false` |
| `caller_id` | string | required |
| `complaint_id` | string? | audit context |
| `as_of` | datetime | pipeline clock; bounds the 90-day T24 window |

| Output | Type |
|---|---|
| `status` | shared enum |
| `query_name` | echo |
| `rows` | array of objects (shape per query follows data-model entities or mock shapes) |
| `row_count` | int |
| `window_limited` | bool |
| `source_system` | `POSTGRES` or `T24` |
| `latency_ms` | int |
| `error_detail` | string? (generic text only) |

Per-query parameters: `PG_CUSTOMER_PROFILE {customer_id}`; `PG_PRIOR_COMPLAINTS_90D {customer_id, as_of}`;
`PG_COMPLAINT_CASE {complaint_id}`; `PG_EVIDENCE_FOR_COMPLAINT {complaint_id}`; `PG_REVIEW_QUEUE {queue_level?, status?}`;
`T24_ACCOUNTS {customer_id}`; `T24_TRANSACTIONS {account_id, from, to}`.
Failure modes: T24 503 or timeout -> `UNAVAILABLE`; empty result -> `EMPTY`; unknown query -> `INVALID_REQUEST`.
Ground-truth tables are not reachable from any query (role has no grant).

## MCP-T02 `context-broker-hybrid-query` (read-only)

Allowed callers: `AGT-03`, `AGT-04`.

Tool `hybrid_query`

| Input | Type | Rules |
|---|---|---|
| `query_text` | string | 1..2000 chars |
| `collections` | enum[] | `DISP_RULES`, `PRECEDENTS`, `VULN_TAXONOMY`, `REDRESS_BANDS`, `LETTER_LANGUAGE` |
| `filters` | object? | allow-listed keys: `issue_category`, `disp_rule`, `marker_id`, `precedent_id` |
| `top_k` | int | default 5, max 20 |
| `min_similarity` | number | default 0.50 |
| `caller_id`, `complaint_id` | string | audit context |

| Output | Type |
|---|---|
| `status` | shared enum |
| `hits` | array of `{doc_id, collection, title, snippet, graph_relations[{relation, target_id}], vector_score, graph_score, combined_score, synthetic}` |
| `index_version` | string (SHA-256 of source files) |
| `latency_ms` | int |

`combined_score = 0.6 * vector_score + 0.4 * graph_score`, rounded half-up to 4 places. The three gold precedents
(`PREC-2025-0412`, `PREC-2025-1189`, `PREC-2026-0094`) are always retrievable by `precedent_id` filter.
Index unavailable -> `UNAVAILABLE`; the policy confidence cap then applies and the case routes to HITL.
All precedent hits carry `synthetic: true`.

## MCP-T03 `notification-service` (simulated dispatch)

Allowed callers: `ORC-01`, reviewer ids (through the backend).

Tool `send_notification`

| Input | Type | Rules |
|---|---|---|
| `complaint_id` | string | required |
| `template` | enum | `LETTER_DISPATCH`, `DEADLINE_ALERT`, `P1_ASSIGNMENT`, `REVIEWER_ASSIGNMENT` |
| `channel` | enum | `EMAIL`, `SMS`, `PUSH` |
| `recipient_ref` | string | synthetic reference |
| `letter_id` | string? | required for `LETTER_DISPATCH` |
| `idempotency_key` | string | `complaint_id:letter_id:version` for letters; unique |
| `priority` | enum | `P1`, `P2`, `P3` |

| Output | Type |
|---|---|
| `status` | `SIMULATED_SENT`, `FAILED`, `SUPPRESSED_DUPLICATE`, or shared status |
| `notification_id` | string |
| `simulated` | boolean, always `true` |
| `sent_at` | datetime (pipeline clock) |
| `channel_used` | enum |

Rules: a duplicate `idempotency_key` returns `SUPPRESSED_DUPLICATE` and sends nothing. Customers with `VULN-12` never
get `PUSH`; fallback is the customer's `preferred_channel`, then `EMAIL`. Failure rate is configurable
(`NOTIFY_FAILURE_RATE`, default 0). `FAILED` returns the case to HITL with `DISPATCH_FAILED`. Nothing leaves the host.

## MCP-T04 `audit-logger` (the only MCP writer)

Allowed callers: all components. Database role: `audit_writer` (INSERT and SELECT on `audit_logs` only).

Tool `append`

| Input | Type | Rules |
|---|---|---|
| `complaint_id` | string | required |
| `event_type` | enum | the 24 event types in data-contracts §3 |
| `actor_type` | enum | `AGENT`, `ORCHESTRATOR`, `SYSTEM`, `USER` |
| `actor_id` | string | agent id, `SYSTEM_STP_AUTO`, or reviewer id |
| `actor_role` | Authority? | for `USER` events |
| `payload` | object | must not contain `raw_text` or customer free text beyond the export need |
| `occurred_at` | datetime | pipeline clock |

Output: `status`, `event_id`, `seq`, `prev_hash`, `hash`.
Appends for one complaint are serialised (advisory lock) so `seq` has no gaps. A write failure stops the calling step
and the case goes to HITL with `AUDIT_FAILURE` once the log recovers.

Tool `verify`

| Input | `complaint_id` |
|---|---|
| Output | `valid` (bool), `events_checked` (int), `first_broken_seq` (int?) |

Verification recomputes every hash from genesis (`prev_hash` of event 1 is 64 zeros) and checks `seq` is gap-free.
No update or delete tool exists.

## Contract tests required

- T01: unknown query -> `INVALID_REQUEST`; extra param -> `INVALID_REQUEST`; write via any path fails; T24 503 -> `UNAVAILABLE`.
- T02: gold precedent retrievable by id; scores reproducible for identical input; unavailable index -> `UNAVAILABLE`.
- T03: duplicate key -> `SUPPRESSED_DUPLICATE`; VULN-12 customer never `PUSH`; injected failure -> `FAILED`.
- T04: concurrent appends for one complaint yield gap-free `seq`; altered, deleted and reordered events are detected by `verify`; direct UPDATE or DELETE is rejected.
- All: missing `caller_id` or token -> `DENIED`.
