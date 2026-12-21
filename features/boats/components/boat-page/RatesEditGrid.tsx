"use client";

import { useMemo, useState, useTransition, type ReactNode } from "react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { Switch } from "@/shared/components/ui/switch";
import { RATE_UNITS, type RateUnit } from "@/shared/domain/values";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { allInFromCents, formatCents, guestPriceFromNet } from "@/shared/money";
import { cn } from "@/shared/lib/utils/general-utils";
import { MoneyInput } from "@/shared/components/ui/money-input";
import { EmptyLine } from "@/shared/admin/components/EmptyState";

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

type RowField = "quantity" | "net" | "price";
interface RowError {
  message: string;
  /** The inputs the message is about; empty for row-level errors (unit, name). */
  fields: RowField[];
}
const SERVER_FIELDS: Record<string, RowField> = {
  quantity: "quantity",
  ownerNetCents: "net",
  guestPriceCents: "price",
};

/** From md up: length, name, owner's net, guest price, then the switch and remove. */
const COLUMNS = "md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]";

let nextKey = 0;
const newKey = () => `new-${++nextKey}`;

/** A new row's length: the first hourly length from 4 up that no rate uses yet. */
function freeHourLength(rows: Row[]): string {
  const used = new Set(rows.filter((r) => r.unit === "HOUR").map((r) => Number(r.quantity)));
  let quantity = 4;
  while (used.has(quantity)) quantity++;
  return String(quantity);
}

/** A control's label on a phone; from md up the header row names the columns. */
function PhoneLabel({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden className="text-[13px] font-medium text-foreground/85 md:hidden">
      {children}
    </span>
  );
}

/** The first message in a failed save, and the rows its field keys ("rates.<i>.<field>") name. */
function saveErrors(
  result: { error?: string; fieldErrors?: Record<string, string[]> },
  sentKeys: string[]
): { message: string; rows: Record<string, RowError> } {
  const rows: Record<string, RowError> = {};
  for (const [field, messages] of Object.entries(result.fieldErrors ?? {})) {
    const match = /^rates\.(\d+)\.(\w+)/.exec(field);
    const key = match ? sentKeys[Number(match[1])] : undefined;
    if (match && key && messages[0] && !rows[key]) {
      const rowField = SERVER_FIELDS[match[2]];
      rows[key] = { message: messages[0], fields: rowField ? [rowField] : [] };
    }
  }
  const message =
    Object.values(result.fieldErrors ?? {}).flat()[0] ?? result.error ?? "Couldn't save the rates.";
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
 * The boat page's rates, opened to edit (PORTALS 9.8, Rates and money): a
 * length, the owner's net and the guest price per rate. A guest price left
 * empty follows the net (net plus the boat's margin, rounded up); one typed
 * in stays as typed, and an owner's new net never changes it (rule 3.4). A
 * rate turned off stays here to edit. Trips already priced keep their
 * prices. Saves the whole set at once, then closes. A KOS fleet boat keeps
 * the net column, for a fleet share (PORTALS 8.4), but a fleet price typed
 * without one needs no word under it.
 */
export function RatesEditGrid({
  editor,
  onDone,
}: {
  editor: BoatRatesEditorVM;
  onDone: () => void;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const initial = useMemo(() => rowsFrom(editor), [editor]);
  const [rows, setRows] = useState<Row[]>(initial);
  const [error, setError] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, RowError>>({});
  const [pending, startTransition] = useTransition();
  const update = (key: string, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const fromNet = (net: string): number | null => {
    const cents = dollarsToCentsInput(net);
    if (cents === null || Number.isNaN(cents) || cents < 0) return null;
    // The grid opens only for a viewer who sees the margin (editor.canEditRates).
    return guestPriceFromNet(cents, editor.markupPercent ?? 0, editor.priceRoundingCents);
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
        ? [
            {
              id: r.key,
              unit: r.unit,
              quantity: Number(r.quantity) || 1,
              guestPriceCents: cents,
              ownerNetCents: null,
              isActive: true,
            },
          ]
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
    const fail = (message: string, keys: string[], fields: RowField[]) => {
      setError(message);
      setRowErrors(Object.fromEntries(keys.map((k) => [k, { message, fields }])));
    };
    const lengths = new Map<string, string>();
    for (const r of rows) {
      const quantity = Number(r.quantity);
      const net = dollarsToCentsInput(r.net);
      const price = dollarsToCentsInput(r.price);
      if (!Number.isInteger(quantity) || quantity < 1) {
        return fail(
          "Each rate needs a length: a whole number of hours, days or weeks.",
          [r.key],
          ["quantity"]
        );
      }
      const length = `${r.unit}:${quantity}`;
      const twin = lengths.get(length);
      if (twin) {
        return fail(
          `Two rates are ${rateLength(r.unit, quantity)}. Change the length of one of them.`,
          [twin, r.key],
          ["quantity"]
        );
      }
      lengths.set(length, r.key);
      if ((net !== null && Number.isNaN(net)) || (price !== null && Number.isNaN(price))) {
        const bad: RowField[] = [];
        if (net !== null && Number.isNaN(net)) bad.push("net");
        if (price !== null && Number.isNaN(price)) bad.push("price");
        return fail("Prices are dollar amounts.", [r.key], bad);
      }
      if (net === null && price === null) {
        return fail(
          `Give the ${rateLength(r.unit, quantity)} rate a guest price, or the owner's net to work it out from.`,
          [r.key],
          ["net", "price"]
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
        router.refresh();
        onDone();
      } else {
        const failed = saveErrors(result, sentKeys);
        setError(failed.message);
        setRowErrors(failed.rows);
      }
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {rows.length === 0 ? (
        <EmptyLine>No rates yet. Add the lengths guests can book.</EmptyLine>
      ) : (
        <div className="flex flex-col">
          <div
            className={cn(
              "hidden gap-2 pb-2 text-xs font-medium text-muted-foreground md:grid",
              COLUMNS
            )}
          >
            <span>Length</span>
            <span>Name</span>
            <span>Owner&apos;s net</span>
            <span>Guest price</span>
            <span className="w-[84px] text-right">On</span>
          </div>
          {rows.map((r) => {
            const followsNet = r.price.trim() === "";
            const fromNetCents = fromNet(r.net);
            const rowError = rowErrors[r.key];
            const invalid = (f: RowField) => rowError?.fields.includes(f) ?? false;
            return (
              <div
                key={r.key}
                className={cn(
                  "grid grid-cols-2 gap-x-2 gap-y-3 border-t border-glass-border py-3 md:items-start md:gap-y-2",
                  COLUMNS,
                  !r.isActive && "opacity-60"
                )}
              >
                <div className="col-span-2 flex min-w-0 flex-col gap-1.5 md:col-span-1">
                  <PhoneLabel>Length</PhoneLabel>
                  <div className="flex gap-2">
                    <Input
                      inputMode="numeric"
                      aria-label="Length"
                      aria-invalid={invalid("quantity")}
                      value={r.quantity}
                      onChange={(e) => update(r.key, { quantity: e.target.value })}
                      className="w-16 tabular-nums"
                    />
                    <Select
                      value={r.unit}
                      onValueChange={(v) => update(r.key, { unit: v as RateUnit })}
                    >
                      <SelectTrigger className="min-w-0 flex-1" aria-label="Unit">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {RATE_UNITS.map((u) => (
                          <SelectItem key={u} value={u}>
                            {Number(r.quantity) === 1
                              ? RATE_UNIT_LABELS[u].one
                              : RATE_UNIT_LABELS[u].many}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="col-span-2 flex min-w-0 flex-col gap-1.5 md:col-span-1">
                  <PhoneLabel>Name</PhoneLabel>
                  <Input
                    aria-label="Name"
                    value={r.label}
                    placeholder="Half day"
                    onChange={(e) => update(r.key, { label: e.target.value })}
                  />
                </div>
                <div className="flex min-w-0 flex-col gap-1.5">
                  <PhoneLabel>Owner&apos;s net</PhoneLabel>
                  <MoneyInput
                    aria-label="Owner's net"
                    aria-invalid={invalid("net")}
                    value={r.net}
                    placeholder={editor.ownerIsHouse ? "None" : "Not set"}
                    onChange={(e) => update(r.key, { net: e.target.value })}
                  />
                </div>
                <div className="flex min-w-0 flex-col gap-1.5">
                  <PhoneLabel>Guest price</PhoneLabel>
                  <MoneyInput
                    aria-label="Guest price"
                    aria-invalid={invalid("price")}
                    value={r.price}
                    placeholder={
                      fromNetCents !== null ? centsToDollarsInput(fromNetCents) : "Price"
                    }
                    onChange={(e) => update(r.key, { price: e.target.value })}
                  />
                  {/* A fleet price with no net is just a price: no "Set by hand" under it. */}
                  {followsNet || r.net.trim() !== "" || !editor.ownerIsHouse ? (
                    <p className="px-1 text-xs text-muted-foreground">
                      {followsNet ? (
                        fromNetCents !== null ? (
                          "Follows the net"
                        ) : (
                          "Needs a price or a net"
                        )
                      ) : r.net.trim() !== "" ? (
                        <button
                          type="button"
                          className="underline-offset-2 hover:underline"
                          onClick={() => update(r.key, { price: "" })}
                        >
                          Set by hand. Follow the net
                        </button>
                      ) : (
                        "Set by hand"
                      )}
                    </p>
                  ) : null}
                </div>
                <div className="col-span-2 flex h-10 items-center justify-end gap-1 md:col-span-1 md:w-[84px]">
                  <span
                    aria-hidden
                    className="mr-auto text-[13px] font-medium text-foreground/85 md:hidden"
                  >
                    Guests can book it
                  </span>
                  <Switch
                    checked={r.isActive}
                    onCheckedChange={(v) => update(r.key, { isActive: v })}
                    aria-label="Guests can book this rate"
                  />
                  <button
                    type="button"
                    aria-label="Remove this rate"
                    onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                    className="grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-glass-strong hover:text-foreground"
                  >
                    <X className="size-4" />
                  </button>
                </div>
                {rowError ? (
                  <p className="col-span-full text-xs text-destructive">{rowError.message}</p>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          type="button"
          variant="glass"
          size="pill-sm"
          onClick={() =>
            setRows((rs) => [
              ...rs,
              {
                key: newKey(),
                unit: "HOUR",
                quantity: freeHourLength(rs),
                label: "",
                net: "",
                price: "",
                isActive: true,
              },
            ])
          }
        >
          <Plus />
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
        <Button type="button" variant="glass" size="pill-sm" onClick={onDone} disabled={pending}>
          Cancel
        </Button>
        <Button type="button" size="pill-sm" onClick={save} disabled={!dirty || pending}>
          {pending ? <Loader2 className="animate-spin" /> : "Save rates"}
        </Button>
      </div>
    </div>
  );
}
