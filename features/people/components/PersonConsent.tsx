import { GlassPanel } from "@/shared/admin/components/glass";
import type { PersonCustomer } from "../people.types";
import { consentPlace, dayWords } from "./people-presentation";
import { ReadOnlyRow } from "./PersonRows";

/** "Subscribed since Wed, Jul 15, on the booking form". */
function since(words: string, at: Date, source: string | null, now: Date): string {
  const place = consentPlace(source);
  return `${words} ${dayWords(at, now)}${place ? `, ${place}` : ""}`;
}

/** Marketing email (rule 14.2): consent newer than any unsubscribe counts. */
function marketingLine(c: PersonCustomer, now: Date): string {
  const consent = c.marketingConsentAt;
  const unsubscribed = c.marketingUnsubscribedAt;
  if (consent && (!unsubscribed || unsubscribed < consent)) {
    return since("Subscribed since", consent, c.marketingConsentSource, now);
  }
  if (unsubscribed) return `Unsubscribed ${dayWords(unsubscribed, now)}`;
  return "Not subscribed";
}

/** Texts (rule 14.1): a STOP reply wins until START. */
function smsLine(c: PersonCustomer, now: Date): string {
  if (c.smsOptedOutAt) return `Replied STOP on ${dayWords(c.smsOptedOutAt, now)}`;
  if (c.smsConsentAt) return since("Agreed", c.smsConsentAt, c.smsConsentSource, now);
  return "Not agreed";
}

/**
 * What they agreed to, read-only: guests change it themselves, and STOP
 * replies and unsubscribes arrive on their own.
 */
export function PersonConsent({ customer, now }: { customer: PersonCustomer; now: Date }) {
  return (
    <GlassPanel title="Consent" rows>
      <ReadOnlyRow label="Marketing email">{marketingLine(customer, now)}</ReadOnlyRow>
      <ReadOnlyRow label="Texts">{smsLine(customer, now)}</ReadOnlyRow>
    </GlassPanel>
  );
}
