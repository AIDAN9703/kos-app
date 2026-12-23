"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { dealWords, offerCents } from "@/features/offers/domain/offer-rules";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters/SegmentedPills";
import { Button } from "@/shared/components/ui/button";
import { Checkbox } from "@/shared/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { Input } from "@/shared/components/ui/input";
import { Field, FieldGroup } from "@/shared/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { formatBps, formatCents, sumCents } from "@/shared/money/cents";
import { feeBaseCents, serviceFeeCents, tripTotalCents } from "@/shared/money/lines";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn, nextKey } from "@/shared/lib/utils/general-utils";
import { draftLines, isHandDiscount, type PriceInput } from "../../domain/pricing";
import { changeTripCodeAction, priceTripAction } from "../../trip.actions";
import type { TripPageVM } from "../../trip-page.types";
import type { PriceTripInput } from "../../trip.types";
import { codeWorksWords } from "../shared/code-words";
import { CodeField } from "../shared/CodeField";
import { centsToInput, DollarField, inputToCents, MoneyRow } from "./fields";
import { activeBoats, pageRights } from "./trip-page-rules";
import { useTripEditing } from "./TripEditing";
import { useTripRunner } from "./TripRunner";
import { useTripCode } from "./use-trip-code";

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

const TRIP_LEVEL = "trip";

/** The composer's words for where a charter's price comes from. */
const PRICE_MODES: { value: BoatPrice["mode"]; label: string }[] = [
  { value: "rate", label: "The boat's rate" },
  { value: "hand", label: "A price I enter" },
];

/** A small round button that takes a line off the price, centred on its row's inputs (not their error lines). */
function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <span className="flex h-10 items-center">
      <Button
        type="button"
        variant="glass"
        size="icon-round"
        className="shrink-0"
        aria-label={label}
        onClick={onClick}
      >
        <Trash2 />
      </Button>
    </span>
  );
}

/**
 * The saved service fee against the trip's own rate on its saved lines, in
 * words; null when they match. A trip priced by the old system can differ
 * (its flat $0.99 on top of the rate), and any saved change works it out again.
 */
function savedFeeNote(trip: TripPageVM): string | null {
  const bps = trip.terms.serviceFeeBps;
  const gap = trip.money.feeCents - serviceFeeCents(feeBaseCents(trip.lines), bps);
  if (gap === 0) return null;
  const rate = formatBps(bps);
  const now =
    gap > 0
      ? `This trip's service fee still has the old ${formatCents(gap)} on top of ${rate}.`
      : `This trip's service fee is ${formatCents(-gap)} under ${rate} of its lines.`;
  return `${now} Saving a change works it out at ${rate}.`;
}

function initialBoats(trip: TripPageVM): Record<string, BoatPrice> {
  return Object.fromEntries(
    activeBoats(trip).map((b) => {
      const charters = trip.lines.filter(
        (l) => l.kind === "CHARTER" && l.tripBoatId === b.tripBoatId
      );
      const cleaning = trip.lines
        .filter((l) => l.kind === "CLEANING" && l.tripBoatId === b.tripBoatId)
        .reduce((s, l) => s + l.amountCents, 0);
      const rate = b.rateCharter;
      const single = charters.length === 1 ? charters[0] : null;
      const charterCents = charters.reduce((s, l) => s + l.amountCents, 0);
      const fromRate =
        rate !== null &&
        (charters.length === 0 ||
          (single !== null &&
            single.unitCents === rate.unitCents &&
            single.quantity === rate.quantity));
      const price: BoatPrice = fromRate
        ? {
            mode: "rate",
            charter: centsToInput(rate.unitCents),
            quantity: rate.quantity,
            cleaning: "",
          }
        : single
          ? {
              mode: "hand",
              charter: centsToInput(single.unitCents),
              quantity: single.quantity,
              cleaning: "",
            }
          : {
              mode: "hand",
              charter: charters.length > 0 ? centsToInput(charterCents) : "",
              quantity: 1,
              cleaning: "",
            };
      price.cleaning = cleaning > 0 ? centsToInput(cleaning) : "";
      return [b.tripBoatId, price];
    })
  );
}

/**
 * Edit trip's price: each boat's charter (from its rate for the length, or
 * by hand) and cleaning, the add-ons, other lines, the guest's code and the
 * discount given by hand (the team's). The service fee is worked out from
 * them, never typed. The new total shows as you type; Save prices the trip and
 * closes the editor. A booked trip whose balance goes up can tell the guest.
 */
export function PriceEditor({ trip }: { trip: TripPageVM }) {
  const { priceOpen } = useTripEditing();
  if (!priceOpen || !pageRights(trip).canPrice) return null;
  return <PriceForm trip={trip} />;
}

function PriceForm({ trip }: { trip: TripPageVM }) {
  const run = useTripRunner();
  const { toast } = useToast();
  const { resized, closePrice } = useTripEditing();
  const panel = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);
  // Opened from the money card (or a new length): bring it into view.
  useEffect(() => {
    panel.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);
  const boats = useMemo(() => activeBoats(trip), [trip]);

  const [start] = useState(() => initialBoats(trip));
  const [prices, setPrices] = useState(start);
  /** Boats with no charter line yet: priced for the first time on Save. */
  const unpricedIds = useMemo(
    () =>
      new Set(
        boats
          .filter(
            (b) => !trip.lines.some((l) => l.kind === "CHARTER" && l.tripBoatId === b.tripBoatId)
          )
          .map((b) => b.tripBoatId)
      ),
    [boats, trip.lines]
  );
  const [addOns, setAddOns] = useState<AddOnRow[]>(() =>
    trip.lines
      .filter((l) => l.kind === "ADD_ON")
      .map((l) => ({
        key: nextKey("row"),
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
        key: nextKey("row"),
        tripBoatId: l.tripBoatId,
        label: l.label,
        amount: centsToInput(l.amountCents),
      }))
  );
  // Given by hand only: the code's line is the code's (useTripCode).
  const [discount, setDiscount] = useState(() =>
    centsToInput(-sumCents(trip.lines.filter(isHandDiscount).map((l) => l.amountCents)) || null)
  );
  const booked =
    trip.stage === "RESERVED" || trip.stage === "CONFIRMED" || trip.stage === "COMPLETED";
  const [notifyGuest, setNotifyGuest] = useState(true);
  const [initial] = useState(() => JSON.stringify({ prices, addOns, others, discount }));

  /** The boats that have a price in the form. */
  const pricedBoats = useMemo<PriceInput["boats"]>(
    () =>
      boats.flatMap((b) => {
        const p = prices[b.tripBoatId];
        const unit =
          p.mode === "rate" ? (b.rateCharter?.unitCents ?? null) : inputToCents(p.charter);
        if (unit === null) return [];
        return [
          {
            tripBoatId: b.tripBoatId,
            boatName: b.boatName,
            charter: {
              unitCents: unit,
              quantity: p.mode === "rate" ? (b.rateCharter?.quantity ?? 1) : p.quantity,
              rateId: null,
            },
            cleaningCents: inputToCents(p.cleaning),
          },
        ];
      }),
    [boats, prices]
  );
  const charterCents =
    pricedBoats.length > 0
      ? sumCents(pricedBoats.map((b) => (b.charter?.unitCents ?? 0) * (b.charter?.quantity ?? 0)))
      : null;
  const code = useTripCode(trip, charterCents);
  const offer = code.terms;

  // The new lines as the save would draft them, for the running total.
  const draft = useMemo(() => {
    try {
      const input: PriceInput = {
        boats: pricedBoats,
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
        offer,
        discountCents: inputToCents(discount) ?? 0,
        other: others.flatMap((o) => {
          const cents = inputToCents(o.amount);
          return cents === null
            ? []
            : [{ tripBoatId: o.tripBoatId, label: o.label || "Other", cents }];
        }),
        tax: trip.lines
          .filter((l) => l.kind === "TAX")
          .map((l) => ({ label: l.label, cents: l.amountCents })),
        serviceFeeBps: trip.terms.serviceFeeBps,
      };
      const lines = draftLines(input);
      const amounts = lines.map((l) => ({ kind: l.kind, amountCents: l.unitCents * l.quantity }));
      const sum = (kinds: string[]) =>
        sumCents(amounts.filter((l) => kinds.includes(l.kind)).map((l) => l.amountCents));
      const credits = sumCents(
        trip.lines.filter((l) => l.kind === "REFUND_CREDIT").map((l) => l.amountCents)
      );
      // The refund credits already on the trip stay: the new lines don't replace them.
      const total = tripTotalCents([...amounts, { amountCents: credits }]);
      return {
        ok: true as const,
        /** The code's own line, in the words the guest reads. */
        code: lines.find((l) => l.offerId !== null) ?? null,
        subtotal: sum(["CHARTER", "CLEANING", "ADD_ON", "OTHER", "DISCOUNT"]),
        fee: sum(["SERVICE_FEE"]),
        tax: sum(["TAX"]),
        credits,
        total,
      };
    } catch (error) {
      return {
        ok: false as const,
        error: error instanceof Error ? error.message : "Check the amounts.",
      };
    }
  }, [pricedBoats, addOns, offer, others, discount, trip.lines, trip.terms.serviceFeeBps]);

  async function savePrice(): Promise<{ ok: boolean }> {
    const bad = (description: string) => {
      toast({ title: "Check the price", description, variant: "destructive" });
      return { ok: false };
    };
    if (code.problem) return bad(code.problem);
    const codeChanged = code.change.kind !== "KEPT";
    // Untouched, it prices only boats that have no price yet and can take
    // their rate (Save on an unpriced trip prices it), or boats on the rate
    // whose length changed (the When row saved the new times, so the server
    // prices the new length). With neither, a new code is saved by itself: a
    // request with no rate for its length can change one before it has a price.
    if (JSON.stringify({ prices, addOns, others, discount }) === initial) {
      const unpriced = boats.filter((b) => unpricedIds.has(b.tripBoatId));
      const priceable = unpriced.every(
        (b) => prices[b.tripBoatId].mode === "rate" && b.rateCharter
      );
      const rateResized = boats.some(
        (b) => resized.has(b.tripBoatId) && prices[b.tripBoatId].mode === "rate"
      );
      if ((unpriced.length === 0 || !priceable) && !rateResized) {
        if (!codeChanged) return { ok: true };
        const r = await run(() =>
          changeTripCodeAction({ tripId: trip.tripId, offerCode: code.offerCode })
        );
        return { ok: r.ok };
      }
    }
    const boatSpecs: PriceTripInput["boats"] = [];
    for (const b of boats) {
      const p = prices[b.tripBoatId];
      const was = start[b.tripBoatId];
      const unpriced = unpricedIds.has(b.tripBoatId);
      // An amount left as it was isn't sent, so the trip keeps it: only a changed one is
      // checked against the rate card (a broker can keep what the team set, rule 13).
      const keepCleaning = !unpriced && p.cleaning === was.cleaning;
      const keepCharter =
        !unpriced &&
        was.mode === "hand" &&
        p.charter === was.charter &&
        p.quantity === was.quantity;
      // Blank: none on a priced boat; the boat's own fee on one not priced yet (not sent).
      const blank = p.cleaning.trim() === "";
      const cleaningCents =
        keepCleaning || (blank && unpriced) ? undefined : blank ? null : inputToCents(p.cleaning);
      if (!blank && cleaningCents === null) return bad(`${b.boatName}'s cleaning isn't an amount.`);
      if (p.mode === "rate") {
        boatSpecs.push({ tripBoatId: b.tripBoatId, useRate: true, cleaningCents });
      } else {
        const unit = inputToCents(p.charter);
        if (unit === null) return bad(`Enter ${b.boatName}'s charter price.`);
        boatSpecs.push({
          tripBoatId: b.tripBoatId,
          ...(keepCharter ? {} : { charterUnitCents: unit, charterQuantity: p.quantity }),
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
        if (!a.label.trim() || unit === null)
          return bad("A one-off add-on needs a name and a price.");
        addOnSpecs.push({
          tripBoatId: a.tripBoatId,
          addOnId: null,
          label: a.label,
          quantity,
          unitCents: unit,
        });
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
        offerCode: codeChanged ? code.offerCode : undefined,
        discountCents,
        other: otherSpecs,
        notifyGuest: booked && notifyGuest,
        acknowledgeWarnings: ack,
      })
    );
    return { ok: r.ok };
  }
  async function saveAndClose() {
    setSaving(true);
    const r = await savePrice();
    setSaving(false);
    if (r.ok) closePrice();
  }

  const setPrice = (id: string, patch: Partial<BoatPrice>) =>
    setPrices((all) => ({ ...all, [id]: { ...all[id], ...patch } }));
  const setAddOn = (key: string, patch: Partial<AddOnRow>) =>
    setAddOns((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const setOther = (key: string, patch: Partial<OtherRow>) =>
    setOthers((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const paid = trip.money.paidCents;
  const feeNote = savedFeeNote(trip);
  // A discount is the team's (rule 13); one they gave stays while a broker reprices the rest.
  const canDiscount = trip.viewer.canDiscount;
  const teamDiscount = canDiscount ? null : inputToCents(discount);

  // Codes are for KOS's own guests, so the broker portal only hears about one that's on already.
  const team = trip.viewer.basePath === "/admin/trips";
  const own = trip.offer?.terms ?? null;
  const canCode = team && trip.offerLocked === null;
  const codeHint = () => {
    if (code.minimum) return <span className="text-warning">{code.minimum}</span>;
    if (code.checking) return "Checking…";
    if (offer) return codeWorksWords(code.guest, offerCents(offer, charterCents ?? 0), code.openTo);
    return code.change.kind === "TAKEN_OFF" && own
      ? `Saving takes ${own.code} off this trip.`
      : "One the guest has. It comes off the charter only.";
  };

  const many = boats.length > 1;

  return (
    <div ref={panel} className="scroll-mt-6">
      <GlassPanel title="Edit the price">
        <div className="space-y-6">
          {boats.map((b) => {
            const p = prices[b.tripBoatId];
            const rate = b.rateCharter;
            return (
              <FieldGroup key={b.tripBoatId} title={many ? b.boatName : "Charter"}>
                <div className="grid gap-4 sm:grid-cols-2">
                  {/* No rate fits this length: the price is entered by hand (the pills
                      stay only to move a boat still on the rate to a price by hand). */}
                  {rate || p.mode === "rate" ? (
                    <Field
                      label="Price from"
                      className="sm:col-span-2"
                      hint={
                        !rate ? (
                          <span className="text-warning">
                            No rate fits a trip this long: enter a price.
                          </span>
                        ) : resized.has(b.tripBoatId) && p.mode === "rate" ? (
                          "The times changed: Save prices it from the rate for the new length."
                        ) : (
                          `The rate: ${rate.label} · ${formatCents(rate.unitCents * rate.quantity)}`
                        )
                      }
                    >
                      <SegmentedPills
                        label="Price from"
                        options={PRICE_MODES}
                        value={p.mode}
                        onChange={(mode) =>
                          setPrice(
                            b.tripBoatId,
                            mode === "rate" && rate
                              ? {
                                  mode: "rate",
                                  charter: centsToInput(rate.unitCents),
                                  quantity: rate.quantity,
                                }
                              : { mode: "hand" }
                          )
                        }
                        className="self-start"
                      />
                    </Field>
                  ) : null}
                  {p.mode === "hand" ? (
                    <DollarField
                      id={`price-${b.tripBoatId}-charter`}
                      label={p.quantity > 1 ? `Charter, each of ${p.quantity}` : "Charter price"}
                      value={p.charter}
                      onChange={(v) => setPrice(b.tripBoatId, { charter: v })}
                      hint={rate ? undefined : "No rate fits a trip this long."}
                    />
                  ) : null}
                  <DollarField
                    id={`price-${b.tripBoatId}-cleaning`}
                    label="Cleaning"
                    value={p.cleaning}
                    onChange={(v) => setPrice(b.tripBoatId, { cleaning: v })}
                    placeholder={unpricedIds.has(b.tripBoatId) ? "The boat's fee" : "None"}
                  />
                </div>
              </FieldGroup>
            );
          })}

          <FieldGroup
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
              <EmptyLine>No add-ons.</EmptyLine>
            ) : (
              <div className="space-y-3">
                {/* Column names from sm; a phone stacks each row (name, then quantity and price). */}
                <div
                  aria-hidden
                  className={cn(
                    "hidden gap-2 text-[13px] font-medium text-foreground/85 sm:grid",
                    many
                      ? "sm:grid-cols-[minmax(0,1fr)_5rem_8rem_9rem_2.25rem]"
                      : "sm:grid-cols-[minmax(0,1fr)_5rem_8rem_2.25rem]"
                  )}
                >
                  <span>Add-on</span>
                  <span>Quantity</span>
                  <span>Each</span>
                  {many ? <span>For</span> : null}
                </div>
                {addOns.map((a) => (
                  <div
                    key={a.key}
                    className={cn(
                      "grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2",
                      many
                        ? "sm:grid-cols-[minmax(0,1fr)_5rem_8rem_9rem_auto]"
                        : "sm:grid-cols-[minmax(0,1fr)_5rem_8rem_auto]"
                    )}
                  >
                    <Input
                      value={a.label}
                      onChange={(e) => setAddOn(a.key, { label: e.target.value })}
                      placeholder="Paddleboard"
                      aria-label="Add-on"
                    />
                    {/* The phone's second line; from sm the two cells join the row. */}
                    <div className="order-last col-span-2 grid grid-cols-[5rem_minmax(0,1fr)] gap-2 sm:order-none sm:col-span-1 sm:contents">
                      <Input
                        type="number"
                        min={1}
                        inputMode="numeric"
                        value={a.quantity}
                        onChange={(e) => setAddOn(a.key, { quantity: e.target.value })}
                        aria-label="Quantity"
                      />
                      <DollarField
                        value={a.unit}
                        onChange={(v) => setAddOn(a.key, { unit: v, priced: true })}
                        placeholder={a.addOnId ? "Boat's price" : "0.00"}
                        ariaLabel="Price each"
                      />
                    </div>
                    {many ? (
                      <div className="order-last col-span-2 sm:order-none sm:col-span-1">
                        <BoatPick
                          boats={boats}
                          value={a.tripBoatId}
                          onChange={(id) => setAddOn(a.key, { tripBoatId: id })}
                        />
                      </div>
                    ) : null}
                    <RemoveButton
                      label={`Remove ${a.label || "add-on"}`}
                      onClick={() => setAddOns((rows) => rows.filter((r) => r.key !== a.key))}
                    />
                  </div>
                ))}
              </div>
            )}
          </FieldGroup>

          <FieldGroup
            title={
              canDiscount
                ? "Other lines and discount"
                : canCode
                  ? "Other lines and code"
                  : "Other lines"
            }
            aside={
              <Button
                type="button"
                variant="glass"
                size="pill-sm"
                onClick={() =>
                  setOthers((rows) => [
                    ...rows,
                    { key: nextKey("row"), tripBoatId: null, label: "", amount: "" },
                  ])
                }
              >
                <Plus />
                Add a line
              </Button>
            }
          >
            {others.length === 0 && !canDiscount && !canCode ? (
              <EmptyLine>No other lines.</EmptyLine>
            ) : null}
            {others.map((o) => (
              <div
                key={o.key}
                className="grid grid-cols-[minmax(0,1fr)_8rem_auto] items-start gap-2"
              >
                <Input
                  value={o.label}
                  onChange={(e) => setOther(o.key, { label: e.target.value })}
                  placeholder="Champagne, a DJ"
                  aria-label="What it's for"
                />
                <DollarField value={o.amount} onChange={(v) => setOther(o.key, { amount: v })} />
                <RemoveButton
                  label="Remove line"
                  onClick={() => setOthers((rows) => rows.filter((r) => r.key !== o.key))}
                />
              </div>
            ))}
            {canCode || canDiscount ? (
              // Half the width each, as Cleaning above them.
              <div className="grid gap-4 sm:grid-cols-2">
                {canCode ? (
                  <CodeField
                    id="price-code"
                    value={code.typed}
                    onChange={code.setTyped}
                    problem={code.problem}
                    hint={codeHint()}
                  />
                ) : null}
                {canDiscount ? (
                  <DollarField
                    id="price-discount"
                    label="Discount"
                    value={discount}
                    onChange={setDiscount}
                    placeholder="None"
                    hint="Taken off by hand, before the service fee."
                  />
                ) : null}
              </div>
            ) : null}
            {!canCode && (own || team) ? (
              <p className="text-[13px] text-muted-foreground">
                {own ? `${own.code} stays: ${dealWords(own)} the charter. ` : ""}
                {trip.offerLocked}
              </p>
            ) : null}
            {!canDiscount && teamDiscount ? (
              <p className="text-[13px] text-muted-foreground">
                The KOS team&apos;s discount of {formatCents(teamDiscount)} stays.
              </p>
            ) : null}
          </FieldGroup>

          <div className="space-y-2 border-t border-glass-border pt-4">
            {draft.ok ? (
              <dl className="space-y-1.5 text-sm">
                {draft.code ? (
                  <MoneyRow
                    label={draft.code.label}
                    value={formatCents(draft.code.unitCents)}
                    muted
                  />
                ) : null}
                <MoneyRow label="Subtotal" value={formatCents(draft.subtotal)} />
                <MoneyRow
                  label={`Service fee (${formatBps(trip.terms.serviceFeeBps)})`}
                  value={formatCents(draft.fee)}
                  muted
                />
                {draft.tax !== 0 ? (
                  <MoneyRow label="Tax" value={formatCents(draft.tax)} muted />
                ) : null}
                {draft.credits !== 0 ? (
                  <MoneyRow label="Refund credits" value={formatCents(draft.credits)} muted />
                ) : null}
                {/* The trip's saved total, so a change shows before Save. */}
                {draft.total !== trip.money.totalCents ? (
                  <MoneyRow label="Total now" value={formatCents(trip.money.totalCents)} muted />
                ) : null}
                <MoneyRow label="New total" value={formatCents(draft.total)} strong />
                {paid > draft.total ? (
                  <MoneyRow
                    label="Refund due"
                    hint="Paid more than the new total"
                    value={formatCents(paid - draft.total)}
                    tone="warning"
                  />
                ) : paid > 0 ? (
                  <MoneyRow
                    label="Left to pay after what's paid"
                    value={formatCents(draft.total - paid)}
                    muted
                  />
                ) : null}
              </dl>
            ) : (
              <p className="text-sm text-destructive">{draft.error}</p>
            )}
            {feeNote ? (
              <p className="text-xs leading-relaxed text-muted-foreground">{feeNote}</p>
            ) : null}
          </div>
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
        <div className="flex items-center justify-end gap-2 border-t border-glass-border pt-4">
          <Button type="button" variant="glass" size="pill" onClick={closePrice} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="button"
            size="pill"
            onClick={() => void saveAndClose()}
            disabled={saving || code.checking}
          >
            {saving ? <Loader2 className="animate-spin" /> : null}
            {saving ? "Saving…" : "Save price"}
          </Button>
        </div>
      </GlassPanel>
    </div>
  );
}

/** Which boat an add-on is for, or the whole trip (a trip with several boats). */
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
    <Select
      value={value ?? TRIP_LEVEL}
      onValueChange={(v) => onChange(v === TRIP_LEVEL ? null : v)}
    >
      <SelectTrigger aria-label="For">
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
  const add = (item: TripPageVM["pickers"]["addOns"][number] | null) =>
    onAdd({
      key: nextKey("row"),
      tripBoatId: firstBoatId,
      addOnId: item ? item.id : null,
      label: item ? item.name : "",
      quantity: "1",
      unit: item ? centsToInput(item.defaultPriceCents) : "",
      priced: false,
    });
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="glass" size="pill-sm">
          <Plus />
          Add an add-on
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-72 w-64 overflow-y-auto">
        {catalog.map((c) => (
          <DropdownMenuItem key={c.id} onSelect={() => add(c)}>
            <span className="min-w-0 flex-1 truncate">{c.name}</span>
            {c.defaultPriceCents !== null ? (
              <span className="shrink-0 tabular-nums text-muted-foreground">
                {formatCents(c.defaultPriceCents)}
              </span>
            ) : null}
          </DropdownMenuItem>
        ))}
        {catalog.length > 0 ? <DropdownMenuSeparator /> : null}
        <DropdownMenuItem onSelect={() => add(null)}>A one-off</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
