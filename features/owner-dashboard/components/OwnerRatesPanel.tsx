"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, Plus } from "lucide-react";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import type { RateUnit } from "@/shared/domain/values";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCentsAsCurrency } from "@/shared/lib/utils/money-utils";
import { setMyNetRatesAction } from "../owner.actions";
import { rateLength } from "../owner-presentation";
import type { OwnerRate } from "../owner.types";

/** Lengths an owner can add a rate for. */
const ADDABLE: { unit: RateUnit; quantity: number }[] = [
  { unit: "HOUR", quantity: 2 },
  { unit: "HOUR", quantity: 3 },
  { unit: "HOUR", quantity: 4 },
  { unit: "HOUR", quantity: 6 },
  { unit: "HOUR", quantity: 8 },
  { unit: "DAY", quantity: 1 },
  { unit: "WEEK", quantity: 1 },
];

const lengthKey = (r: { unit: RateUnit; quantity: number }) => `${r.unit}:${r.quantity}`;

/** "1250", "1,250.00" or "$1,250" → cents; null when it isn't an amount. */
function centsFrom(text: string): number | null {
  const n = Number(text.replace(/[$,\s]/g, ""));
  return Number.isFinite(n) && n >= 0 && text.trim() !== "" ? Math.round(n * 100) : null;
}

const money = (cents: number) => formatCentsAsCurrency(cents, { showCents: cents % 100 !== 0 });

/**
 * The boat's trip lengths and, for the Owner role, what KOS pays them for
 * each (their net), edited a row at a time. Managers see the lengths only.
 * New nets apply to trips booked from now on, and the KOS team is told.
 * What guests pay isn't shown here (Luke #12): the team sets it.
 */
export function OwnerRatesPanel({
  boatId,
  rates,
  canEdit,
  className,
}: {
  boatId: string;
  rates: OwnerRate[];
  /** The Owner role: managers see no money. */
  canEdit: boolean;
  className?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<string>("");

  // A turned-off length is taken too: adding it again would save a net it never uses.
  const taken = new Set(rates.map(lengthKey));
  const addable = ADDABLE.filter((r) => !taken.has(lengthKey(r)));

  function open(key: string, cents: number | null) {
    setEditing(key);
    setValue(cents !== null ? String(cents / 100) : "");
    setError(null);
  }

  function save(rate: { unit: RateUnit; quantity: number }) {
    const cents = centsFrom(value);
    if (cents === null) {
      setError("Enter what you earn, in dollars.");
      return;
    }
    startTransition(async () => {
      const result = await setMyNetRatesAction({
        boatId,
        rates: [{ unit: rate.unit, quantity: rate.quantity, ownerNetCents: cents }],
      });
      if (!result.success) {
        const fieldError = result.fieldErrors ? Object.values(result.fieldErrors)[0]?.[0] : null;
        setError(fieldError ?? result.error ?? "That didn't save.");
        return;
      }
      toast({ title: result.message ?? "Saved" });
      setEditing(null);
      setAdding("");
      router.refresh();
    });
  }

  // A render helper, not a component: a nested component would remount the input on every keystroke.
  function editRow(rate: { unit: RateUnit; quantity: number }) {
    return (
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          save(rate);
        }}
      >
        <div className="relative w-32">
          <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">
            $
          </span>
          <Input
            autoFocus
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            aria-label={`What you earn for ${rateLength(rate)}`}
            aria-invalid={error ? true : undefined}
            className={cn("h-9 pl-7 text-right tabular-nums", error && "border-destructive")}
          />
        </div>
        <Button type="submit" className="h-9 rounded-full px-4" disabled={pending}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : null}
          Save
        </Button>
        <Button
          type="button"
          variant="glass"
          className="h-9 border-0 px-4"
          disabled={pending}
          onClick={() => {
            setEditing(null);
            setAdding("");
          }}
        >
          Cancel
        </Button>
        {error ? <p className="w-full text-xs text-destructive">{error}</p> : null}
      </form>
    );
  }

  return (
    <GlassPanel title={canEdit ? "Your rates" : "Trip lengths"} className={className}>
      {rates.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No trip lengths are set up for this boat yet.
        </p>
      ) : (
        <ul className="-mx-5 divide-y divide-glass-border border-y border-glass-border">
          {rates.map((r) => {
            const key = lengthKey(r);
            return (
              <li key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p
                    className={cn(
                      "text-sm font-medium",
                      r.isActive ? "text-foreground" : "text-muted-foreground"
                    )}
                  >
                    {r.label || rateLength(r)}
                  </p>
                  {r.label && r.label !== rateLength(r) ? (
                    <p className="text-xs text-muted-foreground">{rateLength(r)}</p>
                  ) : null}
                </div>
                {!r.isActive ? (
                  // Turned off by KOS (or unticked in the listing): only the team turns it back on.
                  <span className="text-xs text-muted-foreground">
                    Off: ask KOS to turn it back on
                  </span>
                ) : canEdit ? (
                  editing === key ? (
                    editRow(r)
                  ) : (
                    <div className="flex items-center gap-3">
                      <span
                        className={cn(
                          "text-sm tabular-nums",
                          r.ownerNetCents !== null
                            ? "font-semibold text-foreground"
                            : "text-muted-foreground"
                        )}
                      >
                        {r.ownerNetCents !== null ? money(r.ownerNetCents) : "Not set"}
                      </span>
                      <button
                        type="button"
                        onClick={() => open(key, r.ownerNetCents)}
                        className="flex size-8 items-center justify-center rounded-full bg-glass-inset text-muted-foreground transition-colors hover:text-foreground"
                        aria-label={`Change what you earn for ${rateLength(r)}`}
                      >
                        <Pencil className="size-3.5" />
                      </button>
                    </div>
                  )
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {canEdit && addable.length > 0 ? (
        adding ? (
          <div className="flex flex-wrap items-center gap-3">
            <select
              id="add-rate-length"
              value={adding}
              onChange={(e) => setAdding(e.target.value)}
              className="h-9 rounded-full bg-glass-inset px-4 text-sm text-foreground ring-1 ring-glass-border ring-inset"
              aria-label="Trip length"
            >
              {addable.map((r) => (
                <option key={lengthKey(r)} value={lengthKey(r)}>
                  {rateLength(r)}
                </option>
              ))}
            </select>
            {editRow(addable.find((r) => lengthKey(r) === adding) ?? addable[0])}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setValue("");
              setError(null);
              setAdding(lengthKey(addable[0]));
            }}
            className="flex items-center gap-1.5 self-start text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <Plus className="size-4" /> Add a trip length
          </button>
        )
      ) : null}

      <p className="text-xs text-muted-foreground">
        {canEdit
          ? "What KOS pays you for each trip. New rates apply to trips booked from now on: trips already priced keep theirs. The KOS team is told when you change one."
          : "The owner sets the rates for these lengths."}
      </p>
    </GlassPanel>
  );
}
