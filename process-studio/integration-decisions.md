# Integration Decisions — Clearview Complaints Swarm

Modes: `real` (working implementation), `mock` (deterministic stand-in behind the same interface), `use-existing`, `out-of-scope`. All mode choices below are `user-decided` unless marked otherwise. None of the four bank systems is reachable from the build environment.

## 1. Decision table

| ID | System / boundary | Mode | Used by | Replacement boundary |
|---|---|---|---|---|
| INT-01 | Temenos T24 core banking: `GET /accounts`, `GET /transactions` | mock | AGT-02 Evidence, via MCP-T01 | Replace the mock REST base URL and auth with a real adapter. Response shapes in the data contracts must remain unchanged |
| INT-02 | FIS CAMS: `GET /cards` | mock | AGT-02 Evidence | Same boundary as INT-01 |
| INT-03 | Salesforce FSC CRM: `GET /customers` | mock | AGT-02 Evidence, AGT-01 Triage (customer tier and prior case ids) | Same boundary as INT-01 |
| INT-04 | Verint IVR: `GET /transcripts` | mock | AGT-01 Triage (when `transcript_ref` is present), AGT-02 Evidence | The source documents list no Verint API, so `GET /transcripts` is a `user-decided` endpoint. Replace once the real export or API is confirmed |
| INT-05 | PostgreSQL 15 with Prisma ORM | real | Whole application | Greenfield database in docker-compose; seeded with 300 synthetic complaints |
| INT-06 | MCP-T01 secure-query-executor | real endpoint | AGT-01, AGT-02, ORC-01 | Backend is the real Postgres and the T24 mock |
| INT-07 | MCP-T02 context-broker-hybrid-query | real endpoint | AGT-03, AGT-04 | Backed by a graph and vector index over exported Context Studio material (see 3) |
| INT-08 | MCP-T03 notification-service | real endpoint, simulated dispatch | ORC-01, Workbench approve action | Delivery is simulated. Replace the simulator with real Email, SMS and Push providers |
| INT-09 | MCP-T04 audit-logger | real endpoint, real persistence | All components | Writes the hash-chained `audit_logs` table |
| INT-10 | Monitoring Workbench HITL queue | build (part of the application) | Reviewers | The source names the Workbench as the HITL location but documents no interface, so it is built here |
| INT-11 | Complaint intake channels (call centre, branch, mobile app, email, social media) | out-of-scope | n/a | A single intake API accepts complaints. `channel` is a data attribute. No channel integrations |
| INT-12 | Letter dispatch (email, SMS, push, post) | out-of-scope as real delivery | n/a | Covered by INT-08 simulation. The source names no current dispatch channel |

## 2. Mock REST API implications

- **Determinism:** responses are a pure function of the request parameters and a fixed seed. The same complaint id gives the same evidence on every run. Without this the ground-truth evaluation cannot work.
- **Keys:** every mock is keyed by the synthetic `customer_id` and `account_id` used in the seed, so seeded complaints always find their evidence.
- **Latency simulation:** each mock adds a configurable delay, default 50–400 ms `[inferred]`, so the latency budget is exercised realistically. A zero-delay mode exists for unit tests.
- **Fault injection:** a request header or environment switch `[inferred]` makes any mock return `503` (source unavailable), an empty result, or a timeout for chosen complaints. The Evidence agent must record these as source status values (`UNAVAILABLE`, `EMPTY`), never fail the pipeline. At least 12 seeded complaints carry injected faults (see data contracts).
- **T24 history window:** `GET /transactions` serves only the last 90 days relative to the pipeline clock. Older requests return an empty window with a `window_limited` flag. This is source-stated and must be preserved, because it reduces evidence completeness for old complaints.
- **Authentication:** a static bearer token held in environment variables `[inferred]`. This is a placeholder for the real service-account or OAuth flows, which are unknown (`open-question`; the source documents no authentication for any system).
- **Clock:** all components read time from one injectable clock. Seeded `received_at` values and deadline arithmetic are relative to a fixed seed anchor timestamp in configuration. This lets the suite assert deadline alerts exactly.

## 3. Context Studio and precedent store

- **Source-stated:** a 3-year archive of 2,400 upheld cases with ruling rationale and FOS appeal outcomes exists at the bank. Only three gold-standard precedents are documented (see business rules). The archive itself is not available.
- **Decision:** `/context-studio/` holds a synthetic stand-in archive `[inferred]` of at least 200 precedent records, including the three gold precedents verbatim, the DISP rule texts, the 13-marker taxonomy and the D&I bands. The context broker builds its graph and vector index from that folder.
- **Open question:** whether a live Context Studio instance is reachable at build time. Default: use the local export. The broker interface must not change if the live instance replaces it.
- Synthetic precedents must be labelled synthetic and never be presented to a reviewer as real FOS outcomes.

## 4. Database and seed expectations

- Seven source-stated tables: `complaints`, `customers`, `evidence_records`, `policy_assessments`, `redress_decisions`, `human_reviews`, `audit_logs`.
- Additional tables are permitted `[inferred]` for letters, simulated notifications, the precedent archive and ground truth. Ground truth must live apart from the application tables so agents can never read expected answers.
- The seed produces 300 synthetic complaints with the mix defined in the data contracts, and is idempotent and reproducible from a fixed random seed.
- Seeded complaints start as `RECEIVED`. A batch runner processes them through the real pipeline. A convenience command that seeds and then runs a subset `[inferred]` so the Workbench is populated on first launch is acceptable.

## 5. Environment and credential assumptions

| Item | Assumption | State |
|---|---|---|
| Model access | `gemini-3.7-flash` (fast) and `claude-sonnet-5-5` (strong) are reachable through the ICA gateway, which speaks OpenAI-style `chat/completions`. Credentials are supplied by environment variables. The earlier ids `claude-opus-4-8` and `claude-advantage-assist` were not in the gateway model list | user-decided (models); open-question (live chat call not yet confirmed) |
| Network | Only local containers plus the model gateway. No bank network access | inferred |
| Replay mode | A recorded-response mode for agent model calls lets CI run the deterministic suite without model access | inferred |
| Data | Synthetic only. No production data in any environment | source-stated intent, inferred enforcement |

## 6. Integration risks

- The real Verint transcript access is unknown. If it only offers batch export, Triage and Evidence cannot use it at intake time, so the mock's synchronous interface may be optimistic.
- The real T24 may not support the account-level filters the mock offers. The adapter must meet the mock's contract, not the reverse.
- Real systems will not give deterministic latency. The 2-minute target needs re-measurement outside the mock environment.
