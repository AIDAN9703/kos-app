import { GlassPanel } from "@/shared/admin/components/glass";
import { KeyValueRow } from "@/shared/components/blocks/key-value";
import { Badge } from "@/shared/components/ui/badge";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money/cents";
import type { OfferExample } from "../../domain/offer-rules";
import { OfferFacts } from "./offer-facts";
import { discountWords, STATUS_CHIP, termLines, type DraftOffer } from "./offer-words";

/** Under the terms with a hairline between, or beside them where the panel is wide (a tablet). */
const UNDER = "border-t border-border pt-4 @2xl:border-t-0 @2xl:pt-0";

/** What isn't typed yet holds its place, so the lines under it stay where they are. */
const BLANK = "font-normal text-muted-foreground";

/**
 * The offer as it stands on the form: its code and its discount, then its terms, a line each, and
 * its status once it's saved. With a discount to work out, what it leaves KOS on one usual charter,
 * in amber when that's a loss; a fixed amount asks for its minimum charter price first.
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
  const discount = discountWords(offer);
  const needsMinimum = offer.amountCents !== null && offer.minCharterCents === null;
  return (
    <GlassPanel title="Summary" aside={saved ? <Badge tone={chip.tone}>{chip.label}</Badge> : null}>
      <div className="@container">
        <div className="flex flex-col gap-4 @2xl:grid @2xl:grid-cols-2 @2xl:gap-10">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1 font-semibold">
              <p className={cn("text-2xl", offer.code ? "tracking-wide break-all" : BLANK)}>
                {offer.code || "No promo code yet"}
              </p>
              <p className={cn("text-body", !discount && BLANK)}>{discount ?? "No discount yet"}</p>
            </div>
            <ul className="flex list-disc flex-col gap-2 pl-4 text-sm marker:text-muted-foreground">
              {termLines(offer, now).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
          {example ? (
            <Margin example={example} />
          ) : needsMinimum ? (
            <p className={cn(UNDER, "text-xs text-pretty text-muted-foreground")}>
              Enter a minimum charter price to estimate what KOS keeps.
            </p>
          ) : null}
        </div>
      </div>
    </GlassPanel>
  );
}

function Margin({ example }: { example: OfferExample }) {
  const dollars = (cents: number) => formatCents(cents, { showZeroCents: false });
  const { losesMoney } = example;
  return (
    <div className={cn(UNDER, "flex flex-col gap-3")}>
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
