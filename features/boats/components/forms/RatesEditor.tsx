"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, X } from "lucide-react";

import { saveBoatRatesAction } from "@/features/boats/boat-rates.actions";
import type { BoatRatesEditorVM } from "@/features/boats/boat-rates.types";
import {
  RATE_UNIT_LABELS,
  centsToDollarsInput,
  dollarsToCentsInput,
  rateLength,
} from "@/features/boats/boat-presentation";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/shared/components/ui/select";
import { Switch } from "@/shared/components/ui/switch";
import { RATE_UNITS, type RateUnit } from "@/shared/domain/values";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { allInFromCents, formatCents, guestPriceFromNet } from "@/shared/money";
import { cn } from "@/shared/lib/utils/general-utils";

interface Row {
  key: string;
  id?: string;
  unit: RateUnit;
  quantity: string;
  label: string;
  net: string;
  /** Empty: the guest price follows the net (rule 3.2). */
  price: string;
  isActive: boolean;
}

let nextKey = 0;
const newKey = () => `new-${++nextKey}`;

/** A new row's length: the first hourly length from 4 up that no rate uses yet. */
function freeHourLength(rows: Row[]): string {
  const used = new Set(rows.filter((r) => r.unit === "HOUR").map((r) => Number(r.quantity)));
  let quantity = 4;
  while (used.has(quantity)) quantity++;
  return String(quantity);
}

/** The first message in a failed save, and the rows its field keys ("rates.<i>.<field>") name. */
function saveErrors(
  result: { error?: string; fieldErrors?: Record<string, string[]> },
  sentKeys: string[]
): { message: string; rows: Record<string, string> } {
  const rows: Record<string, string> = {};
  for (const [field, messages] of Object.entries(result.fieldErrors ?? {})) {
    const index = /^rates\.(\d+)\./.exec(field)?.[1];
    const key = index === undefined ? undefined : sentKeys[Number(index)];
    if (key && messages[0] && !rows[key]) rows[key] = messages[0];
  }
  const message = Object.values(result.fieldErrors ?? {}).flat()[0] ?? result.error ?? "Couldn't save the rates.";
  return { message, rows };
}

function rowsFrom(vm: BoatRatesEditorVM): Row[] {
  return vm.rates.map((r) => ({
    key: r.id,
    id: r.id,
    unit: r.unit,
    quantity: String(r.quantity),
    label: r.label ?? "",
    net: centsToDollarsInput(r.ownerNetCents),
    price: r.guestPriceSetByStaff ? centsToDollarsInput(r.guestPriceCents) : "",
    isActive: r.isActive,
  }));
}

/**
 * The boat's rates: a length, the owner's net and the guest price. A guest
 * price left empty follows the net (net plus the boat's markup, rounded up);
 * one typed in stays as typed, and an owner's new net never changes it (rule
 * 3.4). A rate turned off stays here to edit. Trips already priced keep
 * their prices.
 */
export function RatesEditor({ editor }: { editor: BoatRatesEditorVM }) {
  const router = useRouter();
  const { toast } = useToast();
  const initial = useMemo(() => rowsFrom(editor), [editor]);
  const [rows, setRows] = useState<Row[]>(initial);
  const [error, setError] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();
  // After a save, the next server state replaces the rows: new ids, and a
  // removed rate that priced a trip comes back turned off.
  const [shown, setShown] = useState(initial);
  const [resetOnRefresh, setResetOnRefresh] = useState(false);
  if (shown !== initial) {
    setShown(initial);
    if (resetOnRefresh) {
      setRows(initial);
      setResetOnRefresh(false);
    }
  }

  const update = (key: string, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const fromNet = (net: string): number | null => {
    const cents = dollarsToCentsInput(net);
    if (cents === null || Number.isNaN(cents) || cents < 0) return null;
    return guestPriceFromNet(cents, editor.markupPercent, editor.priceRoundingCents);
  };

  /** What guests would pay per row now (null when it can't be worked out yet). */
  const guestCents = (r: Row): number | null => {
    if (r.price.trim() !== "") {
      const cents = dollarsToCentsInput(r.price);
      return cents === null || Number.isNaN(cents) ? null : cents;
    }
    return fromNet(r.net);
  };

  const fromPrice = allInFromCents({
    rates: rows.flatMap((r) => {
      const cents = r.isActive ? guestCents(r) : null;
      return cents !== null && cents >= 0
        ? [{ id: r.key, unit: r.unit, quantity: Number(r.quantity) || 1, guestPriceCents: cents, ownerNetCents: null, isActive: true }]
        : [];
    }),
    cleaningFeeCents: editor.cleaningFeeCents,
    serviceFeeBps: editor.serviceFeeBps,
  });

  const dirty = JSON.stringify(rows) !== JSON.stringify(initial);

  function save() {
    const payload: {
      id?: string;
      unit: RateUnit;
      quantity: number;
      ownerNetCents: number | null;
      guestPriceCents: number | null;
      label: string | null;
      isActive: boolean;
    }[] = [];
    const fail = (message: string, keys: string[]) => {
      setError(message);
      setRowErrors(Object.fromEntries(keys.map((k) => [k, message])));
    };
    const lengths = new Map<string, string>();
    for (const r of rows) {
      const quantity = Number(r.quantity);
      const net = dollarsToCentsInput(r.net);
      const price = dollarsToCentsInput(r.price);
      if (!Number.isInteger(quantity) || quantity < 1) {
        return fail("Each rate needs a length: a whole number of hours, days or weeks.", [r.key]);
      }
      const length = `${r.unit}:${quantity}`;
      const twin = lengths.get(length);
      if (twin) {
        return fail(`Two rates are ${rateLength(r.unit, quantity)}. Change the length of one of them.`, [twin, r.key]);
      }
      lengths.set(length, r.key);
      if ((net !== null && Number.isNaN(net)) || (price !== null && Number.isNaN(price))) {
        return fail("Prices are dollar amounts.", [r.key]);
      }
      if (net === null && price === null) {
        return fail(
          `Give the ${rateLength(r.unit, quantity)} rate a guest price, or the owner's net to work it out from.`,
          [r.key]
        );
      }
      payload.push({
        id: r.id,
        unit: r.unit,
        quantity,
        ownerNetCents: net,
        guestPriceCents: price,
        label: r.label.trim() || null,
        isActive: r.isActive,
      });
    }
    setError(null);
    setRowErrors({});
    const sentKeys = rows.map((r) => r.key);
    startTransition(async () => {
      const result = await saveBoatRatesAction({ boatId: editor.boatId, rates: payload });
      if (result.success) {
        toast({ title: "Rates saved" });
        setResetOnRefresh(true);
        router.refresh();
      } else {
        const failed = saveErrors(result, sentKeys);
        setError(failed.message);
        setRowErrors(failed.rows);
      }
    });
  }

  return (
    <div className="space-y-4">
      <p className="text-xs leading-relaxed text-muted-foreground">
        Leave the guest price empty to follow the owner&apos;s net: net plus {editor.markupPercent}% markup, rounded up to{" "}
        {formatCents(editor.priceRoundingCents, { showZeroCents: false })}.
        {editor.ownerIsHouse ? " This is a KOS Yachts boat, so it has no owner net: set the guest price." : null}
      </p>

      {rows.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-glass-border px-4 py-6 text-center text-sm text-muted-foreground">
          No rates yet. Add the lengths guests can book.
        </p>
      ) : (
        <div className="space-y-2">
          <div className="hidden grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 px-1 text-[11px] font-medium text-muted-foreground md:grid">
            <span>Length</span>
            <span>Name</span>
            <span>Owner&apos;s net</span>
            <span>Guest price</span>
            <span className="w-16 text-right">On</span>
          </div>
          {rows.map((r) => {
            const followsNet = r.price.trim() === "";
            const fromNetCents = fromNet(r.net);
            const rowError = rowErrors[r.key];
            return (
              <div
                key={r.key}
                className={cn(
                  "grid grid-cols-2 gap-2 rounded-2xl border border-glass-border bg-glass-inset p-2.5 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] md:items-center",
                  !r.isActive && "opacity-60",
                  rowError && "border-destructive/60"
                )}
              >
                <div className="col-span-2 flex gap-2 md:col-span-1">
                  <Input
                    inputMode="numeric"
                    aria-label="Length"
                    value={r.quantity}
                    onChange={(e) => update(r.key, { quantity: e.target.value })}
                    className="h-9 w-16 rounded-xl tabular-nums"
                  />
                  <Select value={r.unit} onValueChange={(v) => update(r.key, { unit: v as RateUnit })}>
                    <SelectTrigger className="h-9 min-w-0 flex-1 rounded-xl" aria-label="Unit">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {RATE_UNITS.map((u) => (
                        <SelectItem key={u} value={u}>
                          {Number(r.quantity) === 1 ? RATE_UNIT_LABELS[u].one : RATE_UNIT_LABELS[u].many}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Input
                  aria-label="Name"
                  value={r.label}
                  placeholder="Optional"
                  onChange={(e) => update(r.key, { label: e.target.value })}
                  className="col-span-2 h-9 rounded-xl md:col-span-1"
                />
                <MoneyInput
                  ariaLabel="Owner's net"
                  value={r.net}
                  placeholder={editor.ownerIsHouse ? "None" : "Not set"}
                  onChange={(v) => update(r.key, { net: v })}
                />
                <div className="space-y-0.5">
                  <MoneyInput
                    ariaLabel="Guest price"
                    value={r.price}
                    placeholder={fromNetCents !== null ? centsToDollarsInput(fromNetCents) : "Price"}
                    onChange={(v) => update(r.key, { price: v })}
                  />
                  <p className="px-1 text-[10px] text-muted-foreground">
                    {followsNet ? (
                      fromNetCents !== null ? "Follows the net" : "Needs a price or a net"
                    ) : r.net.trim() !== "" ? (
                      <button type="button" className="underline-offset-2 hover:underline" onClick={() => update(r.key, { price: "" })}>
                        Set by hand. Follow the net
                      </button>
                    ) : (
                      "Set by hand"
                    )}
                  </p>
                </div>
                <div className="col-span-2 flex items-center justify-end gap-1 md:col-span-1 md:w-16">
                  <Switch
                    checked={r.isActive}
                    onCheckedChange={(v) => update(r.key, { isActive: v })}
                    aria-label="Guests can book this rate"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="size-8 rounded-full p-0 text-muted-foreground"
                    aria-label="Remove this rate"
                    onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                  >
                    <X className="size-4" />
                  </Button>
                </div>
                {rowError ? <p className="col-span-full px-1 text-xs text-destructive">{rowError}</p> : null}
              </div>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          type="button"
          variant="glass"
          className="h-9 gap-1.5 rounded-full border-0 px-4"
          onClick={() =>
            setRows((rs) => [
              ...rs,
              { key: newKey(), unit: "HOUR", quantity: freeHourLength(rs), label: "", net: "", price: "", isActive: true },
            ])
          }
        >
          <Plus className="size-4" />
          Add a rate
        </Button>
        <p className="text-xs text-muted-foreground">
          {fromPrice !== null
            ? `Guests see "from ${formatCents(fromPrice, { showZeroCents: false })}", with cleaning and the service fee.`
            : "Guests see no price until a rate is on."}
        </p>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      <div className="flex items-center justify-end gap-2">
        {dirty ? (
          <Button
            type="button"
            variant="ghost"
            className="rounded-full"
            onClick={() => {
              setRows(initial);
              setError(null);
              setRowErrors({});
            }}
            disabled={pending}
          >
            Undo changes
          </Button>
        ) : null}
        <Button type="button" className="rounded-full px-5 font-semibold" onClick={save} disabled={!dirty || pending}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : "Save rates"}
        </Button>
      </div>
    </div>
  );
}

function MoneyInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel: string;
}) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">$</span>
      <Input
        inputMode="decimal"
        aria-label={ariaLabel}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 rounded-xl pl-7 tabular-nums"
      />
    </div>
  );
}
