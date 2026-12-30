import { Minus, Plus } from "lucide-react";

import type { BookableRate } from "@/features/trips/my-trips.types";
import { Button } from "@/shared/components/ui/button";
import type { PriceLine } from "@/shared/components/ui/price-lines";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money/cents";
import { SERVICE_FEE_NOTE } from "@/shared/money/lines";

/** The booking card's pieces: the price, the cells of its one field group, what its price is made of. */

const cellName = "block text-xs leading-4 font-semibold text-foreground";

/** The price of the picked length, before the service fee (rule 4.1). */
export function PriceHeader({ rate }: { rate: BookableRate }) {
  return (
    <p className="text-foreground">
      <span className="text-[26px] leading-8 font-semibold tracking-tight">
        {formatCents(rate.priceCents, { showZeroCents: false })}
      </span>
      <span className="text-base text-muted-foreground"> for {rate.label}</span>
      <span className="block text-sm text-muted-foreground">Plus service fee</span>
    </p>
  );
}

/** One cell of the field group that opens a picker: its name over what was picked. */
export function PickerCell({
  name,
  value,
  placeholder,
  open,
  onClick,
}: {
  name: string;
  value?: string;
  placeholder: string;
  /** Its picker is the one showing. */
  open: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      className={cn(
        "min-w-0 px-3.5 py-2.5 text-left transition-colors hover:bg-secondary/60 focus-visible:bg-secondary/60 focus-visible:outline-none",
        open && "bg-secondary/60"
      )}
    >
      <span className={cellName}>{name}</span>
      <span
        className={cn(
          "block text-[15px] leading-6",
          value ? "text-foreground" : "text-muted-foreground"
        )}
      >
        {value || placeholder}
      </span>
    </button>
  );
}

/** The group's last row: how many are coming, from 1 to what the boat takes. */
export function GuestsRow({
  value,
  max,
  onChange,
}: {
  value: number;
  max: number;
  onChange: (guests: number) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Guests"
      className="flex items-center justify-between py-2 pr-2 pl-3.5"
    >
      <p>
        <span className={cellName}>Guests</span>
        <span className="block text-[15px] leading-6 text-foreground" aria-live="polite">
          {value} {value === 1 ? "guest" : "guests"}
          <span className="text-muted-foreground"> of {max}</span>
        </span>
      </p>
      <div className="flex items-center gap-1.5">
        <Button
          variant="secondary"
          size="icon-round"
          onClick={() => onChange(Math.max(1, value - 1))}
          disabled={value <= 1}
          aria-label="Fewer guests"
        >
          <Minus aria-hidden />
        </Button>
        <Button
          variant="secondary"
          size="icon-round"
          onClick={() => onChange(Math.min(max, value + 1))}
          disabled={value >= max}
          aria-label="More guests"
        >
          <Plus aria-hidden />
        </Button>
      </div>
    </div>
  );
}

/** The picked length's price, line by line: the charter, the crew, cleaning, the one service fee. */
export function rateLines(rate: BookableRate, cleaningFeeCents: number): PriceLine[] {
  return [
    { name: `Charter, ${rate.label}`, amount: formatCents(rate.charterCents) },
    { name: "Captain and crew selection", amount: "Included", included: true },
    ...(cleaningFeeCents > 0
      ? [{ name: "Cleaning fee", amount: formatCents(cleaningFeeCents) }]
      : []),
    ...(rate.serviceFeeCents > 0
      ? [
          {
            name: "Service fee",
            amount: formatCents(rate.serviceFeeCents),
            hint: SERVICE_FEE_NOTE,
          },
        ]
      : []),
  ];
}
