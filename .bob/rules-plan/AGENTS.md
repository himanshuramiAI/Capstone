# Project Architecture Rules (Non-Obvious Only)
- Pipeline is strictly sequential AGT-01 Triage -> AGT-02 Evidence -> AGT-03 Policy -> AGT-04 Draft; ORC-01 (non-LLM) makes the final STP decision after Draft because composite confidence includes the draft compliance score. Policy only computes a preliminary gate.
- Triage runs before Evidence, so CRM vulnerability flags arrive late: handle via late-detection hard-stop (`VULN_LATE_DETECTION`).
- Budget: 120 s total (20/30/30/30 + 10 orchestrator); timeout/failure -> one retry if time remains, then HITL `AGENT_FAILURE`.
- Only MCP-T04 writes through MCP (audit trail); all other case-state writes go through the backend persistence layer. Agents never hold DB credentials.
- Priority upgrades recompute `sla_due_at` from `received_at`, so upgraded cases may already be overdue by design.
- Re-triage limited to 2 per case; third must escalate. `ESCALATED` is terminal (no investigations workflow).
- First demo slice order: seeded complaint -> Triage/Evidence/Policy with recorded responses -> gate + verified audit chain -> 3 gold precedents -> Draft, STP dispatch, HITL queue, Workbench.
- Unresolved before build: model ids exist in ICA gateway; confirm NC-1/NC-2/NC-3; real letter templates/banned phrases; Verint access method.
