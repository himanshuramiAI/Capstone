# MCP Tool Register — Clearview Complaints Swarm

All four tools are **real MCP endpoints** hosted as ICA Agentic Studio MCP servers (`user-decided`). The source names the four tools and gives no I/O, so every schema below is `[synthesized]` and defines the minimum contract. Field names are canonical and shared with the data contracts.

## Routing rules across all tools

| Rule | Detail | State |
|---|---|---|
| Direct REST for three mocks | MCP-T01 reaches **Postgres and the T24 mock only**, as the user specified. Agents call the CAMS, Salesforce FSC and Verint mocks as plain REST clients, not through MCP | user-decided + inferred |
| Caller identity | Every call carries `caller_id` (an agent id, `ORC-01`, or a reviewer id) and `complaint_id` where one applies. Calls without them are rejected with `DENIED` | inferred |
| Authentication | Static service token from environment variables. Production identity is an open-question | Default for MVP |
| Determinism | With model calls in replay mode, every tool returns identical output for identical input | inferred |
| Case-state writes | Case state, agent outputs and decisions are written by the backend persistence layer. MCP-T04 is the only MCP tool that writes, and only to the audit trail | inferred |
| Timeouts | 5 s per call default `[inferred]`; the caller treats a timeout as `UNAVAILABLE` | inferred |

Shared `status` values: `OK`, `EMPTY`, `UNAVAILABLE`, `DENIED`, `INVALID_REQUEST`.

## MCP-T01 secure-query-executor

**Mode:** real endpoint. **Backend:** real PostgreSQL 15, plus the T24 mock REST (INT-01).
**Purpose in the build:** the only governed read path to case data and T24 evidence. It exists so that agents never hold database credentials or free-form query power.

**Inputs**

| Field | Type | Description |
|---|---|---|
| `query_name` | enum | Allow-listed query. No raw SQL is accepted (see list below) |
| `params` | object | Named parameters for that query. Validated against a per-query parameter list |
| `caller_id` | str | Calling component |
| `complaint_id` | Optional[str] | Case context for audit |
| `as_of` | datetime | Pipeline clock; bounds the 90-day T24 window |

Allow-listed queries `[inferred]`: `PG_CUSTOMER_PROFILE`, `PG_PRIOR_COMPLAINTS_90D` (customer id, as_of), `PG_COMPLAINT_CASE`, `PG_EVIDENCE_FOR_COMPLAINT`, `PG_REVIEW_QUEUE`, `T24_ACCOUNTS` (customer id), `T24_TRANSACTIONS` (account id, from, to).

**Outputs**

| Field | Type | Description |
|---|---|---|
| `status` | enum | Shared status values |
| `query_name` | enum | Echo |
| `rows` | [object] | Result rows; shape per query follows the data contract entity or the T24 mock shape |
| `row_count` | int | |
| `window_limited` | bool | True when a T24 request reached beyond 90 days and was truncated |
| `source_system` | enum | `POSTGRES` or `T24` |
| `latency_ms` | int | Recorded in the Agent Execution Monitor |
| `error_detail` | Optional[str] | Present for non-`OK` and non-`EMPTY` statuses |

**Side effects:** none (read-only database role for this tool). **Failure modes:** T24 `503` → `UNAVAILABLE`; unknown `query_name` → `INVALID_REQUEST`; a write attempt is impossible by design and must be covered by a test.
**Replacement boundary:** swap the T24 mock for a real adapter; query names and output shapes stay.

## MCP-T02 context-broker-hybrid-query

**Mode:** real endpoint. **Backend:** graph plus vector index over the `/context-studio/` export (see integration decisions).
**Purpose:** retrieves DISP rule text, D&I band definitions, the vulnerability taxonomy, precedents and approved letter language. It combines graph relations (rule ↔ precedent ↔ marker ↔ outcome) with semantic similarity.

**Inputs**

| Field | Type | Description |
|---|---|---|
| `query_text` | str | Natural-language or structured query |
| `collections` | [enum] | `DISP_RULES`, `PRECEDENTS`, `VULN_TAXONOMY`, `REDRESS_BANDS`, `LETTER_LANGUAGE` |
| `filters` | Optional[object] | For example `issue_category`, `disp_rule`, `marker_id` |
| `top_k` | int | Default 5 `[inferred]` |
| `min_similarity` | float | Default 0.50 `[inferred]` |
| `caller_id`, `complaint_id` | str | Audit context |

**Outputs**

| Field | Type | Description |
|---|---|---|
| `status` | enum | Shared status values |
| `hits` | [Hit] | See below |
| `index_version` | str | Version of the index, recorded with the case for reproducibility |
| `latency_ms` | int | |

`Hit`: `doc_id` (str), `collection` (enum), `title` (str), `snippet` (str), `graph_relations` ([{`relation`, `target_id`}]), `vector_score` (float 0–1), `graph_score` (float 0–1), `combined_score` (float 0–1), `synthetic` (bool).
`combined_score` is `0.6 × vector_score + 0.4 × graph_score` `[inferred]`. Policy's precedent similarity (BR-08) uses `combined_score`.

**Side effects:** none. **Failure modes:** index unavailable → `UNAVAILABLE`. The Policy agent then cannot confirm a precedent, so BR-08 caps its confidence and the case routes to HITL. The three gold precedents must always be retrievable by their ids.

## MCP-T03 notification-service

**Mode:** real endpoint, **simulated dispatch**. Nothing leaves the environment.
**Purpose:** records and simulates Email, SMS and Push dispatch for customer letters and internal alerts. Letter dispatch by a real provider is out of scope.

**Inputs**

| Field | Type | Description |
|---|---|---|
| `complaint_id` | str | |
| `template` | enum | `LETTER_DISPATCH`, `DEADLINE_ALERT`, `P1_ASSIGNMENT`, `REVIEWER_ASSIGNMENT` |
| `channel` | enum | `EMAIL`, `SMS`, `PUSH` |
| `recipient_ref` | str | Synthetic customer or reviewer-role reference |
| `letter_id` | Optional[str] | Required for `LETTER_DISPATCH` |
| `idempotency_key` | str | `complaint_id` + `letter_id` + `letter.version` for letters. Duplicate keys must not send twice |
| `priority` | enum Priority | |

**Outputs**

| Field | Type | Description |
|---|---|---|
| `status` | enum | `SIMULATED_SENT`, `FAILED`, `SUPPRESSED_DUPLICATE`, plus shared statuses |
| `notification_id` | str | |
| `simulated` | bool | Always true in this build |
| `sent_at` | datetime | Pipeline clock time |
| `channel_used` | enum | Channel actually used |

**Side effects:** writes a simulated-notification record and, through ORC-01, an audit event. **Rules:** letters for customers with marker VULN-12 (digital exclusion) must not use `PUSH`; the channel falls back to the customer's `preferred_channel`, then `EMAIL`. A simulated provider failure rate is configurable and defaults to 0 `[inferred]`. A `FAILED` dispatch returns the case to HITL with reason `DISPATCH_FAILED`.
**Replacement boundary:** replace the simulator with real providers behind the same inputs.

## MCP-T04 audit-logger

**Mode:** real endpoint, real persistence to `audit_logs`.
**Purpose:** appends hash-chained events and verifies chains. The user asked for tamper-proof entries; the build can guarantee **tamper-evidence** plus insert-only database permissions. Cryptographic anchoring outside the database is not in scope (`deferred`).

**Operation `append` inputs**

| Field | Type | Description |
|---|---|---|
| `complaint_id` | str | |
| `event_type` | enum | Event list in data contracts |
| `actor_type` | enum | `AGENT`, `ORCHESTRATOR`, `SYSTEM`, `USER` |
| `actor_id` | str | Agent id, `SYSTEM_STP_AUTO`, or reviewer id |
| `actor_role` | Optional[enum Authority] | For `USER` events |
| `payload` | object | Event body. Must not contain raw customer free text beyond what the audit export needs `[inferred]` |
| `occurred_at` | datetime | Pipeline clock time |

**Operation `append` outputs:** `status`, `event_id`, `seq` (int, 1-based per complaint), `prev_hash`, `hash`.
**Operation `verify` inputs:** `complaint_id`. **Outputs:** `valid` (bool), `events_checked` (int), `first_broken_seq` (Optional[int]).

**Side effects:** one insert. No update or delete operation exists. The application database role has `INSERT` and `SELECT` on `audit_logs` only. **Failure modes:** a write failure must stop the pipeline step that triggered it (no un-audited decision); the case goes to HITL with reason `AUDIT_FAILURE` once the log recovers. Concurrent appends for one complaint must serialise so `seq` has no gaps.
