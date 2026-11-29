// Idempotent seeding over any `{ query }` executor (pg pool, PGlite). No ORM: parameterised SQL only.
// Seeds customers, RECEIVED complaints (intake fields only), ground truth (separate schema) and precedents.
import type { SeedCase } from '../seed/fixtures/types.ts';
import { seedGroundTruth } from '../seed/ground-truth.ts';
import { allPrecedents } from '../seed/precedents.ts';

export { seedGroundTruth };

export interface Exec {
  query(sql: string, params?: unknown[]): Promise<unknown>;
}

export const seedCustomersAndComplaints = async (x: Exec, cases: readonly SeedCase[]): Promise<void> => {
  for (const c of cases) {
    const cu = c.customer;
    await x.query(
      `INSERT INTO customers(customer_id, tier, display_name, kyc_tier, preferred_channel, crm_vulnerability_flags, prior_complaint_ids, account_ids)
       VALUES ($1,$2::"CustomerTier",$3,$4,$5,$6::text[],$7::text[],$8::text[])
       ON CONFLICT (customer_id) DO NOTHING`,
      [cu.customer_id, cu.tier, cu.display_name, cu.kyc_tier, cu.preferred_channel, cu.crm_vulnerability_flags, cu.prior_complaint_ids, cu.account_ids],
    );
    await x.query(
      `INSERT INTO complaints(complaint_id, customer_id, channel, received_at, raw_text, transcript_ref)
       VALUES ($1,$2,$3::"Channel",$4,$5,$6)
       ON CONFLICT (complaint_id) DO NOTHING`,
      [c.complaint_id, cu.customer_id, c.channel, c.received_at, c.raw_text, c.transcript_ref ?? null],
    );
  }
};

export const seedPrecedents = async (x: Exec): Promise<void> => {
  for (const p of allPrecedents()) {
    await x.query(
      `INSERT INTO precedents(precedent_id, title, disp_rule, issue_category, outcome, facts, direct_loss, di_band, total_redress,
         vulnerability_markers, synthetic, source_doc)
       VALUES ($1,$2,$3::"DispRule",$4::"IssueCategory",$5::"Outcome",$6,$7,$8::"DiBand",$9,$10::text[],true,$11)
       ON CONFLICT (precedent_id) DO NOTHING`,
      [p.precedent_id, p.title, p.disp_rule, p.issue_category, p.outcome, p.facts, p.direct_loss, p.di_band, p.total_redress, p.vulnerability_markers, p.source_doc],
    );
  }
};

export interface SeedOptions {
  groundTruth?: boolean;
  precedents?: boolean;
}

export const seedCases = async (x: Exec, cases: readonly SeedCase[], o: SeedOptions = {}): Promise<void> => {
  await seedCustomersAndComplaints(x, cases);
  if (o.groundTruth ?? true) await seedGroundTruth(x, cases);
  if (o.precedents ?? false) await seedPrecedents(x);
};
