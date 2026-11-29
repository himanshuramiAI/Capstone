'use client';
// Guardrail banners (T097, FR-033, FR-034). Derived from the server's `guardrails` on every read. There is deliberately no close
// control: `hideCloseButton` is set and no onClose handler exists, so nothing can dismiss a banner.
import { InlineNotification } from '@carbon/react';
import { AUTHORITIES, type Authority } from '@clearview/shared/enums';
import { duration, label } from '../lib/format';

export interface GuardrailBannersProps {
  guardrails: readonly string[];
  fcaDrivers?: readonly string[] | undefined;
  fcaRemainingSeconds?: number | undefined;
  requiredAuthority?: Authority | undefined;
}

export function GuardrailBanners({
  guardrails,
  fcaDrivers = [],
  fcaRemainingSeconds,
  requiredAuthority,
}: GuardrailBannersProps) {
  const has = (g: string) => guardrails.includes(g);
  const breached = fcaRemainingSeconds !== undefined && fcaRemainingSeconds <= 0;
  return (
    <div className="cv-banners" role="region" aria-label="Safety guardrails">
      {has('VULNERABLE_CUSTOMER') ? (
        <InlineNotification
          kind="warning"
          lowContrast
          hideCloseButton
          title="Vulnerable customer"
          subtitle={`FCA driver: ${fcaDrivers.length > 0 ? fcaDrivers.map(label).join(', ') : 'recorded'}. Priority P1, straight-through processing is blocked, and the case sits in the specialist queue.`}
          data-testid="banner-vulnerable"
        />
      ) : null}
      {has('LEGAL_THREAT') ? (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="Legal threat"
          subtitle={`Priority P1. Approval needs ${label(AUTHORITIES[AUTHORITIES.length - 1])}${requiredAuthority ? ` (required: ${label(requiredAuthority)})` : ''}.`}
          data-testid="banner-legal"
        />
      ) : null}
      {has('FCA_DEADLINE_UNDER_48H') ? (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title={breached ? 'FCA deadline breached' : 'FCA deadline under 48 hours'}
          subtitle={`Time to FCA final-response deadline: ${duration(fcaRemainingSeconds)}.`}
          data-testid="banner-deadline"
        />
      ) : null}
    </div>
  );
}
