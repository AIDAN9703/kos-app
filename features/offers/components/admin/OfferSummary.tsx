import { GlassPanel } from "@/shared/admin/components/glass";
import { KeyValueRow } from "@/shared/components/blocks/key-value";
import { Badge } from "@/shared/components/ui/badge";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money/cents";
import type { OfferExample } from "../../domain/offer-rules";
import { OfferFacts } from "./offer-facts";
import { STATUS_CHIP, termLines, type DraftOffer } from "./offer-words";

/**
 * The offer as it stands on the form: its code and its terms, a line each, and its status once it's
 * saved. With a discount to work out, what it leaves KOS on one usual charter, in amber when that's
 * a loss; a fixed amount asks for its minimum charter price first.
 */
export function OfferSummary({
  offer,
  saved,
  example,
  now,
}: {
  offer: DraftOffer;
  /** False while it's being created: it has no status yet. */
  saved: boolean;
  example: OfferExample | null;
  now: Date;
}) {
  const chip = STATUS_CHIP[offer.status];
  const needsMinimum = offer.amountCents !== null && offer.minCharterCents === null;
  return (
    <GlassPanel title="Summary" aside={saved ? <Badge tone={chip.tone}>{chip.label}</Badge> : null}>
      {offer.code ? (
        <p className="text-2xl font-semibold tracking-wide break-all">{offer.code}</p>
      ) : (
        <p className="text-sm text-muted-foreground">Promo code</p>
      )}
      <ul className="flex list-disc flex-col gap-2 pl-4 text-sm marker:text-muted-foreground">
        {termLines(offer, now).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {example ? (
        <Margin example={example} />
      ) : needsMinimum ? (
        <p className="border-t border-border pt-4 text-xs text-pretty text-muted-foreground">
          Enter a minimum charter price to estimate what KOS keeps.
        </p>
      ) : null}
    </GlassPanel>
  );
}

function Margin({ example }: { example: OfferExample }) {
  const dollars = (cents: number) => formatCents(cents, { showZeroCents: false });
  const { losesMoney } = example;
  return (
    <div className="flex flex-col gap-3 border-t border-border pt-4">
      <OfferFacts>
        <KeyValueRow label="Example charter" value={dollars(example.charterCents)} />
        <KeyValueRow label="Customer saves" value={dollars(example.guestSavesCents)} />
        <KeyValueRow
          label="KOS keeps"
          value={
            <span className={cn(losesMoney && "text-warning")}>{dollars(example.aboutCents)}</span>
          }
        />
      </OfferFacts>
      <p role="status" className="text-xs text-muted-foreground">
        {losesMoney ? (
          <span className="mb-1 block font-semibold text-warning">
            KOS loses money at this discount.
          </span>
        ) : null}
        Estimated at a 15% markup, after card fees.
      </p>
    </div>
  );
}
