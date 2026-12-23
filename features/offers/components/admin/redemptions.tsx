import type { OfferListItem } from "../../offer.types";
import { usedPercent, usedWords } from "./offer-words";

/** How often an offer was redeemed, over a thin gold bar when it has a limit to fill. */
export function Redemptions({ offer }: { offer: Pick<OfferListItem, "used" | "maxUses"> }) {
  const percent = usedPercent(offer);
  return (
    <span className="ml-auto block w-24 text-right">
      <span className="text-sm font-semibold whitespace-nowrap tabular-nums">
        {usedWords(offer)}
      </span>
      {percent !== null ? (
        <span aria-hidden className="mt-1.5 block h-1 overflow-hidden rounded-full bg-chart-muted">
          <span
            className="block h-full rounded-full bg-highlight"
            style={{ width: `${percent}%` }}
          />
        </span>
      ) : null}
    </span>
  );
}
