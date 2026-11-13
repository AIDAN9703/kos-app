import { Minus, Plus } from "lucide-react";

import { Button } from "@/shared/components/ui/button";
import { formatCents } from "@/shared/money/cents";

/** An add-on the boat offers, as the booking page lists it. */
export interface BookingAddOn {
  addOnId: string;
  name: string;
  priceCents: number;
  isComplimentary: boolean;
}

/** The boat's add-ons: the paid ones with how many to add, then what comes with the boat. */
export function AddOnsPicker({
  addOns,
  quantities,
  onChange,
}: {
  addOns: BookingAddOn[];
  quantities: Record<string, number>;
  onChange: (addOnId: string, quantity: number) => void;
}) {
  const paidFirst = [...addOns].sort(
    (a, b) => Number(a.isComplimentary) - Number(b.isComplimentary)
  );
  return (
    <ul className="divide-y divide-border">
      {paidFirst.map((addOn) => {
        const quantity = quantities[addOn.addOnId] ?? 0;
        return (
          <li
            key={addOn.addOnId}
            className="flex items-center justify-between gap-4 py-3.5 first:pt-0 last:pb-0"
          >
            <div className="min-w-0">
              <p className="truncate text-body font-semibold text-foreground">{addOn.name}</p>
              <p className="text-meta text-muted-foreground">
                {addOn.isComplimentary ? "Included" : `${formatCents(addOn.priceCents)} each`}
              </p>
            </div>
            {addOn.isComplimentary ? null : (
              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  variant="secondary"
                  size="icon-round"
                  aria-label={`Remove one ${addOn.name}`}
                  disabled={quantity === 0}
                  onClick={() => onChange(addOn.addOnId, quantity - 1)}
                >
                  <Minus aria-hidden />
                </Button>
                <span
                  className="w-6 text-center text-body font-semibold tabular-nums"
                  aria-live="polite"
                >
                  {quantity}
                </span>
                <Button
                  variant="secondary"
                  size="icon-round"
                  aria-label={`Add one ${addOn.name}`}
                  disabled={quantity >= 100}
                  onClick={() => onChange(addOn.addOnId, quantity + 1)}
                >
                  <Plus aria-hidden />
                </Button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
