"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus } from "lucide-react";
import { rateLength } from "@/features/boats/boat-presentation";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";
import { MoneyInput } from "@/shared/components/ui/money-input";
import { EditRow, InfoRow, saveError } from "@/shared/components/EditRow";
import { Button } from "@/shared/components/ui/button";
import { Field } from "@/shared/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import type { RateUnit } from "@/shared/domain/values";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import { formatCentsAsCurrency } from "@/shared/lib/utils/money-utils";
import { setMyNetRatesAction } from "../owner.actions";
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
const NOT_AN_AMOUNT = "Enter what you earn, in dollars.";

/**
 * The boat's trip lengths and, for the Owner role, what KOS pays them for
 * each (their net), edited a row at a time with the pencil. Managers see the
 * lengths only. New nets apply to trips booked from now on, and the KOS team
 * is told. What guests pay isn't shown here (Luke #12): the team sets it.
 *
 * The rows keep a list's width (26rem), so a length and its amount read
 * together on a wide page; the note about them sits beside them there.
 * `readOnly` (an admin's "Open as owner") shows the nets without pencils.
 * `extra` is a last row under them (the owner's "Ask me before each booking").
 */
export function OwnerRatesPanel({
  boatId,
  rates,
  canEdit,
  readOnly = false,
  extra,
  className,
}: {
  boatId: string;
  rates: OwnerRate[];
  /** The Owner role: managers see no money. */
  canEdit: boolean;
  readOnly?: boolean;
  extra?: ReactNode;
  className?: string;
}) {
  const { toast } = useToast();

  // A turned-off length is taken too: adding it again would save a net it never uses.
  const taken = new Set(rates.map(lengthKey));
  const addable = ADDABLE.filter((r) => !taken.has(lengthKey(r)));

  async function saveNet(
    rate: { unit: RateUnit; quantity: number },
    text: string
  ): Promise<ActionResponse<unknown>> {
    const cents = centsFrom(text);
    if (cents === null) return { success: false, error: NOT_AN_AMOUNT };
    const result = await setMyNetRatesAction({
      boatId,
      rates: [{ unit: rate.unit, quantity: rate.quantity, ownerNetCents: cents }],
    });
    if (result.success) toast({ title: result.message ?? "Saved" });
    return result;
  }

  return (
    <GlassPanel
      title={canEdit ? "Your rates" : "Trip lengths"}
      aside={readOnly ? <span className="text-[13px] text-muted-foreground">Read-only</span> : null}
      className={className}
    >
      <div className="@container">
        <div className="flex flex-col gap-4 @3xl:grid @3xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] @3xl:items-start @3xl:gap-x-12">
          <div className="flex flex-col gap-4">
            {rates.length === 0 ? (
              <EmptyLine>No trip lengths are set up for this boat yet.</EmptyLine>
            ) : (
              <div className="flex flex-col">
                {rates.map((r) => {
                  const length = rateLength(r.unit, r.quantity);
                  const label =
                    r.label && r.label !== length ? `${r.label} (${length})` : r.label || length;
                  if (!r.isActive || !canEdit) {
                    return (
                      <InfoRow
                        key={r.id}
                        label={label}
                        value={
                          r.isActive ? null : (
                            // Turned off by KOS (or unticked in the listing): only the team turns it back on.
                            <span className="text-[13px] font-normal text-muted-foreground">
                              Off: ask KOS to turn it back on
                            </span>
                          )
                        }
                      />
                    );
                  }
                  return (
                    <EditRow
                      key={r.id}
                      label={label}
                      value={
                        r.ownerNetCents !== null ? (
                          <span className="tabular-nums">{money(r.ownerNetCents)}</span>
                        ) : (
                          <span className="font-normal text-muted-foreground">Not set</span>
                        )
                      }
                      initial={r.ownerNetCents !== null ? String(r.ownerNetCents / 100) : ""}
                      readOnly={readOnly}
                      edit={(draft, set) => (
                        <div className="w-full sm:w-44">
                          <MoneyInput
                            autoFocus
                            placeholder="1250"
                            value={draft}
                            onChange={(e) => set(e.target.value)}
                            aria-label={`What you earn for ${length}`}
                          />
                        </div>
                      )}
                      onSave={(draft) => saveNet(r, draft)}
                    />
                  );
                })}
              </div>
            )}

            {canEdit && !readOnly && addable.length > 0 ? (
              <AddLength addable={addable} save={saveNet} />
            ) : null}
            {extra ? <div className="border-t border-glass-border">{extra}</div> : null}
          </div>

          {/* Beside the rows on a wide panel: level with the first row's words. */}
          <p className="text-[13px] leading-relaxed text-muted-foreground @3xl:pt-3">
            {canEdit
              ? "What KOS pays you for each trip. New rates apply to trips booked from now on: trips already priced keep theirs. The KOS team is told when you change one."
              : "The owner sets the rates for these lengths."}
          </p>
        </div>
      </div>
    </GlassPanel>
  );
}

/** "Add a trip length": a length the boat doesn't have yet and what they earn for it. */
function AddLength({
  addable,
  save,
}: {
  addable: { unit: RateUnit; quantity: number }[];
  save: (
    rate: { unit: RateUnit; quantity: number },
    text: string
  ) => Promise<ActionResponse<unknown>>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(lengthKey(addable[0]));
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function close() {
    setOpen(false);
    setAmount("");
    setError(null);
  }

  if (!open) {
    return (
      <Button
        type="button"
        variant="glass"
        size="pill-sm"
        className="gap-1.5 self-start"
        onClick={() => {
          setKey(lengthKey(addable[0]));
          setOpen(true);
        }}
      >
        <Plus aria-hidden />
        Add a trip length
      </Button>
    );
  }

  return (
    <form
      className="flex flex-col gap-3 border-t border-glass-border pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        const rate = addable.find((r) => lengthKey(r) === key) ?? addable[0];
        setError(null);
        start(async () => {
          const result = await save(rate, amount);
          if (!result.success) {
            setError(saveError(result));
            return;
          }
          close();
          router.refresh();
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Trip length" htmlFor="add-rate-length">
          <Select value={key} onValueChange={setKey}>
            <SelectTrigger id="add-rate-length">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {addable.map((r) => (
                <SelectItem key={lengthKey(r)} value={lengthKey(r)}>
                  {rateLength(r.unit, r.quantity)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="You earn" htmlFor="add-rate-net" error={error}>
          <MoneyInput
            id="add-rate-net"
            autoFocus
            placeholder="1250"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "add-rate-net-message" : undefined}
          />
        </Field>
      </div>
      <div className="flex items-center gap-2">
        <Button type="submit" size="pill-sm" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : "Save"}
        </Button>
        <Button type="button" size="pill-sm" variant="glass" disabled={pending} onClick={close}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
