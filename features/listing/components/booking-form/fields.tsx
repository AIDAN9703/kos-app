"use client";

import * as React from "react";
import { ChevronDown, Info, Minus, Plus } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/shared/components/ui/tooltip";
import type { BookableRate } from "@/features/trips/my-trips.types";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money/cents";

/**
 * `inline` — render pickers in the document flow (use inside Vaul drawer / stacking contexts).
 * `popover` — default Radix popovers / select portaled to body.
 */
export type BookingPickerLayout = "popover" | "inline";

/* -------------------------------------------------------------------------- */
/*  Disclosure row — a tappable field that reveals a panel (calendar / times)  */
/*  inline (mobile drawer) or in a popover (desktop). Used as a row inside a    */
/*  divided field group, so it carries no border of its own.                   */
/* -------------------------------------------------------------------------- */

function RowContent({
  icon,
  label,
  value,
  placeholder,
  open,
  disabled,
}: {
  icon: React.ReactNode;
  label: string;
  value?: string;
  placeholder: string;
  open?: boolean;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-3.5 px-4 py-3.5 text-left">
      <span
        className={cn(
          "grid size-10 shrink-0 place-items-center rounded-xl transition-colors",
          disabled ? "bg-muted text-muted-foreground/50" : "bg-primary/[0.07] text-primary"
        )}
      >
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          {label}
        </div>
        <div
          className={cn(
            "truncate text-[15px] font-semibold",
            value ? "text-foreground" : "text-muted-foreground/70"
          )}
        >
          {value || placeholder}
        </div>
      </div>
      {!disabled && (
        <ChevronDown
          className={cn(
            "size-4 shrink-0 text-muted-foreground/60 transition-transform duration-200",
            open && "rotate-180"
          )}
          aria-hidden
        />
      )}
    </div>
  );
}

export function DisclosureRow({
  icon,
  label,
  value,
  placeholder,
  open,
  onOpenChange,
  disabled = false,
  layout,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  value?: string;
  placeholder: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  disabled?: boolean;
  layout: BookingPickerLayout;
  children: React.ReactNode;
}) {
  if (disabled) {
    return (
      <div className="opacity-60">
        <RowContent icon={icon} label={label} placeholder={placeholder} disabled />
      </div>
    );
  }

  const trigger = (
    <button
      type="button"
      onClick={() => onOpenChange(!open)}
      aria-expanded={open}
      className="block w-full transition-colors hover:bg-muted/40"
    >
      <RowContent icon={icon} label={label} value={value} placeholder={placeholder} open={open} />
    </button>
  );

  if (layout === "inline") {
    return (
      <div>
        {trigger}
        {open && <div className="px-4 pb-4">{children}</div>}
      </div>
    );
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange} modal>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={10}
        onOpenAutoFocus={(e) => e.preventDefault()}
        className="w-[var(--radix-popover-trigger-width)] rounded-2xl border-border p-3 shadow-xl"
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

/* -------------------------------------------------------------------------- */
/*  Info tooltip (hover/focus)                                                 */
/* -------------------------------------------------------------------------- */

export function InfoTooltip({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={label}
            className="inline-grid size-4 shrink-0 place-items-center rounded-full text-muted-foreground/70 transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-none"
          >
            <Info className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent className="max-w-[15rem] text-xs font-normal leading-relaxed">
          {children}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/* -------------------------------------------------------------------------- */
/*  Price header — the selected length, all in (rule 4.1)                      */
/* -------------------------------------------------------------------------- */

export function PriceHeader({ rate }: { rate: BookableRate | null }) {
  return (
    <div className="mb-5 flex items-end justify-between gap-3">
      <div className="flex items-baseline gap-1.5">
        <span className="text-[2rem] font-bold leading-none tracking-tight text-foreground">
          {rate ? formatCents(rate.allInCents, { showZeroCents: false }) : "—"}
        </span>
        {rate ? (
          <span className="text-sm font-medium text-muted-foreground">/ {rate.label}</span>
        ) : null}
      </div>
      <span className="flex items-center gap-1 text-xs text-muted-foreground">
        Service fee included
        <InfoTooltip label="About the price">
          The price you see is the full price: the charter, the cleaning fee and the service fee.
          Gratuity for the crew isn&apos;t included.
        </InfoTooltip>
      </span>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Lengths — pill selector, priced all in                                     */
/* -------------------------------------------------------------------------- */

export function DurationPills({
  rates,
  value,
  onChange,
}: {
  rates: BookableRate[];
  value: string;
  onChange: (rateId: string) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        Length
      </legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {rates.map((rate) => {
          const selected = rate.rateId === value;
          return (
            <button
              key={rate.rateId}
              type="button"
              onClick={() => onChange(rate.rateId)}
              aria-pressed={selected}
              className={cn(
                "flex flex-col items-center justify-center rounded-xl px-2 py-3 text-center transition-all",
                selected
                  ? "bg-primary text-white shadow-sm"
                  : "bg-slate-100 text-foreground hover:bg-slate-200/70"
              )}
            >
              <span className="text-base font-bold leading-tight">{rate.label}</span>
              <span
                className={cn(
                  "mt-0.5 text-xs font-medium",
                  selected ? "text-white/80" : "text-muted-foreground"
                )}
              >
                {formatCents(rate.allInCents, { showZeroCents: false })}
              </span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/* -------------------------------------------------------------------------- */
/*  Guest stepper (inline row control)                                         */
/* -------------------------------------------------------------------------- */

function StepperButton({
  onClick,
  disabled,
  children,
  label,
}: {
  onClick: () => void;
  disabled: boolean;
  children: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="grid size-9 place-items-center rounded-full bg-slate-100 text-foreground transition-colors hover:bg-slate-200/70 disabled:pointer-events-none disabled:opacity-30"
    >
      {children}
    </button>
  );
}

export function GuestStepper({
  icon,
  value,
  max,
  onChange,
}: {
  icon: React.ReactNode;
  value: number;
  max: number;
  onChange: (n: number) => void;
}) {
  return (
    <div className="flex items-center gap-3.5 px-4 py-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/[0.07] text-primary">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          Guests
        </div>
        <div className="text-[15px] font-semibold text-foreground">
          {value} {value === 1 ? "guest" : "guests"}
        </div>
      </div>
      <div className="flex items-center gap-3">
        <StepperButton
          label="Remove guest"
          onClick={() => onChange(Math.max(1, value - 1))}
          disabled={value <= 1}
        >
          <Minus className="size-4" />
        </StepperButton>
        <span className="w-5 text-center text-base font-semibold tabular-nums text-foreground">
          {value}
        </span>
        <StepperButton
          label="Add guest"
          onClick={() => onChange(Math.min(max, value + 1))}
          disabled={value >= max}
        >
          <Plus className="size-4" />
        </StepperButton>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Price breakdown                                                            */
/* -------------------------------------------------------------------------- */

/** One label/amount row in the price breakdown. */
function Line({ label, amount }: { label: string; amount: string }) {
  return (
    <div className="flex justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium tabular-nums text-foreground">{amount}</span>
    </div>
  );
}

/** The selected length's price: charter, cleaning, the one service fee, and the total. */
export function PriceBreakdown({
  rate,
  cleaningFeeCents,
}: {
  rate: BookableRate;
  cleaningFeeCents: number;
}) {
  const feeCents = rate.serviceFeeCents;
  const fmt = (cents: number) => formatCents(cents);
  return (
    <div className="space-y-2 rounded-2xl bg-slate-50 p-4">
      <Line label={`Charter · ${rate.label}`} amount={fmt(rate.charterCents)} />
      <div className="flex justify-between text-sm">
        <span className="text-muted-foreground">Captain</span>
        <span className="font-medium text-success">Included</span>
      </div>
      {cleaningFeeCents > 0 ? <Line label="Cleaning fee" amount={fmt(cleaningFeeCents)} /> : null}
      {feeCents > 0 ? <Line label="Service fee" amount={fmt(feeCents)} /> : null}
      <div className="mt-2 flex items-center justify-between border-t border-border pt-3">
        <span className="font-semibold text-foreground">Total</span>
        <span className="text-xl font-bold tabular-nums text-primary">{fmt(rate.allInCents)}</span>
      </div>
    </div>
  );
}

/** An add-on the boat offers, as the booking page lists it. */
export interface BookingAddOn {
  id: string;
  addOnId: string;
  name: string;
  priceCents: number;
  isComplimentary: boolean;
}

/** The guest's add-on picker on the booking page. Amounts are in USD. */
export function AddOnsPicker({
  addOns,
  quantities,
  onChange,
}: {
  addOns: BookingAddOn[];
  quantities: Record<string, number>;
  onChange: (addOnId: string, quantity: number) => void;
}) {
  const paid = addOns.filter((a) => !a.isComplimentary);
  const complimentary = addOns.filter((a) => a.isComplimentary);

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-foreground">Add-ons</p>
      <div className="divide-y divide-border overflow-hidden rounded-xl bg-slate-50">
        {paid.map((a) => {
          const qty = quantities[a.addOnId] ?? 0;
          return (
            <div key={a.id} className="flex items-center justify-between gap-3 p-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground">{a.name}</p>
                <p className="text-xs text-muted-foreground">{formatCents(a.priceCents)} each</p>
              </div>
              <div className="flex items-center gap-2">
                <StepperButton
                  label={`Remove one ${a.name}`}
                  disabled={qty === 0}
                  onClick={() => onChange(a.addOnId, Math.max(0, qty - 1))}
                >
                  <Minus className="size-3.5" />
                </StepperButton>
                <span className="w-5 text-center text-sm font-medium tabular-nums">{qty}</span>
                <StepperButton
                  label={`Add one ${a.name}`}
                  disabled={qty >= 100}
                  onClick={() => onChange(a.addOnId, qty + 1)}
                >
                  <Plus className="size-3.5" />
                </StepperButton>
              </div>
            </div>
          );
        })}
        {complimentary.map((a) => (
          <div key={a.id} className="flex items-center justify-between gap-3 p-3">
            <p className="truncate text-sm font-medium text-foreground">{a.name}</p>
            <span className="text-sm font-medium text-success">Included</span>
          </div>
        ))}
      </div>
    </div>
  );
}
