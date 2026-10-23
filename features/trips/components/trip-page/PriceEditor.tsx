"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { Checkbox } from "@/shared/components/ui/checkbox";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { formatCents, sumCents } from "@/shared/money/cents";
import { tripTotalCents } from "@/shared/money/lines";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";
import { draftLines, type PriceInput } from "../../domain/pricing";
import { priceTripAction } from "../../trip.actions";
import type { TripPageVM } from "../../trip-page.types";
import type { PriceTripInput } from "../../trip.types";
import { centsToInput, DollarField, FormSection, inputToCents, MoneyRow } from "./fields";
import { activeBoats, pageRights } from "./trip-page-rules";
import { useTripEditMode } from "./TripEditMode";
import { useTripRunner } from "./TripRunner";

type BoatPrice = { mode: "rate" | "hand"; charter: string; quantity: number; cleaning: string };
type AddOnRow = {
  key: string;
  tripBoatId: string | null;
  addOnId: string | null;
  label: string;
  quantity: string;
  unit: string;
  /** A catalog add-on's price typed by staff; untouched, the boat's own price is used on save. */
  priced: boolean;
};
type OtherRow = { key: string; tripBoatId: string | null; label: string; amount: string };

let seq = 0;
const nextKey = () => `row-${seq++}`;
const TRIP_LEVEL = "trip";

function initialBoats(trip: TripPageVM): Record<string, BoatPrice> {
  return Object.fromEntries(
    activeBoats(trip).map((b) => {
      const charters = trip.lines.filter((l) => l.kind === "CHARTER" && l.tripBoatId === b.tripBoatId);
      const cleaning = trip.lines
        .filter((l) => l.kind === "CLEANING" && l.tripBoatId === b.tripBoatId)
        .reduce((s, l) => s + l.amountCents, 0);
      const rate = b.rateCharter;
      const single = charters.length === 1 ? charters[0] : null;
      const charterCents = charters.reduce((s, l) => s + l.amountCents, 0);
      const fromRate =
        rate !== null &&
        (charters.length === 0 ||
          (single !== null && single.unitCents === rate.unitCents && single.quantity === rate.quantity));
      const price: BoatPrice = fromRate
        ? { mode: "rate", charter: centsToInput(rate.unitCents), quantity: rate.quantity, cleaning: "" }
        : single
          ? { mode: "hand", charter: centsToInput(single.unitCents), quantity: single.quantity, cleaning: "" }
          : { mode: "hand", charter: charters.length > 0 ? centsToInput(charterCents) : "", quantity: 1, cleaning: "" };
      price.cleaning = cleaning > 0 ? centsToInput(cleaning) : "";
      return [b.tripBoatId, price];
    })
  );
}

/**
 * Edit trip's price: each boat's charter (from its rate for the length, or
 * by hand) and cleaning, the add-ons, other lines and the discount. The
 * service fee is worked out from them, never typed. The new total shows as
 * you type; Done saves it with the trip's details. A booked trip whose
 * balance goes up can tell the guest.
 */
export function PriceEditor({ trip }: { trip: TripPageVM }) {
  const { editing } = useTripEditMode();
  if (!editing || !pageRights(trip).canPrice) return null;
  return <PriceForm trip={trip} />;
}

function PriceForm({ trip }: { trip: TripPageVM }) {
  const run = useTripRunner();
  const { toast } = useToast();
  const { registerSaver, resized } = useTripEditMode();
  const boats = useMemo(() => activeBoats(trip), [trip]);

  const [prices, setPrices] = useState(() => initialBoats(trip));
  /** Boats with no charter line yet: priced for the first time on Done. */
  const unpricedIds = useMemo(
    () =>
      new Set(
        boats
          .filter((b) => !trip.lines.some((l) => l.kind === "CHARTER" && l.tripBoatId === b.tripBoatId))
          .map((b) => b.tripBoatId)
      ),
    [boats, trip.lines]
  );
  const [addOns, setAddOns] = useState<AddOnRow[]>(() =>
    trip.lines
      .filter((l) => l.kind === "ADD_ON")
      .map((l) => ({
        key: nextKey(),
        tripBoatId: l.tripBoatId,
        addOnId: l.addOnId,
        label: l.label,
        quantity: String(l.quantity),
        unit: centsToInput(l.unitCents),
        priced: true,
      }))
  );
  const [others, setOthers] = useState<OtherRow[]>(() =>
    trip.lines
      .filter((l) => l.kind === "OTHER")
      .map((l) => ({
        key: nextKey(),
        tripBoatId: l.tripBoatId,
        label: l.label,
        amount: centsToInput(l.amountCents),
      }))
  );
  const [discount, setDiscount] = useState(() =>
    centsToInput(-trip.lines.filter((l) => l.kind === "DISCOUNT").reduce((s, l) => s + l.amountCents, 0) || null)
  );
  const booked = trip.stage === "RESERVED" || trip.stage === "CONFIRMED" || trip.stage === "COMPLETED";
  const [notifyGuest, setNotifyGuest] = useState(true);
  const [initial] = useState(() => JSON.stringify({ prices, addOns, others, discount }));

  // The new lines as the save would draft them, for the running total.
  const draft = useMemo(() => {
    try {
      const input: PriceInput = {
        boats: boats.flatMap((b) => {
          const p = prices[b.tripBoatId];
          const unit = p.mode === "rate" ? (b.rateCharter?.unitCents ?? null) : inputToCents(p.charter);
          if (unit === null) return [];
          return [
            {
              tripBoatId: b.tripBoatId,
              boatName: b.boatName,
              charter: { unitCents: unit, quantity: p.mode === "rate" ? (b.rateCharter?.quantity ?? 1) : p.quantity, rateId: null },
              cleaningCents: inputToCents(p.cleaning),
            },
          ];
        }),
        addOns: addOns.flatMap((a) => {
          const unit = inputToCents(a.unit);
          const quantity = Number.parseInt(a.quantity, 10);
          if (unit === null || !(quantity >= 1)) return [];
          return [
            {
              tripBoatId: a.tripBoatId,
              addOnId: a.addOnId,
              label: a.label || "Add-on",
              quantity,
              unitCents: unit,
              kosCostCents: null,
              vendor: null,
            },
          ];
        }),
        discountCents: inputToCents(discount) ?? 0,
        other: others.flatMap((o) => {
          const cents = inputToCents(o.amount);
          return cents === null ? [] : [{ tripBoatId: o.tripBoatId, label: o.label || "Other", cents }];
        }),
        tax: trip.lines.filter((l) => l.kind === "TAX").map((l) => ({ label: l.label, cents: l.amountCents })),
        serviceFeeBps: trip.terms.serviceFeeBps,
      };
      const lines = draftLines(input);
      const amounts = lines.map((l) => ({ kind: l.kind, amountCents: l.unitCents * l.quantity }));
      const sum = (kinds: string[]) =>
        sumCents(amounts.filter((l) => kinds.includes(l.kind)).map((l) => l.amountCents));
      const credits = sumCents(trip.lines.filter((l) => l.kind === "REFUND_CREDIT").map((l) => l.amountCents));
      // The refund credits already on the trip stay: the new lines don't replace them.
      const total = tripTotalCents([...amounts, { amountCents: credits }]);
      return {
        ok: true as const,
        subtotal: sum(["CHARTER", "CLEANING", "ADD_ON", "OTHER", "DISCOUNT"]),
        fee: sum(["SERVICE_FEE"]),
        tax: sum(["TAX"]),
        credits,
        total,
      };
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : "Check the amounts." };
    }
  }, [boats, prices, addOns, others, discount, trip.lines, trip.terms.serviceFeeBps]);

  const save = useRef<() => Promise<{ ok: boolean }>>(async () => ({ ok: true }));
  async function savePrice(): Promise<{ ok: boolean }> {
    // Untouched, it saves only to price boats that have no price yet and can
    // take their rate (Done on an unpriced trip prices it), or boats on the
    // rate whose length changed (the details save ran first, so the server
    // prices the new length).
    if (JSON.stringify({ prices, addOns, others, discount }) === initial) {
      const unpriced = boats.filter((b) => unpricedIds.has(b.tripBoatId));
      const priceable = unpriced.every((b) => prices[b.tripBoatId].mode === "rate" && b.rateCharter);
      const rateResized = boats.some(
        (b) => resized.has(b.tripBoatId) && prices[b.tripBoatId].mode === "rate"
      );
      if ((unpriced.length === 0 || !priceable) && !rateResized) return { ok: true };
    }
    const bad = (description: string) => {
      toast({ title: "Check the price", description, variant: "destructive" });
      return { ok: false };
    };
    const boatSpecs: PriceTripInput["boats"] = [];
    for (const b of boats) {
      const p = prices[b.tripBoatId];
      // Blank: none on a priced boat; the boat's own fee on one not priced yet.
      const cleaningCents =
        p.cleaning.trim() === "" ? (unpricedIds.has(b.tripBoatId) ? undefined : null) : inputToCents(p.cleaning);
      if (p.cleaning.trim() !== "" && cleaningCents === null) return bad(`${b.boatName}'s cleaning isn't an amount.`);
      if (p.mode === "rate") {
        boatSpecs.push({ tripBoatId: b.tripBoatId, useRate: true, cleaningCents });
      } else {
        const unit = inputToCents(p.charter);
        if (unit === null) return bad(`Enter ${b.boatName}'s charter price.`);
        boatSpecs.push({
          tripBoatId: b.tripBoatId,
          charterUnitCents: unit,
          charterQuantity: p.quantity,
          cleaningCents,
        });
      }
    }
    const addOnSpecs: PriceTripInput["addOns"] = [];
    for (const a of addOns) {
      const quantity = Number.parseInt(a.quantity, 10);
      const unit = inputToCents(a.unit);
      if (!(quantity >= 1)) return bad(`${a.label || "An add-on"} needs a quantity.`);
      if (a.addOnId === null) {
        if (!a.label.trim() || unit === null) return bad("A one-off add-on needs a name and a price.");
        addOnSpecs.push({ tripBoatId: a.tripBoatId, addOnId: null, label: a.label, quantity, unitCents: unit });
      } else {
        addOnSpecs.push({
          tripBoatId: a.tripBoatId,
          addOnId: a.addOnId,
          label: a.label || undefined,
          quantity,
          ...(a.priced && unit !== null ? { unitCents: unit } : {}),
        });
      }
    }
    const otherSpecs: NonNullable<PriceTripInput["other"]> = [];
    for (const o of others) {
      const cents = inputToCents(o.amount);
      if (!o.label.trim() || cents === null) return bad("Another line needs a name and an amount.");
      otherSpecs.push({ tripBoatId: o.tripBoatId, label: o.label, cents });
    }
    const discountCents = discount.trim() === "" ? 0 : inputToCents(discount);
    if (discountCents === null) return bad("The discount isn't an amount.");
    const r = await run((ack) =>
      priceTripAction({
        tripId: trip.tripId,
        boats: boatSpecs,
        addOns: addOnSpecs,
        discountCents,
        other: otherSpecs,
        notifyGuest: booked && notifyGuest,
        acknowledgeWarnings: ack,
      })
    );
    return { ok: r.ok };
  }
  useEffect(() => {
    save.current = savePrice;
  });
  useEffect(() => registerSaver("price", () => save.current()), [registerSaver]);

  const setPrice = (id: string, patch: Partial<BoatPrice>) =>
    setPrices((all) => ({ ...all, [id]: { ...all[id], ...patch } }));
  const setAddOn = (key: string, patch: Partial<AddOnRow>) =>
    setAddOns((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const setOther = (key: string, patch: Partial<OtherRow>) =>
    setOthers((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const maxBps = trip.viewer.maxDiscountBps;
  const balanceAfter = draft.ok ? Math.max(0, draft.total - trip.money.paidCents) : null;

  return (
    <GlassPanel title="Price" className="gap-4">
      <div className="space-y-6">
        {boats.map((b) => {
          const p = prices[b.tripBoatId];
          return (
            <FormSection key={b.tripBoatId} title={boats.length > 1 ? b.boatName : "Charter"}>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Price from</Label>
                  <Select
                    value={p.mode}
                    onValueChange={(v) =>
                      setPrice(
                        b.tripBoatId,
                        v === "rate" && b.rateCharter
                          ? { mode: "rate", charter: centsToInput(b.rateCharter.unitCents), quantity: b.rateCharter.quantity }
                          : { mode: "hand" }
                      )
                    }
                  >
                    <SelectTrigger className="h-10">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {b.rateCharter ? (
                        <SelectItem value="rate">
                          The rate · {b.rateCharter.label} · {formatCents(b.rateCharter.unitCents * b.rateCharter.quantity)}
                        </SelectItem>
                      ) : null}
                      <SelectItem value="hand">A price I enter</SelectItem>
                    </SelectContent>
                  </Select>
                  {resized.has(b.tripBoatId) && p.mode === "rate" ? (
                    <p className="text-xs text-muted-foreground">
                      The times changed: Done prices it from the rate for the new length.
                    </p>
                  ) : !b.rateCharter ? (
                    <p className="text-xs text-muted-foreground">No rate fits a trip this long.</p>
                  ) : null}
                </div>
                {p.mode === "hand" ? (
                  <DollarField
                    label={p.quantity > 1 ? `Charter, each of ${p.quantity}` : "Charter price"}
                    value={p.charter}
                    onChange={(v) => setPrice(b.tripBoatId, { charter: v })}
                  />
                ) : (
                  <div className="space-y-1.5">
                    <Label>Charter price</Label>
                    <p className="flex h-10 items-center rounded-xl bg-glass-inset px-3 text-sm tabular-nums">
                      {b.rateCharter ? formatCents(b.rateCharter.unitCents * b.rateCharter.quantity) : "—"}
                    </p>
                  </div>
                )}
                <DollarField
                  label="Cleaning"
                  value={p.cleaning}
                  onChange={(v) => setPrice(b.tripBoatId, { cleaning: v })}
                  placeholder={unpricedIds.has(b.tripBoatId) ? "The boat's fee" : "None"}
                />
              </div>
            </FormSection>
          );
        })}

        <FormSection
          title="Add-ons"
          aside={
            <AddAddOn
              catalog={trip.pickers.addOns}
              onAdd={(row) => setAddOns((rows) => [...rows, row])}
              firstBoatId={boats.length === 1 ? boats[0].tripBoatId : null}
            />
          }
        >
          {addOns.length === 0 ? (
            <p className="text-sm text-muted-foreground">No add-ons.</p>
          ) : (
            <div className="space-y-2">
              {addOns.map((a) => (
                <div key={a.key} className="grid grid-cols-[1fr_5rem_8rem_auto] items-center gap-2">
                  <div className="min-w-0">
                    <Input
                      value={a.label}
                      onChange={(e) => setAddOn(a.key, { label: e.target.value })}
                      placeholder="Name"
                      className="h-9"
                    />
                    {boats.length > 1 ? (
                      <BoatPick
                        boats={boats}
                        value={a.tripBoatId}
                        onChange={(id) => setAddOn(a.key, { tripBoatId: id })}
                      />
                    ) : null}
                  </div>
                  <Input
                    type="number"
                    min={1}
                    value={a.quantity}
                    onChange={(e) => setAddOn(a.key, { quantity: e.target.value })}
                    className="h-9"
                    aria-label="Quantity"
                  />
                  <DollarField
                    value={a.unit}
                    onChange={(v) => setAddOn(a.key, { unit: v, priced: true })}
                    placeholder={a.addOnId ? "Boat's price" : "0.00"}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-9 text-muted-foreground hover:text-destructive"
                    aria-label={`Remove ${a.label || "add-on"}`}
                    onClick={() => setAddOns((rows) => rows.filter((r) => r.key !== a.key))}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </FormSection>

        <FormSection
          title="Other lines and discount"
          aside={
            <Button
              type="button"
              variant="glass"
              size="sm"
              className="h-8 gap-1.5 border-0 px-3 text-xs"
              onClick={() =>
                setOthers((rows) => [...rows, { key: nextKey(), tripBoatId: null, label: "", amount: "" }])
              }
            >
              <Plus className="size-3.5" />
              Line
            </Button>
          }
        >
          {others.map((o) => (
            <div key={o.key} className="grid grid-cols-[1fr_8rem_auto] items-center gap-2">
              <Input
                value={o.label}
                onChange={(e) => setOther(o.key, { label: e.target.value })}
                placeholder="What it's for"
                className="h-9"
              />
              <DollarField value={o.amount} onChange={(v) => setOther(o.key, { amount: v })} />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-9 text-muted-foreground hover:text-destructive"
                aria-label="Remove line"
                onClick={() => setOthers((rows) => rows.filter((r) => r.key !== o.key))}
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          ))}
          <DollarField
            label="Discount"
            value={discount}
            onChange={setDiscount}
            placeholder="None"
            className="max-w-[14rem]"
            hint={
              maxBps !== null
                ? `Up to ${maxBps / 100}% of the price before the fee. More needs an admin.`
                : "Taken off before the service fee."
            }
          />
        </FormSection>

        <dl className="space-y-1.5 rounded-xl bg-glass-inset p-4 text-sm">
          {draft.ok ? (
            <>
              <MoneyRow label="Subtotal" value={formatCents(draft.subtotal)} />
              <MoneyRow
                label={`Service fee (${(trip.terms.serviceFeeBps / 100).toFixed(2)}%)`}
                value={formatCents(draft.fee)}
                muted
              />
              {draft.tax !== 0 ? <MoneyRow label="Tax" value={formatCents(draft.tax)} muted /> : null}
              {draft.credits !== 0 ? (
                <MoneyRow label="Refund credits" value={formatCents(draft.credits)} muted />
              ) : null}
              <MoneyRow label="New total" value={formatCents(draft.total)} strong />
              {trip.money.paidCents > 0 && balanceAfter !== null ? (
                <MoneyRow
                  label="Left to pay after what's paid"
                  value={formatCents(balanceAfter)}
                  muted
                />
              ) : null}
            </>
          ) : (
            <p className="text-destructive">{draft.error}</p>
          )}
        </dl>
        {booked ? (
          <label className="flex items-start gap-2.5 text-sm">
            <Checkbox
              checked={notifyGuest}
              onCheckedChange={(c) => setNotifyGuest(c === true)}
              className="mt-0.5"
            />
            <span>
              Tell the guest if what they owe goes up
              <span className="block text-xs text-muted-foreground">
                They get an email with the new total and a link to pay.
              </span>
            </span>
          </label>
        ) : null}
      </div>
    </GlassPanel>
  );
}

function BoatPick({
  boats,
  value,
  onChange,
}: {
  boats: TripPageVM["boats"];
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  return (
    <Select value={value ?? TRIP_LEVEL} onValueChange={(v) => onChange(v === TRIP_LEVEL ? null : v)}>
      <SelectTrigger className="mt-1 h-7 border-0 bg-transparent px-1 text-xs text-muted-foreground">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={TRIP_LEVEL}>The whole trip</SelectItem>
        {boats.map((b) => (
          <SelectItem key={b.tripBoatId} value={b.tripBoatId}>
            {b.boatName}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Add from the catalog (priced for its boat on save) or a one-off with its own price. */
function AddAddOn({
  catalog,
  onAdd,
  firstBoatId,
}: {
  catalog: TripPageVM["pickers"]["addOns"];
  onAdd: (row: AddOnRow) => void;
  firstBoatId: string | null;
}) {
  return (
    <Select
      value=""
      onValueChange={(v) => {
        const item = catalog.find((c) => c.id === v);
        onAdd({
          key: nextKey(),
          tripBoatId: firstBoatId,
          addOnId: item ? item.id : null,
          label: item ? item.name : "",
          quantity: "1",
          unit: item ? centsToInput(item.defaultPriceCents) : "",
          priced: false,
        });
      }}
    >
      <SelectTrigger
        className={cn(
          "h-8 w-auto gap-1.5 rounded-full border-0 bg-glass-strong px-3 text-xs font-medium"
        )}
        aria-label="Add an add-on"
      >
        <Plus className="size-3.5" />
        <span>Add-on</span>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="one-off">A one-off</SelectItem>
        {catalog.map((c) => (
          <SelectItem key={c.id} value={c.id}>
            {c.name}
            {c.defaultPriceCents !== null ? ` · ${formatCents(c.defaultPriceCents)}` : ""}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
