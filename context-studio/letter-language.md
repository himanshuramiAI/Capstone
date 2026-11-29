# Letter language (synthetic stand-in, BR-12)

This file is a **synthetic** stand-in. The real approved letter language and banned-phrase list are not in the
knowledge base (`process-studio/business-rules.md` BR-12 lists them as missing). Replace it when the real list exists.
The same list is enforced in code by `packages/shared/src/domain/letter-checklist.ts` (`BANNED_PHRASES`).

## Banned defensive or blame wording (check C6)

- your own fault
- you should have known
- we accept no responsibility
- as we have already explained
- a misunderstanding on your part

## Plain-language rule for vulnerable customers (check C7)

- Short sentences and everyday words. No regulatory references such as DISP rule numbers.
- Acknowledge the customer's circumstances with care, without naming any internal category.
- Offer a choice of contact method: by phone, by post, in a branch or by email.
- Never rely on digital-only instructions when the customer has low digital capability.

## Approved elements for every letter

- State the outcome clearly: upheld, partially upheld or not upheld.
- Set out the redress as direct loss, distress and inconvenience, interest and total, exactly as decided.
- State the right to refer the complaint to the Financial Ombudsman Service within 6 months of our final response,
  or if we have not responded within 8 weeks.
- Include the complaint reference.
