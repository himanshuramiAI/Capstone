# Process Analysis Report: Clearview Retail Bank plc As-Is Complaints Handling Process
**Date:** 2026-11-28
**Analyzed by:** IBM Consulting — Procedure Eater Methodology

## Executive Summary
This report analyses the As-Is complaints handling process of Clearview Retail Bank plc, using the four client knowledge-base documents (company profile, IT landscape, regulatory benchmarks, historical precedents) plus the metrics you supplied. No step-level SOP was provided, so manual touchpoints and per-step timings are inferred or flagged as open questions. We identified 8 use cases across triage, vulnerability screening, evidence gathering, policy and redress assessment, approval gating, letter drafting, deadline monitoring and systemic-risk monitoring. The top opportunities are cross-system evidence gathering (UC 3), triage and priority assignment (UC 1) and deadline and SLA monitoring (UC 7). The recommended next step is to validate the open questions with the complaints team and then take UC 1, 3 and 7 into `eaef-blueprint-generator`.

---

## 1. Policy Analysis

### Key Policy Areas & Requirements

| Policy Area | Core Requirements |
|---|---|
| Investigation standard (DISP 1.4.1R) | Complaints must receive a competent, diligent, and impartial investigation [1]; fair assessment of every complaint; evidence must be traceable to the case |
| 3-day Summary Resolution Communication (DISP 1.5.1R / 1.5.4R) | Complaints resolved by close of business on the 3rd business day are exempt from an 8-week Final Response if a written SRC is issued [2]; SRC must notify the customer of FOS referral rights |
| 8-week Final Response (DISP 1.6.2R) | Written Final Response or holding response within 8 weeks (56 calendar days) of receipt [3]; safety alert triggers when less than 48 hours remain [4] |
| SLA priority tiers | P1 Urgent (4 hours) for vulnerable customer, FCA deadline under 48 hours, legal threat or hardship [5]; P2 High (24 hours) for unauthorised transactions, ATM dispense failure, redress over £150 or repeat complaint within 90 days [6]; P3 Normal (72 hours) for standard fee disputes and routine switching [7] |
| Redress calculation | Total redress = verified direct financial loss + D&I band + 8% p.a. statutory simple interest where deprived of funds [8]; D&I bands are £25 Minor, £200 Moderate, £500 Severe [9] |
| Straight-through processing (STP) gate | STP only when composite confidence is at least 90%, redress is £150 or less, no vulnerability marker is present and no legal or deadline alert is active [10]; redress above £150 requires mandatory Human-in-the-Loop review in the Monitoring Workbench [11] |
| Vulnerable customer controls | Any marker VULN-01 to VULN-13 blocks STP regardless of confidence or amount and escalates to P1 specialist human review [12]; 13 intake markers are mapped to 4 FCA FG21/1 drivers [14] |
| Delegated redress authority | Analyst up to £50; Team Lead up to £250; Manager up to £1,000; Internal Ombudsman or Executive Escalation above £1,000, systemic risk or legal threats [13] |
| Consumer Duty (PRIN 2A, FG21/1) | Four outcomes must be evidenced; vulnerable customers must receive outcomes as good as other retail customers [15] |
| External escalation | FOS referral window of 6 months after Final Response or after 8 weeks [16] |

### Main Stakeholder Groups

| Role / Team | Responsibilities Relevant to This Procedure |
|---|---|
| Complaints Analyst | Investigates cases, gathers evidence, proposes redress; approval authority up to £50 [17] |
| Complaints Team Lead | Approves redress up to £250; approver for vulnerable-customer precedent PREC-2026-0094 |
| Complaints Manager | Approves redress up to £1,000; required for redress above £250 |
| Internal Ombudsman / Executive Escalation | Handles redress above £1,000, systemic risk and legal threats |
| Specialist reviewer for vulnerable customers | Takes P1 (4h) specialist human review on any vulnerability marker; role title not named in source |
| Customers (Standard, Premier, Wealth, SME tiers) | Raise complaints through Call Centre, Branch, Mobile App, Email and Social Media |

### Pain Points & Challenges
- **Slow resolution against the 3-day SRC window**: As-Is resolution averages 7–10 days [19]. The SRC window is 3 business days, so most cases miss SRC eligibility and become full Final Response cases. The unit (calendar or business days) is not stated in the source.
- **First-triage mis-routing**: 40% of complaints are mis-routed at first triage [18], creating re-work and delay before investigation starts.
- **Manual evidence lookup across four systems**: Evidence sits in Temenos T24, FIS CAMS, Salesforce FSC and Verint IVR [23]. You report that 60%+ of analyst time goes on manual querying; this figure is not stated in the supplied documents and is carried as user-provided.
- **Cost per case**: Average As-Is cost is £48 per case [20]. At 50,000+ monthly complaints this is at least £2.4M per month (derived arithmetic, not a source figure).
- **Inconsistent vulnerable-customer detection**: Vulnerable customers are about 14% of complaints [22], which is roughly 7,000 cases a month at the stated volume (derived). Detection is described by you as inconsistent; the documents do not describe the current As-Is detection method.
- **Regulatory fine exposure**: 2026 FCA fine exposure is £12M [21]. The source does not state how this figure is built.
- **Seasonal surge**: December and January see a +40% volume surge [24], which strains manual capacity.

### Process Characteristics
| Characteristic | Value |
|---|---|
| Frequency | Daily, continuous intake across five channels |
| Volume | 50,000+ complaints per month [25]; December and January about +40% (derived: 70,000+) |
| Intake Channel Mix | Call Centre 34%, Branch 22%, Mobile App 21%, Email 14%, Social Media 9% [26] |
| Top Issue Categories | Duplicate charges and wrong fees 28%, ATM and payment failures 22%, Unauthorised transactions 18%, Mortgage and loan disputes 15%, Account closure and switching 10%, Data and privacy 7% [27] |
| Decision Complexity | Medium to High — rule-based thresholds are explicit, but vulnerability and redress judgement are not |
| Manual Touchpoints | Not stated in source — at least triage, four-system evidence lookup, policy and redress assessment, approval, letter drafting (inferred) |

### Regulatory & Compliance Considerations
| Regulation / Framework | Constraint on Automation |
|---|---|
| FCA DISP 1.4.1R | Investigation must remain competent, diligent and impartial; automated outputs need an explainable evidence trail |
| FCA DISP 1.5.1R / 1.5.4R | SRC must be issued by close of business on the 3rd business day and must notify FOS referral rights |
| FCA DISP 1.6.2R | Final Response or holding response within 56 calendar days; sub-48-hour alert must be actioned |
| FCA Consumer Duty (PRIN 2A, FG21/1) | Vulnerable customers must receive equally good outcomes; any vulnerability marker blocks STP |
| Internal STP and HITL rules | Automation limited to confidence of 90% or more, redress of £150 or less, no vulnerability markers, no legal or deadline alert |
| Delegated authority matrix | Redress approval must stay with the role whose limit covers the amount |

---

## 2. Use Cases

The source documents describe the client's current 4-stage pipeline (Triage, Evidence, Policy, Draft). The use cases below are described functionally and are grouped by those stages. Agent design, prompts and the To-Be swarm architecture (including the under-2-minute end-to-end target) belong to `eaef-blueprint-generator`.

### UC 1: Complaint Triage and Priority Assignment
- **Target Persona:** Complaints Analyst
- **Business Purpose:** Route each incoming complaint to the correct queue with the correct P1/P2/P3 priority at first touch, reducing the 40% mis-routing rate.
- **Key Functions:**
  - Extract complaint intent and issue category from free text across all five intake channels [28]
  - Assign P1, P2 or P3 priority using the documented trigger rules
  - Flag legal threats, repeat complaints within 90 days and deadline proximity at intake
- **Frequency:** Every complaint, 50,000+ per month
- **Compliance Boundaries:** Priority overrides and any legal-threat classification must be confirmed by a human; P1 cases always go to specialist human review

### UC 2: Vulnerable Customer Detection and Hard-Stop Escalation
- **Target Persona:** Specialist reviewer for vulnerable customers (role title not named in source)
- **Business Purpose:** Detect vulnerability markers consistently across roughly 14% of complaints and enforce the hard-stop before any automated resolution.
- **Key Functions:**
  - Screen complaint text and call transcripts against the 13 intake markers VULN-01 to VULN-13
  - Cross-check vulnerability flags held in the CRM
  - Raise P1 (4h) escalation and block STP when any marker is found, as in the bereavement precedent [29]
- **Frequency:** Every complaint, with about 14% positive
- **Compliance Boundaries:** Marker confirmation, outcome decision and redress for vulnerable customers must remain with a human specialist

### UC 3: Cross-System Evidence Gathering
- **Target Persona:** Complaints Analyst
- **Business Purpose:** Remove manual querying of four systems by assembling a single evidence pack per complaint.
- **Key Functions:**
  - Query account, fee and transaction history, card and ATM records, CRM history and call transcripts for the complaining customer
  - Record which sources were available or unavailable for each case [30]
  - Present a consolidated, source-referenced evidence summary
- **Frequency:** Every complaint requiring investigation
- **Compliance Boundaries:** Read-only access; the analyst remains accountable for the investigation finding under DISP 1.4.1R

### UC 4: Policy Matching and Redress Assessment
- **Target Persona:** Complaints Analyst
- **Business Purpose:** Apply the correct DISP rule, precedent and redress formula to each evidenced complaint.
- **Key Functions:**
  - Match the complaint to DISP 1.4, 1.5 or 1.6 and decide SRC versus Final Response path
  - Calculate redress from direct loss, D&I band and statutory interest
  - Retrieve comparable upheld cases from the 2,400-case archive [31]
  - Produce a confidence score for the STP versus HITL decision [32]
- **Frequency:** Every investigated complaint
- **Compliance Boundaries:** Upheld or not-upheld decisions and any redress above £150 require human review

### UC 5: STP / HITL Gate and Approval Routing
- **Target Persona:** Complaints Team Lead
- **Business Purpose:** Apply the STP rules and send each case to the approver whose delegated limit covers the redress.
- **Key Functions:**
  - Test confidence, redress amount, vulnerability and alert conditions against the STP threshold
  - Route to Team Lead, Manager or Internal Ombudsman by amount, for example a £400 ATM non-dispense case needs Complaints Manager authority [33]
  - Queue cases in the Monitoring Workbench for HITL review
- **Frequency:** Every case reaching decision stage
- **Compliance Boundaries:** Approval itself stays with the authorised human; no STP for vulnerable customers or redress above £150

### UC 6: Resolution Letter Drafting and Audit Pack
- **Target Persona:** Complaints Analyst
- **Business Purpose:** Produce the SRC or Final Response letter and a complete audit trail without manual drafting.
- **Key Functions:**
  - Draft SRC or Final Response letters in the bank's empathic, legally precise, non-defensive voice [34]
  - Include FOS referral rights and redress details
  - Assemble the audit trail and trigger dispatch or HITL review
- **Frequency:** Every resolved complaint
- **Compliance Boundaries:** Letters for HITL cases, vulnerable customers and redress above £150 must be approved by a human before dispatch

### UC 7: Deadline and SLA Monitoring
- **Target Persona:** Complaints Manager
- **Business Purpose:** Prevent DISP breaches by monitoring the 3-day SRC window, the 8-week limit and the 4h, 24h and 72h SLAs.
- **Key Functions:**
  - Track every open case against its SRC, SLA and 56-day clocks
  - Raise the sub-48-hour deadline alert and promote affected cases to P1
  - Report breach risk and seasonal backlog by queue
- **Frequency:** Continuous, reviewed daily
- **Compliance Boundaries:** Holding-response issuance and any decision to extend must be a human decision

### UC 8: Systemic Risk and Merchant Cluster Monitoring
- **Target Persona:** Complaints Manager
- **Business Purpose:** Identify complaint clusters that indicate systemic risk and need executive escalation.
- **Key Functions:**
  - Flag complaints linked to the known high-risk merchant cluster [35]
  - Detect repeat patterns by issue category, merchant and period
  - Prepare escalation summaries for Internal Ombudsman review
- **Frequency:** Weekly review, continuous detection
- **Compliance Boundaries:** Systemic-risk declaration and executive escalation must be a human decision

---

## 3. System & Tool Requirements

### Per-Use-Case Requirements

**UC 1: Complaint Triage and Priority Assignment**
| Requirement | Detail |
|---|---|
| Systems of Record | Salesforce FSC CRM (prior case history); PostgreSQL 15 complaints data layer; intake channel systems (not named in source) |
| Data Sources | Complaint text from five channels; customer tier; prior complaints within 90 days |
| Tool Access Required | Salesforce FSC GET /customers (read); read/write to complaints table [40] |
| Integration Complexity | Medium — channel intake feeds are undocumented |
| Notes | Channel-to-queue mapping and current routing rules are not described in source |

**UC 2: Vulnerable Customer Detection and Hard-Stop Escalation**
| Requirement | Detail |
|---|---|
| Systems of Record | Salesforce FSC CRM (vulnerability flags); Verint IVR (transcripts) |
| Data Sources | Complaint text; call transcripts; CRM vulnerability flags |
| Tool Access Required | Salesforce FSC GET /customers (read); Verint IVR access method not stated |
| Integration Complexity | Medium — Verint IVR API not documented |
| Notes | Transcript quality affects detection; only 13 markers are defined, so the full marker list VULN-09 to VULN-13 must be confirmed |

**UC 3: Cross-System Evidence Gathering**
| Requirement | Detail |
|---|---|
| Systems of Record | Temenos T24 (balances, overdraft, fee ledger, 90-day history) [36]; FIS CAMS (card authorisations, merchant IDs, ATM logs, chargebacks) [37]; Salesforce FSC CRM (KYC tier, case history, interaction logs, vulnerability flags) [38]; Verint IVR (call recordings and transcripts) [39] |
| Data Sources | Fee ledger; 90-day transactions; ATM dispense logs; chargeback records; interaction logs; speech-to-text transcripts |
| Tool Access Required | T24 GET /accounts and GET /transactions; CAMS GET /cards; Salesforce FSC GET /customers; MCP tools secure-query-executor and context-broker-hybrid-query [41] |
| Integration Complexity | High — four systems, one with no documented API |
| Notes | T24 history is limited to 90 days; latency and availability are not stated; source availability must be recorded per case |

**UC 4: Policy Matching and Redress Assessment**
| Requirement | Detail |
|---|---|
| Systems of Record | PostgreSQL 15 complaints data layer (policy_assessments, redress_decisions); historical complaint archive |
| Data Sources | FCA benchmark rules; D&I bands; 2,400 upheld cases with FOS appeal outcomes; gold-standard precedents |
| Tool Access Required | Read on rule and precedent stores; write to policy_assessments and redress_decisions |
| Integration Complexity | High — rules plus precedent retrieval plus write to decision tables |
| Notes | Confidence scoring method is not defined in source; precedent archive format is not described |

**UC 5: STP / HITL Gate and Approval Routing**
| Requirement | Detail |
|---|---|
| Systems of Record | PostgreSQL 15 complaints data layer (human_reviews); Monitoring Workbench |
| Data Sources | Confidence score; redress amount; vulnerability markers; alert status; delegated authority matrix |
| Tool Access Required | Read/write on human_reviews; Monitoring Workbench queue access (interface not described) |
| Integration Complexity | Low — thresholds are explicit and rule-based |
| Notes | Depends on outputs of UC 2 and UC 4; Monitoring Workbench integration method needs discovery |

**UC 6: Resolution Letter Drafting and Audit Pack**
| Requirement | Detail |
|---|---|
| Systems of Record | PostgreSQL 15 complaints data layer (audit_logs); customer letter dispatch channel (product not named in source) |
| Data Sources | Evidence pack; policy assessment; redress decision; letter templates and brand voice guidance |
| Tool Access Required | MCP tools notification-service and audit-logger (write); template store access not described |
| Integration Complexity | High — customer-facing write and dispatch actions with compliance review |
| Notes | SRC and Final Response templates are not in the supplied material |

**UC 7: Deadline and SLA Monitoring**
| Requirement | Detail |
|---|---|
| Systems of Record | PostgreSQL 15 complaints data layer; Monitoring Workbench |
| Data Sources | Receipt timestamps; SLA tier; SRC and 56-day clocks; business-day calendar |
| Tool Access Required | Read on complaints table; notification-service for alerts |
| Integration Complexity | Low — date arithmetic on structured data |
| Notes | Business-day calendar and holiday source not stated; depends on reliable receipt timestamps from intake |

**UC 8: Systemic Risk and Merchant Cluster Monitoring**
| Requirement | Detail |
|---|---|
| Systems of Record | FIS CAMS (merchant IDs, chargebacks); PostgreSQL 15 complaints data layer |
| Data Sources | Merchant ID cluster list; complaint history; chargeback dispute records |
| Tool Access Required | FIS CAMS GET /cards (read); read on complaints table |
| Integration Complexity | Medium — merchant list maintenance and pattern definition needed |
| Notes | Only three high-risk merchant IDs are named; thresholds for systemic risk are not defined |

### Cross-Cutting System Requirements

| System | Use Cases Served | Access Type | Notes |
|---|---|---|---|
| Temenos T24 | UC 3 | Read | 90-day transaction history; GET /accounts and GET /transactions |
| FIS CAMS | UC 3, 8 | Read | GET /cards; merchant IDs and chargeback records |
| Salesforce FSC CRM | UC 1, 2, 3 | Read | GET /customers; holds vulnerability flags and prior case history |
| Verint IVR | UC 2, 3 | Read | No API documented in source |
| PostgreSQL 15 complaints data layer | UC 1, 4, 5, 6, 7, 8 | Read/Write | Tables: complaints, customers, evidence_records, policy_assessments, redress_decisions, human_reviews, audit_logs |
| Monitoring Workbench | UC 5, 7 | Read/Write | Human-in-the-Loop review queue; integration method not described |
| MCP tools (secure-query-executor, context-broker-hybrid-query, notification-service, audit-logger) | UC 3, 6, 7 | Read/Write | Named in the IT landscape; behaviour and authentication not described |

### Legacy / Undocumented Systems Requiring Discovery
- **Verint IVR**: The source lists what it stores but gives no API or export method; access for transcripts must be confirmed.
- **Intake channel systems**: Call Centre, Branch, Mobile App, Email and Social Media platforms are not named; the systems that capture and register complaints are unknown.
- **Current complaint case-management and routing system**: The As-Is system that performs first-triage routing (and mis-routes 40%) is not described.
- **Customer letter dispatch channel**: How SRC and Final Response letters are issued today (post, email, app) is not named.
- **Monitoring Workbench**: Named as the HITL review location but no interface or API is described.
- **Letter and SRC templates**: Template repository and ownership are not stated.

---

## 4. Prioritization

### Prioritization Matrix

| Use Case | Frequency & Volume | Complexity | Category | Rank |
|---|---|---|---|---|
| UC 3: Cross-System Evidence Gathering | High — every investigated case, 50,000+ per month, largest analyst time sink | Medium — four read-only systems; Verint IVR undocumented | Essential | 1 |
| UC 1: Complaint Triage and Priority Assignment | High — every complaint, addresses 40% mis-routing | Medium — text classification plus rules, limited write | Essential | 2 |
| UC 7: Deadline and SLA Monitoring | Medium — continuous but manager-level audience | Low — structured dates and fixed rules | Essential | 3 |
| UC 2: Vulnerable Customer Detection and Hard-Stop Escalation | Medium — about 14% of complaints, roughly 7,000 per month | Medium — read-only detection, human decides | Rich Opportunity | 4 |
| UC 5: STP / HITL Gate and Approval Routing | Medium — every decision-stage case, specialist audience | Low — explicit thresholds, but depends on UC 2 and UC 4 | Essential | 5 |
| UC 4: Policy Matching and Redress Assessment | High — every investigated case | High — rules, precedent retrieval, redress writes, regulatory review | Rich Opportunity | 6 |
| UC 6: Resolution Letter Drafting and Audit Pack | High — every resolved case | High — customer-facing writes and dispatch | Rich Opportunity | 7 |
| UC 8: Systemic Risk and Merchant Cluster Monitoring | Low — weekly, small team | Medium — pattern definitions and merchant list needed | Flexible | 8 |

### Top 3 Recommended Starting Points

1. **UC 3: Cross-System Evidence Gathering** — Start here because it attacks the largest stated bottleneck (manual querying across four systems), is read-only, and its output feeds every later stage. Four documented endpoints already exist for three of the four systems.
2. **UC 1: Complaint Triage and Priority Assignment** — Start here because every complaint passes through it, the 40% mis-routing rate causes re-work before investigation starts, and correct P1/P2/P3 assignment protects the SRC and SLA clocks.
3. **UC 7: Deadline and SLA Monitoring** — Start here because it is low complexity, uses structured data, and directly reduces the regulatory fine exposure. UC 2 should be designed alongside UC 1, because triage already has to screen vulnerability markers and the hard-stop must apply from day one.

---

## Assumptions & Open Questions

| # | Assumption or Open Question | Why It Matters | How to Resolve |
|---|---|---|---|
| 1 | No step-level As-Is SOP was supplied; the analysis rests on four knowledge-base documents. Manual touchpoint count and per-step timings are unknown. | Prevents a defensible baseline for time savings and the under-2-minute target | Obtain the complaints handling SOP and run a time-and-motion sample with the complaints team |
| 2 | The 60%+ analyst time on manual evidence lookup is user-provided and not in the supplied documents. | Drives the capacity-saving case for UC 3 | Confirm with the complaints operations lead; request time-tracking data |
| 3 | The 7–10 day resolution time has no stated unit (calendar or business days) and no distribution. | Determines how many cases miss the 3-business-day SRC window and whether any approach the 56-day limit | Ask for a case-age distribution from the case system |
| 4 | The £12M 2026 FCA fine exposure has no stated basis. The average resolution time is well inside 8 weeks, so exposure likely comes from tail cases, SRC misses or vulnerable-customer handling. | Determines which use cases reduce fine exposure most | Ask Compliance for the exposure model |
| 5 | The under-2-minute end-to-end processing target is user-stated and not in the source documents. It is not tested here. | Affects design of the To-Be and which human gates sit inside the target | Agree the target definition (STP cases only or all cases) during blueprint design |
| 6 | The source lists 13 markers (VULN-01 to VULN-13) but only VULN-01 to VULN-08 were retrieved. | UC 2 needs the full marker set | Obtain the full vulnerability taxonomy |
| 7 | Verint IVR, intake channels, case-management system, letter dispatch and Monitoring Workbench have no documented interfaces. | Integration complexity ratings for UC 1, 2, 3, 5 and 6 may change | Run an integration discovery session with IT |
| 8 | A named role for P1 specialist human review is not given. | Needed for escalation routing and persona definition | Confirm with the Complaints Manager |
| 9 | The 40% mis-routing and £48 cost-per-case are taken from the company profile as stated; the measurement method is not given. | Success metrics for UC 1 depend on the baseline definition | Confirm definitions with Operations |
| 10 | The request mentioned a 4-Agent Swarm To-Be. Design of agents and prompts is outside this skill and is not produced here. | Avoids pre-empting blueprint design | Pass this report to `eaef-blueprint-generator` |

---

## Recommended Next Steps
1. Review use cases with client stakeholders and validate prioritization
2. Use this report as context input for `eaef-blueprint-generator` to design EAEF agentic workflows for the top-priority use cases (UC 3, UC 1, UC 7, with UC 2 alongside UC 1)
3. For existing blueprints: use this report as context input for `eaef-blueprint-customization`
