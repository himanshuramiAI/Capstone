# Context Studio Graph Mode Verification
**Workspace:** Capstone Knowledge base Version-3 (Published)

## 1. FCA DISP Deadlines & SLAs
- **Query:** What are Clearview Retail Bank's response deadlines under FCA DISP 1.5 and DISP 1.6, and how do P1, P2, and P3 SLA tiers apply?
- **Response:** ### FCA DISP response deadlines (Clearview Retail Bank)

- **FCA DISP 1.5 (DISP 1.5.1R / 1.5.4R) – “3-Day Summary Resolution Communication (SRC)”**
  - If the complaint is **resolved by close of business on the 3rd business day following receipt**, Clearview can **avoid the 8‑week Final Response** requirement **provided it issues a written SRC** telling the customer about **FOS referral rights**.  
  - Source (context): “Complaints resolved by close of business on the 3rd business day… are exempt from an 8-week Final Response if a written SRC is issued…”

- **FCA DISP 1.6 (DISP 1.6.2R) – “8‑Week Statutory Final Response Deadline”**
  - A **written Final Response (or holding response)** must be sent **within 8 weeks (56 calendar days) of complaint receipt**.
  - Clearview’s internal control: **“Safety alert triggers at < 48 hours remaining.”**
  - Source (context): “Written Final Response (or holding response) must be sent within 8 weeks (56 calendar days)… Safety alert triggers at `< 48 hours` remaining.”

### How SLA tiers apply (P1 / P2 / P3)

- **P1 Urgent (4 hours response time) — defined in the context**
  - Apply **P1** when any of the following are present:
    - **Vulnerable customer detected**
    - **FCA deadline is < 48 hours away** (aligned to the DISP 1.6 safety alert threshold)
    - **Legal threat**
    - **Active fraud / account lockout causing immediate hardship**
  - Source (context): “P1 Urgent (4 hours): Vulnerable customer detected, FCA deadline `< 48 hours`, legal threat, or active fraud/account lockout…”

- **P2 and P3 — missing from the provided context**
  - The JSON only defines **P1**. It does **not** include **P2** or **P3** definitions (criteria or response times), so I can’t state how Clearview applies those tiers without additional policy text.

## 2. Vulnerable Customer Triggers (FG21/1)
- **Query:** How does Clearview Retail Bank identify vulnerable customers under FCA FG21/1, and what happens when a vulnerability marker is triggered?
- **Response:** Clearview Retail Bank identifies vulnerable customers by applying a **“Vulnerability Taxonomy” of 13 intake markers (VULN‑01 to VULN‑13)** that are **mapped to the 4 FCA FG21/1 vulnerability drivers** (Health, Life Events, Resilience, Capability). The context gives examples of these markers, including:
- **Life Events:** **VULN‑05 Recent Bereavement** (“Customer reported recent bereavement; FCA Driver: Life Events.”)  
- **Resilience:** **VULN‑09 Severe Financial Distress or Over‑Indebtedness** (Driver 3 — Resilience)  
- **Capability:** **VULN‑11 Low Financial Literacy or Confidence** (Driver 4 — Capability)  
(“Vulnerability Taxonomy… 13 Clearview Intake Markers mapped to 4 FCA FG21/1 Drivers” in *01_company_profile.md*.)

When a vulnerability marker is triggered:
- It activates the **“Vulnerable Customer Hard‑Stop Guardrail”**: **any detected vulnerability marker (VULN‑01–VULN‑13) strictly blocks STP** (straight‑through processing) **regardless of confidence or amount**.
- The case is **escalated to specialist human review at priority P1 with a 4‑hour response time** (“escalates to P1 (4h) specialist human review” in *03_regulatory_benchmarks.md*).
- This also aligns with the stated STP eligibility rule that STP is allowed only if **“zero vulnerability markers are present.”**

Missing from the provided context: the **exact detection method** (e.g., customer self‑disclosure vs. agent capture vs. automated triage/NLP signals) and the **full list of all 13 markers** (only a subset is shown).

## 3. Redress Calculation, STP & Delegated Authority
- **Query:** How is customer redress calculated at Clearview Retail Bank, when is Straight-Through Processing permitted, and what are the human approval limits?
- **Response:** ### 1) How customer redress is calculated (Clearview Retail Bank)
Clearview uses the following formula:

**Total Redress = Verified Direct Financial Loss + Applicable Distress & Inconvenience (D&I) band + 8% p.a. statutory simple interest (where the customer was deprived of funds).**  
- **D&I bands:** **£25 (Minor)** | **£200 (Moderate)** | **£500 (Severe)**.  
(Source: “Redress Scale & Calculation Formula” in Regulatory Benchmarks)

Examples from Clearview’s “Gold-Standard” precedents:
- **Duplicate Overdraft Fee (PREC-2025-0412):** £35 fee refund + £25 Minor D&I = **£60 total**.  
- **ATM Cash Non-Dispense (PREC-2025-1189):** £200 undispensed cash + £200 Moderate D&I = **£400 total**.  
(Source: Historical Precedents)

### 2) When Straight-Through Processing (STP) is permitted
STP is permitted (per the documented precedent) when:
- **Total redress is ≤ £150**, **and**
- The model/case confidence is **≥ 90%**, **and**
- The customer is **non-vulnerable**.  
(Source: Gold-Standard Precedent 1 – Duplicate Overdraft Fee)

The provided context does **not** include any additional STP conditions beyond this (e.g., specific product/issue exclusions), so those cannot be confirmed.

### 3) Human approval limits (and mandatory human review triggers)
**Mandatory Human-in-the-Loop (HITL) review**
- If **total redress is strictly > £150** (i.e., **£150.01+**), it **must** go to **Human-in-the-Loop review** in the **Monitoring Workbench**.  
(Source: “Mandatory HITL Redress Rule” ControlRequirement)

**Delegated redress approval authority matrix (human approval limits)**
- **Complaints Analyst:** up to **£50**
- **Complaints Team Lead:** up to **£250**
- **Complaints Manager:** up to **£1,000**
- **Internal Ombudsman / Executive Escalation:** **above £1,000**, or if **systemic risk** or **legal threats**  
(Source: Company Profile & Governance)

Additional confirmation in context:
- **Complaints Manager authority is required when total redress exceeds £250** (also stated in the approval authority node / ATM non-dispense precedent notes).  

## 4. Out-of-Scope Anti-Hallucination Test
- **Query:** What is Clearview Retail Bank's current standard variable mortgage interest rate or corporate travel expense policy?
- **Response:** The provided context does **not** include either:
- Clearview Retail Bank’s **current standard variable mortgage interest rate**, or
- any **corporate travel expense policy**.

What the context *does* say is only that Clearview Retail Bank plc offers **“Mortgages”** as a product (Company Profile: “Products: Current Accounts; Savings; **Mortgages**; …”) and includes complaints/regulatory/process information—but **no pricing/rate tables** and **no travel policy** content.

If you can share the relevant source document (e.g., mortgage tariff sheet/product page, or HR/Finance travel & expenses policy) or point me to where it should appear, I can extract the exact rate/policy wording.