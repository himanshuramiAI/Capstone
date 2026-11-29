// T054: the mocks generate no data of their own. They read the single seed fixture module and expose each source's
// response as a pure function of customer_id / account_id, so the mocks and the seeded complaints cannot drift apart.
import {
  camsCards,
  caseByAccountId,
  caseByCustomerId,
  caseByTranscriptRef,
  fscCustomer,
  t24Accounts,
  t24Transactions,
  verintTranscript,
  type FaultKind,
} from '@clearview/db/fixtures';
import type { Source } from '@clearview/shared';

export const accounts = (customerId: string) => ({ accounts: t24Accounts(customerId) });
export const transactions = (accountId: string, from: string, to: string, asOf: string) =>
  t24Transactions(accountId, from, to, asOf);
export const cards = (customerId: string) => ({ cards: camsCards(customerId) });
export const crmCustomer = (customerId: string) => fscCustomer(customerId);
export const transcript = (ref?: string, customerId?: string) => verintTranscript(ref, customerId);

/** The fault scripted on the seeded case for a source, applied only when MOCK_FAULTS_ENABLED=true. */
export const scriptedFault = (
  source: Source,
  key: { customerId?: string; accountId?: string; transcriptRef?: string },
): FaultKind | undefined => {
  const owner = key.transcriptRef
    ? caseByTranscriptRef(key.transcriptRef)
    : key.customerId
      ? caseByCustomerId(key.customerId)
      : key.accountId
        ? caseByAccountId(key.accountId)
        : undefined;
  return owner?.faults[source];
};
