# Clearview Retail Bank plc – IT Landscape, APIs & MCP Tools
- **Temenos T24 Core Banking (CBS):** Stores account balances, overdraft status, fee ledger, and 90-day transaction history. Exposes `GET /accounts` and `GET /transactions`.
- **FIS CAMS:** Stores debit/credit card authorisations, merchant IDs, ATM dispense logs, and chargeback dispute records. Exposes `GET /cards`.
- **Salesforce FSC CRM:** Stores customer KYC tier, prior complaint case history, interaction logs, and vulnerability flags. Exposes `GET /customers`.
- **Verint IVR:** Stores contact centre call recordings and speech-to-text transcripts.
- **PostgreSQL 15 Complaints Data Layer (Prisma ORM):** Normalised relational tables (`complaints`, `customers`, `evidence_records`, `policy_assessments`, `redress_decisions`, `human_reviews`, `audit_logs`) seeded with 300 synthetic complaints.
- **4-Agent Orchestration Pipeline:**
  1. **Triage Agent:** Extracts intent, assigns P1/P2/P3 SLA, scores sentiment, applies channel weighting, screens 13 vulnerability markers.
  2. **Evidence Agent:** Queries Temenos T24, FIS CAMS, Salesforce FSC, and Verint IVR, recording source availability.
  3. **Policy Agent:** Matches FCA DISP rules, calculates redress, checks precedents, evaluates STP vs HITL gates.
  4. **Draft Agent:** Writes customer resolution letter (SRC or Final Response), packages redress, builds audit trail, triggers dispatch or HITL review.
- **4 MCP Tools:** `secure-query-executor`, `context-broker-hybrid-query`, `notification-service`, `audit-logger`.