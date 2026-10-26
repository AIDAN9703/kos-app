import { GlassPanel } from "@/shared/admin/components/glass";
import type { PersonCustomer } from "../people.types";
import { longDate } from "./people-presentation";
import { ReadOnlyRow } from "./PersonRows";

/** Marketing email (rule 14.2): consent newer than any unsubscribe counts. */
function marketingLine(c: PersonCustomer): string {
  const consent = c.marketingConsentAt;
  const unsubscribed = c.marketingUnsubscribedAt;
  if (consent && (!unsubscribed || unsubscribed < consent)) {
    return `Subscribed since ${longDate(consent)}${c.marketingConsentSource ? ` (${c.marketingConsentSource})` : ""}`;
  }
  if (unsubscribed) return `Unsubscribed ${longDate(unsubscribed)}`;
  return "Not subscribed";
}

/** Texts (rule 14.1): a STOP reply wins until START. */
function smsLine(c: PersonCustomer): string {
  if (c.smsOptedOutAt) return `Replied STOP on ${longDate(c.smsOptedOutAt)}`;
  if (c.smsConsentAt) return `Agreed ${longDate(c.smsConsentAt)}${c.smsConsentSource ? ` (${c.smsConsentSource})` : ""}`;
  return "Not agreed";
}

/**
 * What they agreed to, read-only: guests change it themselves, and STOP
 * replies and unsubscribes arrive on their own.
 */
export function PersonConsent({ customer }: { customer: PersonCustomer }) {
  return (
    <GlassPanel title="Consent" className="gap-0 px-5 pb-1">
      <ReadOnlyRow label="Marketing email">{marketingLine(customer)}</ReadOnlyRow>
      <ReadOnlyRow label="Texts">{smsLine(customer)}</ReadOnlyRow>
    </GlassPanel>
  );
}
