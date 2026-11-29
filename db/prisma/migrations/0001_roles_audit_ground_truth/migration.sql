-- 0001_roles_audit_ground_truth
-- Tables mirror db/prisma/schema.prisma; this migration adds what Prisma cannot express:
-- least-privilege roles and grants, the append-only audit trigger, CHECK constraints from data-model.md,
-- the priority-downgrade trigger and the ground_truth schema (readable only by eval_ro).
-- Roles are created NOLOGIN here; deployment sets LOGIN and passwords from environment variables (never in SQL).

-- ---------------------------------------------------------------- enums
CREATE TYPE "Channel" AS ENUM ('CALL_CENTRE','BRANCH','MOBILE_APP','EMAIL','SOCIAL_MEDIA');
CREATE TYPE "CustomerTier" AS ENUM ('STANDARD','PREMIER','WEALTH','SME');
CREATE TYPE "IssueCategory" AS ENUM ('DUPLICATE_CHARGES_FEES','ATM_PAYMENT_FAILURE','UNAUTHORISED_TRANSACTION','MORTGAGE_LOAN_DISPUTE','ACCOUNT_CLOSURE_SWITCHING','DATA_PRIVACY');
CREATE TYPE "Priority" AS ENUM ('P1','P2','P3');
CREATE TYPE "Sentiment" AS ENUM ('NEGATIVE','NEUTRAL','POSITIVE');
CREATE TYPE "Source" AS ENUM ('T24','CAMS','CRM','VERINT');
CREATE TYPE "SourceStatus" AS ENUM ('AVAILABLE','EMPTY','UNAVAILABLE','NOT_REQUIRED');
CREATE TYPE "DispRule" AS ENUM ('DISP_1_4','DISP_1_5','DISP_1_6');
CREATE TYPE "Outcome" AS ENUM ('UPHELD','PARTIALLY_UPHELD','NOT_UPHELD');
CREATE TYPE "DiBand" AS ENUM ('NONE','MINOR','MODERATE','SEVERE');
CREATE TYPE "Authority" AS ENUM ('ANALYST','TEAM_LEAD','MANAGER','INTERNAL_OMBUDSMAN');
CREATE TYPE "ApprovalBasis" AS ENUM ('SYSTEM_STP_AUTO','HUMAN_ANALYST','HUMAN_TEAM_LEAD','HUMAN_MANAGER','HUMAN_INTERNAL_OMBUDSMAN');
CREATE TYPE "Route" AS ENUM ('STP','HITL');
CREATE TYPE "LetterType" AS ENUM ('SRC','FINAL_RESPONSE');
CREATE TYPE "GateReason" AS ENUM ('LOW_CONFIDENCE','REDRESS_OVER_150','VULNERABILITY','LEGAL_THREAT','DEADLINE_ALERT','NOT_UPHELD_REVIEW','AGENT_FAILURE','AUDIT_FAILURE','DISPATCH_FAILED','LETTER_COMPLIANCE_FAIL');
CREATE TYPE "CaseStatus" AS ENUM ('RECEIVED','TRIAGED','EVIDENCED','POLICY_ASSESSED','DRAFTED','GATE_EVALUATED','STP_APPROVED','HITL_PENDING','IN_REVIEW','HUMAN_APPROVED','DISPATCHED','RETRIAGE_REQUESTED','ESCALATED','PIPELINE_FAILED');
CREATE TYPE "ReviewStatus" AS ENUM ('PENDING','IN_REVIEW','APPROVED','ESCALATED','RETRIAGE_REQUESTED');
CREATE TYPE "MarkerSource" AS ENUM ('TRIAGE','CRM','REVIEWER');
CREATE TYPE "ActorType" AS ENUM ('AGENT','ORCHESTRATOR','SYSTEM','USER');
CREATE TYPE "ReviewActionType" AS ENUM ('APPROVE','OVERRIDE','EDIT_LETTER','RETRIAGE','ESCALATE','REFUSED');

-- ---------------------------------------------------------------- tables
CREATE TABLE customers (
  customer_id             TEXT PRIMARY KEY,
  tier                    "CustomerTier" NOT NULL,
  display_name            TEXT NOT NULL,
  kyc_tier                TEXT NOT NULL,
  preferred_channel       TEXT NOT NULL,
  crm_vulnerability_flags TEXT[] NOT NULL DEFAULT '{}',
  prior_complaint_ids     TEXT[] NOT NULL DEFAULT '{}',
  account_ids             TEXT[] NOT NULL DEFAULT '{}'
);

CREATE TABLE complaints (
  complaint_id              TEXT PRIMARY KEY,
  customer_id               TEXT NOT NULL REFERENCES customers(customer_id),
  channel                   "Channel" NOT NULL,
  received_at               TIMESTAMPTZ(6) NOT NULL,
  raw_text                  TEXT NOT NULL,
  transcript_ref            TEXT,
  issue_category            "IssueCategory",
  intent_summary            TEXT,
  sentiment_score           NUMERIC(3,2),
  sentiment_label           "Sentiment",
  priority                  "Priority",
  p1_triggers               TEXT[] NOT NULL DEFAULT '{}',
  sla_due_at                TIMESTAMPTZ(6),
  src_due_at                TIMESTAMPTZ(6),
  fca_final_response_due_at TIMESTAMPTZ(6),
  deadline_alert            BOOLEAN NOT NULL DEFAULT false,
  legal_threat              BOOLEAN NOT NULL DEFAULT false,
  hardship_lockout          BOOLEAN NOT NULL DEFAULT false,
  repeat_within_90d         BOOLEAN NOT NULL DEFAULT false,
  status                    "CaseStatus" NOT NULL DEFAULT 'RECEIVED',
  route                     "Route",
  gate_reasons              "GateReason"[] NOT NULL DEFAULT '{}',
  composite_confidence      NUMERIC(5,4),
  triage_confidence         NUMERIC(5,4),
  total_redress             NUMERIC(12,2),
  required_authority        "Authority",
  approval_basis            "ApprovalBasis",
  retriage_count            INTEGER NOT NULL DEFAULT 0,
  created_at                TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at                TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

  CONSTRAINT complaints_id_format CHECK (complaint_id ~ '^CMP-([0-9]{6}|GOLD-[0-9]{4})$' OR complaint_id ~ '^CMP-[0-9a-fA-F-]{36}$'),
  CONSTRAINT complaints_raw_text_len CHECK (char_length(raw_text) BETWEEN 1 AND 10000),
  CONSTRAINT complaints_intent_len CHECK (intent_summary IS NULL OR char_length(intent_summary) <= 280),
  CONSTRAINT complaints_sentiment_range CHECK (sentiment_score IS NULL OR sentiment_score BETWEEN -1 AND 1),
  CONSTRAINT complaints_sentiment_label CHECK (
    sentiment_label IS NULL OR sentiment_score IS NULL
    OR (sentiment_label = 'NEGATIVE' AND sentiment_score <= -0.25)
    OR (sentiment_label = 'POSITIVE' AND sentiment_score >= 0.25)
    OR (sentiment_label = 'NEUTRAL'  AND sentiment_score > -0.25 AND sentiment_score < 0.25)
  ),
  CONSTRAINT complaints_p1_trigger_values CHECK (
    p1_triggers <@ ARRAY['VULNERABILITY','DEADLINE_UNDER_48H','LEGAL_THREAT','HARDSHIP_LOCKOUT']::text[]
  ),
  CONSTRAINT complaints_p1_implies_priority CHECK (cardinality(p1_triggers) = 0 OR priority = 'P1'),
  CONSTRAINT complaints_gate_reasons_iff_hitl CHECK (
    route IS NULL OR ((route = 'STP') = (cardinality(gate_reasons) = 0))
  ),
  CONSTRAINT complaints_retriage_range CHECK (retriage_count BETWEEN 0 AND 2)
);
CREATE INDEX complaints_status_idx ON complaints(status);
CREATE INDEX complaints_priority_idx ON complaints(priority);

CREATE TABLE complaint_markers (
  id           SERIAL PRIMARY KEY,
  complaint_id TEXT NOT NULL REFERENCES complaints(complaint_id),
  marker_id    TEXT NOT NULL,
  confidence   NUMERIC(5,4) NOT NULL,
  source       "MarkerSource" NOT NULL,
  created_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT complaint_markers_unique UNIQUE (complaint_id, marker_id, source),
  CONSTRAINT complaint_markers_marker_id CHECK (marker_id ~ '^VULN-(0[1-9]|1[0-3])$'),
  CONSTRAINT complaint_markers_confidence CHECK (confidence BETWEEN 0 AND 1)
);

CREATE TABLE evidence_records (
  evidence_id    TEXT PRIMARY KEY,
  complaint_id   TEXT NOT NULL REFERENCES complaints(complaint_id),
  source         "Source" NOT NULL,
  status         "SourceStatus" NOT NULL,
  queried_at     TIMESTAMPTZ(6) NOT NULL,
  latency_ms     INTEGER NOT NULL,
  reference      TEXT,
  amount         NUMERIC(12,2),
  posted_at      TIMESTAMPTZ(6),
  description    TEXT NOT NULL,
  window_limited BOOLEAN NOT NULL DEFAULT false,
  raw            JSONB NOT NULL,
  CONSTRAINT evidence_records_ref_unique UNIQUE (complaint_id, source, reference)
);

CREATE TABLE policy_assessments (
  assessment_id     TEXT PRIMARY KEY,
  complaint_id      TEXT NOT NULL REFERENCES complaints(complaint_id),
  disp_rule         "DispRule" NOT NULL,
  outcome           "Outcome" NOT NULL,
  outcome_rationale TEXT NOT NULL,
  precedent_matches JSONB NOT NULL,
  rule_match_score  NUMERIC(5,4) NOT NULL,
  policy_confidence NUMERIC(5,4) NOT NULL,
  model_id          TEXT NOT NULL,
  index_version     TEXT NOT NULL,
  created_at        TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);

CREATE TABLE redress_decisions (
  decision_id        TEXT PRIMARY KEY,
  complaint_id       TEXT NOT NULL REFERENCES complaints(complaint_id),
  direct_loss        NUMERIC(12,2) NOT NULL,
  di_band            "DiBand" NOT NULL,
  di_amount          NUMERIC(12,2) NOT NULL,
  deprivation_days   INTEGER NOT NULL DEFAULT 0,
  interest_amount    NUMERIC(12,2) NOT NULL,
  total_redress      NUMERIC(12,2) NOT NULL,
  required_authority "Authority" NOT NULL,
  approval_basis     "ApprovalBasis",
  approved_by        TEXT,
  override_of        TEXT REFERENCES redress_decisions(decision_id),
  override_note      TEXT,
  created_at         TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT redress_total_check CHECK (total_redress = direct_loss + di_amount + interest_amount),
  CONSTRAINT redress_di_amount_check CHECK (
    (di_band = 'NONE' AND di_amount = 0) OR (di_band = 'MINOR' AND di_amount = 25)
    OR (di_band = 'MODERATE' AND di_amount = 200) OR (di_band = 'SEVERE' AND di_amount = 500)
  ),
  CONSTRAINT redress_override_note_check CHECK (override_of IS NULL OR char_length(coalesce(override_note, '')) >= 20)
);

CREATE TABLE human_reviews (
  review_id          TEXT PRIMARY KEY,
  complaint_id       TEXT NOT NULL REFERENCES complaints(complaint_id),
  queue_level        "Authority" NOT NULL,
  priority           "Priority" NOT NULL,
  reasons            "GateReason"[] NOT NULL DEFAULT '{}',
  status             "ReviewStatus" NOT NULL DEFAULT 'PENDING',
  assigned_role      "Authority",
  reviewer_id        TEXT,
  action             TEXT,
  justification_note TEXT,
  opened_at          TIMESTAMPTZ(6) NOT NULL,
  closed_at          TIMESTAMPTZ(6),
  sla_due_at         TIMESTAMPTZ(6) NOT NULL
);

CREATE TABLE review_actions (
  action_id   TEXT PRIMARY KEY,
  review_id   TEXT NOT NULL REFERENCES human_reviews(review_id),
  action_type "ReviewActionType" NOT NULL,
  actor_role  "Authority" NOT NULL,
  reviewer_id TEXT NOT NULL,
  note        TEXT,
  created_at  TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);

CREATE TABLE letters (
  letter_id              TEXT PRIMARY KEY,
  complaint_id           TEXT NOT NULL REFERENCES complaints(complaint_id),
  version                INTEGER NOT NULL,
  letter_type            "LetterType" NOT NULL,
  subject                TEXT NOT NULL,
  body                   TEXT NOT NULL,
  author                 TEXT NOT NULL,
  compliance_checks      JSONB NOT NULL,
  draft_compliance_score NUMERIC(5,4) NOT NULL,
  created_at             TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT letters_version_unique UNIQUE (complaint_id, version),
  CONSTRAINT letters_version_positive CHECK (version >= 1)
);

CREATE TABLE notifications (
  notification_id TEXT PRIMARY KEY,
  complaint_id    TEXT NOT NULL,
  template        TEXT NOT NULL,
  channel         TEXT NOT NULL,
  recipient_ref   TEXT NOT NULL,
  letter_id       TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  status          TEXT NOT NULL,
  simulated       BOOLEAN NOT NULL DEFAULT true,
  sent_at         TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT notifications_simulated_only CHECK (simulated = true)
);

CREATE TABLE precedents (
  precedent_id          TEXT PRIMARY KEY,
  title                 TEXT NOT NULL,
  disp_rule             "DispRule" NOT NULL,
  issue_category        "IssueCategory" NOT NULL,
  outcome               "Outcome" NOT NULL,
  facts                 TEXT NOT NULL,
  direct_loss           NUMERIC(12,2) NOT NULL,
  di_band               "DiBand" NOT NULL,
  total_redress         NUMERIC(12,2) NOT NULL,
  vulnerability_markers TEXT[] NOT NULL DEFAULT '{}',
  synthetic             BOOLEAN NOT NULL DEFAULT true,
  source_doc            TEXT NOT NULL,
  CONSTRAINT precedents_synthetic_only CHECK (synthetic = true)
);

CREATE TABLE audit_logs (
  event_id     SERIAL PRIMARY KEY,
  complaint_id TEXT NOT NULL,
  seq          INTEGER NOT NULL,
  event_type   TEXT NOT NULL,
  actor_type   "ActorType" NOT NULL,
  actor_id     TEXT NOT NULL,
  actor_role   "Authority",
  payload      JSONB NOT NULL,
  occurred_at  TIMESTAMPTZ(6) NOT NULL,
  prev_hash    TEXT NOT NULL,
  hash         TEXT NOT NULL,
  CONSTRAINT audit_logs_seq_unique UNIQUE (complaint_id, seq),
  CONSTRAINT audit_logs_seq_positive CHECK (seq >= 1),
  CONSTRAINT audit_logs_hash_format CHECK (prev_hash ~ '^[0-9a-f]{64}$' AND hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT audit_logs_no_raw_text CHECK (NOT (payload ? 'raw_text'))
);

-- ---------------------------------------------------------------- append-only audit_logs (defence in depth)
CREATE FUNCTION audit_logs_reject_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only' USING ERRCODE = 'integrity_constraint_violation';
END;
$$;
CREATE TRIGGER audit_logs_no_update_delete BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION audit_logs_reject_change();
CREATE TRIGGER audit_logs_no_truncate BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION audit_logs_reject_change();

-- ---------------------------------------------------------------- priority is upgrade-only (P1 > P2 > P3)
CREATE FUNCTION complaints_reject_priority_downgrade() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.priority IS NOT NULL AND (NEW.priority IS NULL OR NEW.priority > OLD.priority) THEN
    RAISE EXCEPTION 'priority may be upgraded and never downgraded' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER complaints_priority_upgrade_only BEFORE UPDATE ON complaints
  FOR EACH ROW EXECUTE FUNCTION complaints_reject_priority_downgrade();

-- ---------------------------------------------------------------- ground truth (readable only by eval_ro)
CREATE SCHEMA ground_truth;
CREATE TABLE ground_truth.expected (
  complaint_id                TEXT PRIMARY KEY,
  issue_category              "IssueCategory",
  priority                    "Priority",
  vulnerability_markers       TEXT[],
  text_markers                TEXT[],
  legal_threat                BOOLEAN,
  deadline_alert              BOOLEAN,
  expected_total_redress      NUMERIC(12,2),
  expected_route              "Route",
  expected_required_authority "Authority",
  expected_outcome            "Outcome"
);

-- ---------------------------------------------------------------- roles and least-privilege grants
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['app_rw','audit_writer','mcp_ro','eval_ro'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN', r);
    END IF;
  END LOOP;
END
$$;

REVOKE ALL ON SCHEMA ground_truth FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA ground_truth FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO app_rw, audit_writer, mcp_ro, eval_ro;
GRANT USAGE ON SCHEMA ground_truth TO eval_ro;
GRANT SELECT ON ground_truth.expected TO eval_ro;

-- app_rw: application state. audit_logs, letters, review_actions and complaint_markers are INSERT/SELECT only.
GRANT SELECT, INSERT, UPDATE, DELETE ON customers, complaints, evidence_records, policy_assessments,
  redress_decisions, human_reviews, notifications, precedents TO app_rw;
GRANT SELECT, INSERT ON letters, review_actions, complaint_markers, audit_logs TO app_rw;
GRANT USAGE ON SEQUENCE complaint_markers_id_seq, audit_logs_event_id_seq TO app_rw;

-- audit_writer: MCP-T04 only.
GRANT SELECT, INSERT ON audit_logs TO audit_writer;
GRANT USAGE ON SEQUENCE audit_logs_event_id_seq TO audit_writer;

-- mcp_ro: MCP-T01, read-only on application tables, no ground_truth.
GRANT SELECT ON customers, complaints, complaint_markers, evidence_records, policy_assessments,
  redress_decisions, human_reviews, review_actions, letters, notifications, precedents TO mcp_ro;

-- eval_ro: reads results for comparison plus ground_truth; writes nothing.
GRANT SELECT ON customers, complaints, complaint_markers, evidence_records, policy_assessments,
  redress_decisions, human_reviews, review_actions, letters, notifications, precedents, audit_logs TO eval_ro;

-- MCP-T03 writes notifications through app_rw (the simulated sender). Notifications keep UPDATE for status changes.
