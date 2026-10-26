"use client";

import { useState } from "react";
import Link from "next/link";
import { Loader2, Plus, Trash2 } from "lucide-react";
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
import { formatBps, formatCents } from "@/shared/money/cents";
import { useToast } from "@/shared/lib/hooks/use-toast";
import {
  setBroughtByAction,
  setOwnerPayAction,
  setPaymentScheduleAction,
  setTripCostsAction,
} from "../../trip.actions";
import { TRIP_COST_KIND_LABELS } from "../../trip-presentation";
import type { TripPageVM } from "../../trip-page.types";
import { centsToInput, DollarField, inputToCents } from "./fields";
import { useTripRunner } from "./TripRunner";

/**
 * The money card's small dialogs (PORTALS 8.3: you edit where you read):
 * what the owner gets on this trip, the trip's costs, the deposit and due
 * date, and who brought it. Each saves through the trip's own action.
 */

type Boat = TripPageVM["boats"][number];

function Footer({
  onClose,
  busy,
  disabled,
  label,
}: {
  onClose: () => void;
  busy: boolean;
  disabled?: boolean;
  label: string;
}) {
  return (
    <DialogFooter className="gap-2">
      <Button type="button" variant="glass" className="border-0" onClick={onClose} disabled={busy}>
        Go back
      </Button>
      <Button type="submit" className="rounded-full px-5 font-semibold" disabled={busy || disabled}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : label}
      </Button>
    </DialogFooter>
  );
}

/**
 * Owner gets, on this trip (the existing set-owner-pay use case). Saving is a
 * decision: money held for the owner is settled against it, and a payout
 * waiting on a cancellation goes on. It starts at the suggested share after a
 * cancellation, else what's set, else the rate's net.
 */
export function OwnerPayDialog({ trip, boat, onClose }: { trip: TripPageVM; boat: Boat; onClose: () => void }) {
  const run = useTripRunner();
  const [amount, setAmount] = useState(
    centsToInput(boat.suggestedOwnerPayCents ?? boat.ownerPayCents ?? boat.rateOwnerPayCents)
  );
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

  const hints = [
    boat.suggestedOwnerPayCents !== null
      ? { label: `Their share of what KOS kept, ${formatCents(boat.suggestedOwnerPayCents)}`, cents: boat.suggestedOwnerPayCents }
      : null,
    boat.rateOwnerPayCents !== null
      ? { label: `The rate's net, ${formatCents(boat.rateOwnerPayCents)}`, cents: boat.rateOwnerPayCents }
      : null,
  ].filter((h): h is { label: string; cents: number } => h !== null);

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>
              {boat.ownerLabel} gets on {trip.tripRef}
            </DialogTitle>
            <DialogDescription>
              What {boat.ownerName} is paid for {boat.boatName} on this trip. Saving it is the
              decision: their payout follows it.
            </DialogDescription>
          </DialogHeader>
          <DollarField label="Owner gets on this trip" value={amount} onChange={setAmount} placeholder="Leave blank to clear" />
          {hints.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {hints.map((h) => (
                <Button
                  key={h.label}
                  type="button"
                  variant="glass"
                  size="sm"
                  className="h-7 border-0 px-3 text-xs"
                  onClick={() => setAmount(centsToInput(h.cents))}
                >
                  {h.label}
                </Button>
              ))}
            </div>
          ) : null}
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            className="resize-none rounded-xl"
            placeholder="Why this amount (optional)"
          />
          <Footer onClose={onClose} busy={busy} disabled={amount.trim() !== "" && cents === null} label="Save" />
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

/** Captain and costs: each boat's captain cost and the trip's costs (fuel, dockage, crew), in one save. */
export function CostsDialog({ trip, onClose }: { trip: TripPageVM; onClose: () => void }) {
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
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="rounded-2xl sm:max-w-2xl">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>Captain and costs</DialogTitle>
            <DialogDescription>
              What KOS pays out for this trip besides the owner. They lower KOS keeps, never the
              guest&apos;s price.
            </DialogDescription>
          </DialogHeader>

          {boats.length > 0 ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {boats.map((b) => (
                <DollarField
                  key={b.tripBoatId}
                  label={b.captain ? `Captain ${b.captain.name} · ${b.boatName}` : `Captain · ${b.boatName}`}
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
                    className="size-9 rounded-full text-muted-foreground hover:text-destructive"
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

          <Footer onClose={onClose} busy={busy} label="Save" />
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The trip's deposit and due date (trip:set-schedule, admins). */
export function ScheduleDialog({ trip, onClose }: { trip: TripPageVM; onClose: () => void }) {
  const run = useTripRunner();
  const [deposit, setDeposit] = useState(String(trip.terms.depositBps / 100));
  const [dueOn, setDueOn] = useState(trip.terms.balanceDueOn ?? "");
  const [busy, setBusy] = useState(false);
  const pct = Number(deposit);
  const valid = deposit.trim() !== "" && Number.isFinite(pct) && pct >= 0 && pct <= 100;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    const r = await run(() =>
      setPaymentScheduleAction({
        tripId: trip.tripId,
        depositBps: Math.round(pct * 100),
        balanceDueOn: dueOn || null,
      })
    );
    setBusy(false);
    if (r.ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Deposit and due date</DialogTitle>
            <DialogDescription>
              The deposit reserves the trip until the due date; from then the whole balance is
              due. Left blank, it&apos;s due {trip.terms.balanceDueDays} days before the trip.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="schedule-deposit">Deposit (%)</Label>
              <Input
                id="schedule-deposit"
                inputMode="decimal"
                value={deposit}
                onChange={(e) => setDeposit(e.target.value)}
                aria-invalid={!valid}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="schedule-due">Balance due on</Label>
              <Input id="schedule-due" type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
            </div>
          </div>
          <Footer onClose={onClose} busy={busy} disabled={!valid} label="Save" />
        </form>
      </DialogContent>
    </Dialog>
  );
}

const KOS_ITSELF = "kos";

/**
 * Brought by, on the commission line (8.3): the broker who brought the guest,
 * or KOS. A trip can't carry a rate of its own yet, so the rate shown is the
 * broker's, changed on their page.
 */
export function CommissionDialog({ trip, onClose }: { trip: TripPageVM; onClose: () => void }) {
  const run = useTripRunner();
  const [brokerId, setBrokerId] = useState(trip.broughtBy?.brokerId ?? KOS_ITSELF);
  const [busy, setBusy] = useState(false);
  const isAdmin = trip.viewer.basePath === "/admin/trips";
  const listed = trip.pickers.brokers.some((b) => b.id === trip.broughtBy?.brokerId);
  const current = trip.broughtBy;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await run(() =>
      setBroughtByAction({ tripId: trip.tripId, brokerId: brokerId === KOS_ITSELF ? null : brokerId })
    );
    setBusy(false);
    if (r.ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Commission on {trip.tripRef}</DialogTitle>
            <DialogDescription>
              Only the broker who brought the guest earns it, as a share of what KOS keeps.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>Brought by</Label>
            <Select value={brokerId} onValueChange={setBrokerId}>
              <SelectTrigger className="h-10 rounded-xl">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={KOS_ITSELF}>KOS</SelectItem>
                {current && !listed ? <SelectItem value={current.brokerId}>{current.name}</SelectItem> : null}
                {trip.pickers.brokers.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {current && brokerId === current.brokerId ? (
            <p className="rounded-xl bg-glass-inset px-3 py-2.5 text-sm text-foreground">
              {current.rateBps !== null
                ? `${formatBps(current.rateBps)} of KOS keeps, ${current.name}'s rate. `
                : `${current.name} has no rate yet. `}
              A trip can&apos;t have its own rate yet: it&apos;s set on their page.{" "}
              {isAdmin ? (
                <Link href={`/admin/people/${current.brokerId}`} className="font-medium text-primary-strong hover:underline">
                  Open {current.name}
                </Link>
              ) : null}
            </p>
          ) : null}
          <Footer onClose={onClose} busy={busy} disabled={brokerId === (current?.brokerId ?? KOS_ITSELF)} label="Save" />
        </form>
      </DialogContent>
    </Dialog>
  );
}
