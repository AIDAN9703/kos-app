import { GlassPanel } from "@/shared/admin/components/glass";
import { isStandInName } from "@/shared/domain/contact";
import type { PersonCustomer } from "../people.types";
import { marketingEmailWords, marketingSmsWords, tripSmsWords } from "./people-presentation";
import { ReadOnlyRow } from "./PersonRows";
import { UnsubscribeMenu } from "./UnsubscribeMenu";

/**
 * What KOS may send them besides their trips' email: marketing email, on until
 * they unsubscribe, then marketing SMS and trip SMS, each only once they agree
 * to it. Guests change all three themselves, and STOP replies and unsubscribes
 * arrive on their own. The one thing the team does here is Unsubscribe, for
 * someone who asked, while marketing email or a yes to marketing SMS stands
 * (`canUnsubscribe`, PersonPageVM can.unsubscribe).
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
            <UnsubscribeMenu customerId={customer.id} who={who} from="MARKETING_EMAIL" />
          ) : undefined
        }
      >
        {marketingEmailWords(customer, now)}
      </ReadOnlyRow>
      <ReadOnlyRow
        label="Marketing SMS"
        action={
          canUnsubscribe && customer.marketingSmsConsentAt !== null ? (
            <UnsubscribeMenu customerId={customer.id} who={who} from="SMS_MARKETING" />
          ) : undefined
        }
      >
        {marketingSmsWords(customer, now)}
      </ReadOnlyRow>
      <ReadOnlyRow label="Trip SMS">{tripSmsWords(customer, now)}</ReadOnlyRow>
    </GlassPanel>
  );
}
