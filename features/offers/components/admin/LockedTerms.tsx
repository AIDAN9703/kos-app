import Link from "next/link";
import { KeyValueList, KeyValueRow } from "@/shared/components/blocks/key-value";
import { Button } from "@/shared/components/ui/button";
import { dealWords } from "../../domain/offer-rules";
import type { TicketOffer } from "./offer-form-state";
import { minimumWords, OFFERS_PATH, whoWords } from "./offer-words";

/**
 * What can't change once a trip has the code or people were emailed it, as plain text, and the way
 * to a new deal.
 */
export function LockedTerms({ offer, offerId }: { offer: TicketOffer; offerId: string }) {
  const minimum = minimumWords(offer.minCharterCents);
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-lead font-semibold">What can&apos;t change</h2>
      <KeyValueList>
        <KeyValueRow label="Code" value={offer.code} />
        <KeyValueRow
          label="Takes off"
          value={`${dealWords(offer)} the charter`}
          sub={minimum ?? undefined}
        />
        <KeyValueRow label="Who can use it" value={whoWords(offer)} />
      </KeyValueList>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-muted p-4">
        <p className="min-w-0 flex-[1_1_18rem] text-meta">
          People already have {offer.code}, so what it gives stays as it is. For a different deal,
          make a new offer and turn this one off.
        </p>
        <Button asChild variant="glass" size="pill">
          <Link href={`${OFFERS_PATH}/new?from=${offerId}`}>Copy into a new offer</Link>
        </Button>
      </div>
    </section>
  );
}
