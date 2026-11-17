import { cn } from "@/shared/lib/utils/general-utils";
import { InfoHint } from "./info-hint";

export interface PriceLine {
  name: string;
  /** Already formatted: "$3,500.00", "Included". */
  amount: string;
  /** It comes with the price: the amount shows green. */
  included?: boolean;
  /** What the line is, behind a small (i). */
  hint?: string;
}

/**
 * A price, line by line, over its total: the booking card's and the booking
 * page's. `updating` dims it while new numbers are on their way.
 */
export function PriceLines({
  lines,
  total,
  updating = false,
}: {
  lines: PriceLine[];
  total: string;
  updating?: boolean;
}) {
  return (
    <dl
      aria-busy={updating}
      className={cn("space-y-3 text-body transition-opacity", updating && "opacity-50")}
    >
      {lines.map((line, i) => (
        <div key={i} className="flex justify-between gap-4">
          <dt className="flex items-center gap-1.5 text-foreground">
            {line.name}
            {line.hint ? <InfoHint label={`About the ${line.name}`}>{line.hint}</InfoHint> : null}
          </dt>
          <dd
            className={cn(
              "shrink-0 tabular-nums",
              line.included ? "font-semibold text-success" : "text-foreground"
            )}
          >
            {line.amount}
          </dd>
        </div>
      ))}
      <div className="flex justify-between gap-4 border-t border-border pt-4 font-semibold text-foreground">
        <dt>Total</dt>
        <dd className="tabular-nums">{total}</dd>
      </div>
    </dl>
  );
}
