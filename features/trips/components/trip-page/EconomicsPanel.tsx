"use client";

import { useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { Textarea } from "@/shared/components/ui/textarea";
import { TRIP_COST_KINDS, type TripCostKind } from "@/shared/domain/values";
import { formatCents } from "@/shared/money/cents";
import type { PayoutHold } from "@/shared/money/owner";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { setOwnerPayAction, setTripCostsAction } from "../../trip.actions";
import { TRIP_COST_KIND_LABELS } from "../../trip-presentation";
import type { TripPageVM } from "../../trip-page.types";
import { centsToInput, Chip, DollarField, inputToCents, MoneyGroup, MoneyRow } from "./fields";
import { useTripRunner } from "./TripRunner";

type Boat = TripPageVM["boats"][number];

const HOLD_WORDS: Record<PayoutHold, string> = {
  DISPUTE_OPEN: "Held while the guest's dispute is open",
  CANCELLED_AWAITING_DECISION: "Waiting on your decision: the trip was cancelled",
  DROPPED_AWAITING_DECISION: "Waiting on your decision: the boat was dropped",
  REFUNDED_BEFORE_TRIP: "Waiting on your decision: the guest was refunded before the trip",
  NOT_BOOKED: "Paid out once the trip is booked",
};

/**
 * What the trip earns KOS (admins only): each boat's owner pay, with the
 * rate's net beside it and, after a cancellation, the suggested share; then
 * the costs and the bottom line (rules 15.2, 15.3).
 */
export function EconomicsPanel({ trip }: { trip: TripPageVM }) {
  const [editingCosts, setEditingCosts] = useState(false);
  const [paying, setPaying] = useState<Boat | null>(null);
  const e = trip.economics;
  const canEditCosts = trip.viewer.canSeeEconomics;

  return (
    <GlassPanel
      title="Economics"
      className="gap-4"
      aside={
        canEditCosts ? (
          <Button
            variant="glass"
            size="sm"
            className="h-8 border-0 px-3 text-xs"
            onClick={() => setEditingCosts(true)}
          >
            Edit costs
          </Button>
        ) : null
      }
    >
      <div className="space-y-5">
        <div className="space-y-3">
          {trip.boats.map((b) => (
            <OwnerPayRow key={b.tripBoatId} trip={trip} boat={b} onSet={() => setPaying(b)} />
          ))}
        </div>

        {trip.costs && trip.costs.length > 0 ? (
          <MoneyGroup label="Costs">
            {trip.costs.map((c) => (
              <MoneyRow
                key={c.id}
                label={[TRIP_COST_KIND_LABELS[c.kind], c.label, c.vendor].filter(Boolean).join(" · ")}
                value={formatCents(c.amountCents)}
                muted
              />
            ))}
          </MoneyGroup>
        ) : null}

        {e ? (
          <MoneyGroup label="For KOS">
            <MoneyRow label="Charter value" value={formatCents(e.grossCents)} />
            {e.taxCents !== 0 ? <MoneyRow label="Tax" value={`− ${formatCents(e.taxCents)}`} muted /> : null}
            <MoneyRow label="Owner pay" value={`− ${formatCents(e.ownerPayCents)}`} muted />
            {e.captainCostCents > 0 ? (
              <MoneyRow label="Captains" value={`− ${formatCents(e.captainCostCents)}`} muted />
            ) : null}
            {e.addOnCostCents > 0 ? (
              <MoneyRow label="Add-on costs" value={`− ${formatCents(e.addOnCostCents)}`} muted />
            ) : null}
            {e.tripCostCents > 0 ? (
              <MoneyRow label="Trip costs" value={`− ${formatCents(e.tripCostCents)}`} muted />
            ) : null}
            <MoneyRow label="KOS revenue" value={formatCents(e.kosRevenueCents)} strong />
            {e.commissionCents > 0 ? (
              <MoneyRow label="Commissions" value={`− ${formatCents(e.commissionCents)}`} muted />
            ) : null}
            {e.stripeFeesCents > 0 ? (
              <MoneyRow label="Stripe fees" value={`− ${formatCents(e.stripeFeesCents)}`} muted />
            ) : null}
            <MoneyRow
              label="KOS keeps"
              value={formatCents(e.kosKeepsCents)}
              strong
              tone={e.kosKeepsCents >= 0 ? "success" : "destructive"}
            />
          </MoneyGroup>
        ) : null}
      </div>

      {paying ? (
        <OwnerPayDialog trip={trip} boat={paying} onClose={() => setPaying(null)} />
      ) : null}
      {editingCosts ? <CostsDialog trip={trip} onClose={() => setEditingCosts(false)} /> : null}
    </GlassPanel>
  );
}

function OwnerPayRow({ trip, boat, onSet }: { trip: TripPageVM; boat: Boat; onSet: () => void }) {
  const run = useTripRunner();
  const dropped = boat.removedAt !== null;
  return (
    <div className="space-y-1.5 rounded-xl bg-glass-inset p-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="min-w-0 truncate font-medium">
          Owner pay · {boat.boatName}
          {dropped ? <span className="font-normal text-muted-foreground"> (dropped)</span> : null}
        </span>
        <span className="shrink-0 font-semibold tabular-nums">
          {boat.ownerIsHouse ? (
            <span className="font-normal text-muted-foreground">KOS boat, no owner pay</span>
          ) : boat.ownerPayCents === null ? (
            <span className="text-warning">Not set</span>
          ) : (
            formatCents(boat.ownerPayCents)
          )}
        </span>
      </div>
      {!boat.ownerIsHouse ? (
        <>
          <p className="text-xs text-muted-foreground">
            {boat.ownerName}
            {boat.rateOwnerPayCents !== null
              ? ` · the rate's net gives ${formatCents(boat.rateOwnerPayCents)}`
              : ""}
            {boat.captainCostCents !== null ? ` · captain ${formatCents(boat.captainCostCents)}` : ""}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            {boat.ownerPayDiffersFromRate ? <Chip tone="warning">Owner pay differs from the rate</Chip> : null}
            {boat.payoutHold ? <Chip>{HOLD_WORDS[boat.payoutHold]}</Chip> : null}
          </div>
          {boat.suggestedOwnerPayCents !== null ? (
            <p className="text-xs text-foreground">
              Suggested {formatCents(boat.suggestedOwnerPayCents)}: the owner&apos;s share of what
              KOS kept.
            </p>
          ) : null}
          {trip.viewer.canSetOwnerPay ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {boat.suggestedOwnerPayCents !== null ? (
                <Button
                  size="sm"
                  className="h-8 rounded-full px-3 text-xs"
                  onClick={() =>
                    void run(() =>
                      setOwnerPayAction(trip.tripId, {
                        tripBoatId: boat.tripBoatId,
                        ownerPayCents: boat.suggestedOwnerPayCents,
                        note: "The suggested share after the cancellation",
                      })
                    )
                  }
                >
                  Use {formatCents(boat.suggestedOwnerPayCents)}
                </Button>
              ) : null}
              <Button variant="glass" size="sm" className="h-8 border-0 px-3 text-xs" onClick={onSet}>
                {boat.ownerPayCents === null ? "Set owner pay" : "Change owner pay"}
              </Button>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/** Set a boat's owner pay by hand: a decision, so it lifts a payout hold even at the same amount. */
function OwnerPayDialog({ trip, boat, onClose }: { trip: TripPageVM; boat: Boat; onClose: () => void }) {
  const run = useTripRunner();
  const [amount, setAmount] = useState(centsToInput(boat.ownerPayCents ?? boat.rateOwnerPayCents));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const cents = inputToCents(amount);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await run(() =>
      setOwnerPayAction(trip.tripId, {
        tripBoatId: boat.tripBoatId,
        ownerPayCents: amount.trim() === "" ? null : cents,
        note,
      })
    );
    setBusy(false);
    if (r.ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Owner pay for {boat.boatName}</DialogTitle>
            <DialogDescription>
              What {boat.ownerName} is paid for this trip. Saving it is a decision: money held for
              the owner is settled against it.
            </DialogDescription>
          </DialogHeader>
          <DollarField
            label="Owner pay"
            value={amount}
            onChange={setAmount}
            placeholder="Leave blank to clear"
            hint={
              boat.rateOwnerPayCents !== null ? (
                <button
                  type="button"
                  className="text-primary-strong hover:underline"
                  onClick={() => setAmount(centsToInput(boat.rateOwnerPayCents))}
                >
                  Use the rate&apos;s net, {formatCents(boat.rateOwnerPayCents)}
                </button>
              ) : null
            }
          />
          <div className="space-y-1.5">
            <Label>Note</Label>
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              className="resize-none rounded-xl"
              placeholder="Why this amount (optional)"
            />
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="glass" className="border-0" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button
              type="submit"
              className="rounded-full px-5"
              disabled={busy || (amount.trim() !== "" && cents === null)}
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : "Save owner pay"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type CostRow = {
  key: string;
  kind: TripCostKind;
  tripBoatId: string | null;
  label: string;
  vendor: string;
  amount: string;
};
let seq = 0;
const nextKey = () => `cost-${seq++}`;
const WHOLE_TRIP = "trip";

/** The trip's costs (fuel, dockage, crew, other) and each boat's captain cost, in one save. */
function CostsDialog({ trip, onClose }: { trip: TripPageVM; onClose: () => void }) {
  const run = useTripRunner();
  const { toast } = useToast();
  const boats = trip.boats.filter((b) => b.removedAt === null);
  const [rows, setRows] = useState<CostRow[]>(() =>
    (trip.costs ?? []).map((c) => ({
      key: nextKey(),
      kind: c.kind,
      tripBoatId: c.tripBoatId,
      label: c.label ?? "",
      vendor: c.vendor ?? "",
      amount: centsToInput(c.amountCents),
    }))
  );
  const [captains, setCaptains] = useState<Record<string, string>>(() =>
    Object.fromEntries(boats.map((b) => [b.tripBoatId, centsToInput(b.captainCostCents)]))
  );
  const [busy, setBusy] = useState(false);
  const setRow = (key: string, patch: Partial<CostRow>) =>
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const costs: {
      kind: TripCostKind;
      tripBoatId: string | null;
      label: string;
      vendor: string;
      amountCents: number;
    }[] = [];
    for (const r of rows) {
      const cents = inputToCents(r.amount);
      if (cents === null) {
        toast({ title: "Check the costs", description: "Every cost needs an amount.", variant: "destructive" });
        return;
      }
      costs.push({ kind: r.kind, tripBoatId: r.tripBoatId, label: r.label, vendor: r.vendor, amountCents: cents });
    }
    const captainCosts: { tripBoatId: string; cents: number | null }[] = [];
    for (const b of boats) {
      const text = captains[b.tripBoatId] ?? "";
      const cents = text.trim() === "" ? null : inputToCents(text);
      if (text.trim() !== "" && cents === null) {
        toast({ title: "Check the captain cost", description: `${b.boatName}'s isn't an amount.`, variant: "destructive" });
        return;
      }
      if (cents !== b.captainCostCents) captainCosts.push({ tripBoatId: b.tripBoatId, cents });
    }
    setBusy(true);
    const r = await run(() => setTripCostsAction({ tripId: trip.tripId, costs, captainCosts }));
    setBusy(false);
    if (r.ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="rounded-2xl sm:max-w-2xl">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>Trip costs</DialogTitle>
            <DialogDescription>
              What KOS pays out for this trip besides the owner. They come off KOS revenue, never the
              guest&apos;s price.
            </DialogDescription>
          </DialogHeader>

          {boats.some((b) => b.captain) ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {boats
                .filter((b) => b.captain)
                .map((b) => (
                  <DollarField
                    key={b.tripBoatId}
                    label={`Captain · ${b.captain?.name} on ${b.boatName}`}
                    value={captains[b.tripBoatId] ?? ""}
                    onChange={(v) => setCaptains((all) => ({ ...all, [b.tripBoatId]: v }))}
                    placeholder="None"
                  />
                ))}
            </div>
          ) : null}

          <div className="space-y-2">
            {rows.map((r) => (
              <div key={r.key} className="grid grid-cols-2 items-center gap-2 sm:grid-cols-[8rem_1fr_1fr_8rem_auto]">
                <Select value={r.kind} onValueChange={(v) => setRow(r.key, { kind: v as TripCostKind })}>
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TRIP_COST_KINDS.map((k) => (
                      <SelectItem key={k} value={k}>
                        {TRIP_COST_KIND_LABELS[k]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  value={r.label}
                  onChange={(e) => setRow(r.key, { label: e.target.value })}
                  placeholder="What for"
                  className="h-9"
                />
                <Input
                  value={r.vendor}
                  onChange={(e) => setRow(r.key, { vendor: e.target.value })}
                  placeholder="Paid to"
                  className="h-9"
                />
                <DollarField value={r.amount} onChange={(v) => setRow(r.key, { amount: v })} />
                <div className="flex items-center gap-1">
                  {boats.length > 1 ? (
                    <Select
                      value={r.tripBoatId ?? WHOLE_TRIP}
                      onValueChange={(v) => setRow(r.key, { tripBoatId: v === WHOLE_TRIP ? null : v })}
                    >
                      <SelectTrigger className="h-9 w-28 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={WHOLE_TRIP}>Whole trip</SelectItem>
                        {boats.map((b) => (
                          <SelectItem key={b.tripBoatId} value={b.tripBoatId}>
                            {b.boatName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : null}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-9 text-muted-foreground hover:text-destructive"
                    aria-label="Remove cost"
                    onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </div>
            ))}
            <Button
              type="button"
              variant="glass"
              size="sm"
              className="h-8 gap-1.5 border-0 px-3 text-xs"
              onClick={() =>
                setRows((all) => [
                  ...all,
                  { key: nextKey(), kind: "FUEL", tripBoatId: null, label: "", vendor: "", amount: "" },
                ])
              }
            >
              <Plus className="size-3.5" />
              Add a cost
            </Button>
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="glass" className="border-0" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" className="rounded-full px-5" disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : "Save costs"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
