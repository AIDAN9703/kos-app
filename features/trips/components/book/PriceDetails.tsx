import type { BoatQuote } from "@/features/trips/my-trips.types";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money/cents";

function Line({ name, amount }: { name: string; amount: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted-foreground">{name}</dt>
      <dd className="shrink-0 text-foreground tabular-nums">{amount}</dd>
    </div>
  );
}

/**
 * The price all in (rule 4.1), line by line as the trip will carry it: the
 * server's numbers (quoteBoatPrice). `updating` dims them while a change to
 * the add-ons is being priced. A length no rate covers has no price yet.
 */
export function PriceDetails({ quote, updating }: { quote: BoatQuote; updating: boolean }) {
  if (!quote.priced) {
    return (
      <p className="text-body text-muted-foreground">
        We&apos;ll price this length for you and send the total with the link to pay.
      </p>
    );
  }
  return (
    <dl
      aria-busy={updating}
      className={cn("space-y-2 text-body transition-opacity", updating && "opacity-50")}
    >
      {quote.lines.map((line, i) => (
        <Line key={i} name={line.label} amount={formatCents(line.amountCents)} />
      ))}
      <Line name="Captain and crew" amount="Included" />
      <div className="flex justify-between gap-4 border-t border-border pt-3 text-lead font-semibold text-foreground">
        <dt>Total</dt>
        <dd className="tabular-nums">{formatCents(quote.totalCents)}</dd>
      </div>
    </dl>
  );
}
