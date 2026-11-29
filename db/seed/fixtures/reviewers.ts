// T087: synthetic reviewers, one per role. No real people. `backend/src/api/auth.ts` signs dev tokens with these ids.
import type { Authority } from '@clearview/shared';

export interface ReviewerFixture {
  reviewer_id: string;
  display_name: string;
  role: Authority;
}

export const REVIEWERS: readonly ReviewerFixture[] = [
  { reviewer_id: 'REV-ANALYST-01', display_name: 'Synthetic Analyst', role: 'ANALYST' },
  { reviewer_id: 'REV-TEAMLEAD-01', display_name: 'Synthetic Team Lead', role: 'TEAM_LEAD' },
  { reviewer_id: 'REV-MANAGER-01', display_name: 'Synthetic Manager', role: 'MANAGER' },
  {
    reviewer_id: 'REV-OMBUDSMAN-01',
    display_name: 'Synthetic Internal Ombudsman',
    role: 'INTERNAL_OMBUDSMAN',
  },
];

export const reviewerFor = (role: Authority): ReviewerFixture => REVIEWERS.find((r) => r.role === role)!;
