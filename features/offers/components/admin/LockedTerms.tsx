import Link from "next/link";
import { GlassPanel } from "@/shared/admin/components/glass";
import { KeyValueRow } from "@/shared/components/blocks/key-value";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { formatCents } from "@/shared/money/cents";
import { dealWords } from "../../domain/offer-rules";
import { OfferFacts } from "./offer-facts";
import { eligibilityWords, OFFERS_PATH, type DraftOffer } from "./offer-words";

/** What can't change once a trip has the code or people were emailed it, and the way to new terms. */
export function LockedTerms({ offer, offerId }: { offer: DraftOffer; offerId: string }) {
  const { minCharterCents } = offer;
  return (
    <GlassPanel
      title="Locked terms"
      aside={
        <Button asChild variant="glass" size="pill-sm">
          <Link href={`${OFFERS_PATH}/new?from=${offerId}`}>Duplicate</Link>
        </Button>
      }
    >
      <p className="text-sm text-muted-foreground">
        These terms can&apos;t be changed once an offer has been redeemed or emailed. Duplicate it
        to create an offer with different terms.
      </p>
      <OfferFacts>
        <KeyValueRow label="Promo code" value={<Badge tone="offer">{offer.code}</Badge>} />
        <KeyValueRow label="Discount" value={`${dealWords(offer)} the charter price`} />
        {minCharterCents !== null ? (
          <KeyValueRow
            label="Minimum charter price"
            value={formatCents(minCharterCents, { showZeroCents: false })}
          />
        ) : null}
        <KeyValueRow label="Eligibility" value={eligibilityWords(offer)} />
      </OfferFacts>
    </GlassPanel>
  );
}
