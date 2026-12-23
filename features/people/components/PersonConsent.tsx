import { GlassPanel } from "@/shared/admin/components/glass";
import { isStandInName } from "@/shared/domain/contact";
import type { PersonCustomer } from "../people.types";
import { consentPlace, dayWords, marketingEmailWords } from "./people-presentation";
import { ReadOnlyRow } from "./PersonRows";
import { UnsubscribeMenu } from "./UnsubscribeMenu";

/** Texts (rule 14.1): a STOP reply wins until START. */
function smsLine(c: PersonCustomer, now: Date): string {
  if (c.smsOptedOutAt) return `Replied STOP on ${dayWords(c.smsOptedOutAt, now)}`;
  if (c.smsConsentAt) {
    const place = consentPlace(c.smsConsentSource);
    return `Agreed ${dayWords(c.smsConsentAt, now)}${place ? `, ${place}` : ""}`;
  }
  return "Not agreed";
}

/**
 * What KOS may send them besides their trips: marketing email, on until they
 * unsubscribe, and texts, only once they agree. Guests change both
 * themselves, and STOP replies and unsubscribes arrive on their own. The one
 * thing the team does here is Unsubscribe, for someone who asked, while
 * marketing email reaches them (`canUnsubscribe`, PersonPageVM can.unsubscribe).
 */
export function PersonConsent({
  customer,
  canUnsubscribe,
  now,
}: {
  customer: PersonCustomer;
  canUnsubscribe: boolean;
  now: Date;
}) {
  const who =
    customer.email && isStandInName(customer.name, customer.email) ? customer.email : customer.name;
  return (
    <GlassPanel title="Consent" rows>
      <ReadOnlyRow
        label="Marketing email"
        action={
          canUnsubscribe && customer.marketingWhyNot === null ? (
            <UnsubscribeMenu customerId={customer.id} who={who} />
          ) : undefined
        }
      >
        {marketingEmailWords(customer, now)}
      </ReadOnlyRow>
      <ReadOnlyRow label="Texts">{smsLine(customer, now)}</ReadOnlyRow>
    </GlassPanel>
  );
}
