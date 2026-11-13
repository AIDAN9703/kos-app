import { Minus, Plus } from "lucide-react";

import type { BookableRate } from "@/features/trips/my-trips.types";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money/cents";

/** The booking card's pieces: the price, the cells of its one field group, the price lines. */

const cellName = "block text-xs leading-4 font-semibold text-foreground";

/** The price of the picked length, all in (rule 4.1). */
export function PriceHeader({ rate }: { rate: BookableRate }) {
  return (
    <p className="text-foreground">
      <span className="text-[26px] leading-8 font-semibold tracking-tight">
        {formatCents(rate.allInCents, { showZeroCents: false })}
      </span>
      <span className="text-base text-muted-foreground"> for {rate.label}</span>
      <span className="block text-sm text-muted-foreground">Service fee included</span>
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
          "block truncate text-[15px] leading-6",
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

/** The picked length's price, line by line: the charter, cleaning, the one service fee, the total. */
export function PriceLines({
  rate,
  cleaningFeeCents,
}: {
  rate: BookableRate;
  cleaningFeeCents: number;
}) {
  const lines = [
    { name: `Charter, ${rate.label}`, amount: formatCents(rate.charterCents) },
    { name: "Captain and crew", amount: "Included" },
    cleaningFeeCents > 0 ? { name: "Cleaning fee", amount: formatCents(cleaningFeeCents) } : null,
    rate.serviceFeeCents > 0
      ? { name: "Service fee", amount: formatCents(rate.serviceFeeCents) }
      : null,
  ].filter((line) => line !== null);

  return (
    <dl className="space-y-2 text-[15px]">
      {lines.map((line) => (
        <div key={line.name} className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{line.name}</dt>
          <dd className="text-foreground tabular-nums">{line.amount}</dd>
        </div>
      ))}
      <div className="flex justify-between gap-3 border-t border-border pt-3 text-base font-semibold text-foreground">
        <dt>Total</dt>
        <dd className="tabular-nums">{formatCents(rate.allInCents)}</dd>
      </div>
    </dl>
  );
}
