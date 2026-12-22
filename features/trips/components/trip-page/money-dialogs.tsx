"use client";

import { useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { Button } from "@/shared/components/ui/button";
import { DatePicker } from "@/shared/components/ui/date-picker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { Field, FieldGroup } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { Textarea } from "@/shared/components/ui/textarea";
import { TRIP_COST_KINDS, type TripCostKind } from "@/shared/domain/values";
import { localDayWords } from "@/shared/domain/when-words";
import { formatBps, formatCents } from "@/shared/money/cents";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { nextKey } from "@/shared/lib/utils/general-utils";
import {
  setOwnerPayAction,
  setPaymentScheduleAction,
  setTripCostsAction,
} from "../../trip.actions";
import {
  DEPOSIT_LOWER_REFUSED,
  DUE_AFTER_TRIP_REFUSED,
  scheduleLimits,
} from "../../domain/schedule-limits";
import { TRIP_COST_KIND_LABELS } from "../../trip-presentation";
import type { TripPageVM } from "../../trip-page.types";
import { centsToInput, DollarField, inputToCents } from "./fields";
import { useTripRunner } from "./TripRunner";

/**
 * The money card's small dialogs (PORTALS 8.3: you edit where you read):
 * what the owner gets on this trip, the trip's costs, and the deposit and
 * due date. Each saves through the trip's own action.
 */

type Boat = TripPageVM["boats"][number];

function Footer({
  onClose,
  busy,
  disabled,
}: {
  onClose: () => void;
  busy: boolean;
  disabled?: boolean;
}) {
  return (
    <DialogFooter>
      <Button type="button" variant="glass" size="pill" onClick={onClose} disabled={busy}>
        Cancel
      </Button>
      <Button type="submit" size="pill" disabled={busy || disabled}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : "Save"}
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
export function OwnerPayDialog({
  trip,
  boat,
  onClose,
}: {
  trip: TripPageVM;
  boat: Boat;
  onClose: () => void;
}) {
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
      ? {
          label: `Their share of what KOS kept, ${formatCents(boat.suggestedOwnerPayCents)}`,
          cents: boat.suggestedOwnerPayCents,
        }
      : null,
    boat.rateOwnerPayCents !== null
      ? {
          label: `The rate's net, ${formatCents(boat.rateOwnerPayCents)}`,
          cents: boat.rateOwnerPayCents,
        }
      : null,
  ].filter((h): h is { label: string; cents: number } => h !== null);

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>
              {boat.ownerLabel} gets on {trip.tripRef}
            </DialogTitle>
            <DialogDescription>
              What {boat.ownerName} is paid for {boat.boatName} on this trip. Saving it is the
              decision: their payout follows it.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <DollarField
              id="owner-pay-amount"
              label="Owner gets on this trip"
              value={amount}
              onChange={setAmount}
              placeholder="Not set"
              hint="Blank clears it."
            />
            {hints.length > 0 ? (
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                {hints.map((h) => (
                  <button
                    key={h.label}
                    type="button"
                    className="font-medium text-primary-strong hover:underline"
                    onClick={() => setAmount(centsToInput(h.cents))}
                  >
                    {h.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <Field label="Why this amount" htmlFor="owner-pay-note" optional>
            <Textarea
              id="owner-pay-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              className="resize-none"
              placeholder="Agreed with them by phone"
            />
          </Field>
          <Footer onClose={onClose} busy={busy} disabled={amount.trim() !== "" && cents === null} />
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
const WHOLE_TRIP = "trip";

/** Captain and costs: each boat's captain cost and the trip's costs (fuel, dockage, crew), in one save. */
export function CostsDialog({ trip, onClose }: { trip: TripPageVM; onClose: () => void }) {
  const run = useTripRunner();
  const { toast } = useToast();
  const boats = trip.boats.filter((b) => b.removedAt === null);
  const [rows, setRows] = useState<CostRow[]>(() =>
    (trip.costs ?? []).map((c) => ({
      key: nextKey("cost"),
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
        toast({
          title: "Check the costs",
          description: "Every cost needs an amount.",
          variant: "destructive",
        });
        return;
      }
      costs.push({
        kind: r.kind,
        tripBoatId: r.tripBoatId,
        label: r.label,
        vendor: r.vendor,
        amountCents: cents,
      });
    }
    const captainCosts: { tripBoatId: string; cents: number | null }[] = [];
    for (const b of boats) {
      const text = captains[b.tripBoatId] ?? "";
      const cents = text.trim() === "" ? null : inputToCents(text);
      if (text.trim() !== "" && cents === null) {
        toast({
          title: "Check the captain cost",
          description: `${b.boatName}'s isn't an amount.`,
          variant: "destructive",
        });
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
      {/* Several boats add a "For" column to each cost, so the dialog is wider. */}
      <DialogContent className={boats.length > 1 ? "sm:max-w-4xl" : "sm:max-w-3xl"}>
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>Captain and costs</DialogTitle>
            <DialogDescription>
              What KOS pays out for this trip besides the owner. They lower KOS keeps, never the
              guest&apos;s price.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5">
            {boats.length > 0 ? (
              <FieldGroup title="Captain">
                <div className="grid gap-4 sm:grid-cols-2">
                  {boats.map((b) => (
                    <DollarField
                      key={b.tripBoatId}
                      id={`captain-cost-${b.tripBoatId}`}
                      label={b.captain ? `${b.captain.name} · ${b.boatName}` : b.boatName}
                      value={captains[b.tripBoatId] ?? ""}
                      onChange={(v) => setCaptains((all) => ({ ...all, [b.tripBoatId]: v }))}
                      placeholder="None"
                    />
                  ))}
                </div>
              </FieldGroup>
            ) : null}

            <FieldGroup
              title="Other costs"
              aside={
                <Button
                  type="button"
                  variant="glass"
                  size="pill-sm"
                  onClick={() =>
                    setRows((all) => [
                      ...all,
                      {
                        key: nextKey("cost"),
                        kind: "FUEL",
                        tripBoatId: null,
                        label: "",
                        vendor: "",
                        amount: "",
                      },
                    ])
                  }
                >
                  <Plus />
                  Add a cost
                </Button>
              }
            >
              {rows.length === 0 ? (
                <EmptyLine>No fuel, dockage or crew costs yet.</EmptyLine>
              ) : (
                <div className="divide-y divide-border">
                  {rows.map((r) => (
                    // Two columns on a phone, one line from sm up; the last
                    // column holds the boat it's for (several boats) and Remove.
                    <div
                      key={r.key}
                      className="grid grid-cols-2 items-start gap-3 py-4 first:pt-0 last:pb-0 sm:grid-cols-[8rem_minmax(0,1fr)_minmax(0,1fr)_8rem_auto]"
                    >
                      <Field label="Kind" htmlFor={`${r.key}-kind`}>
                        <Select
                          value={r.kind}
                          onValueChange={(v) => setRow(r.key, { kind: v as TripCostKind })}
                        >
                          <SelectTrigger id={`${r.key}-kind`}>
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
                      </Field>
                      <Field label="What for" htmlFor={`${r.key}-label`}>
                        <Input
                          id={`${r.key}-label`}
                          value={r.label}
                          onChange={(e) => setRow(r.key, { label: e.target.value })}
                          placeholder="Dock top-up"
                        />
                      </Field>
                      <Field label="Paid to" htmlFor={`${r.key}-vendor`}>
                        <Input
                          id={`${r.key}-vendor`}
                          value={r.vendor}
                          onChange={(e) => setRow(r.key, { vendor: e.target.value })}
                          placeholder="Bayside Marina"
                        />
                      </Field>
                      <DollarField
                        id={`${r.key}-amount`}
                        label="Amount"
                        value={r.amount}
                        onChange={(v) => setRow(r.key, { amount: v })}
                      />
                      <div className="col-span-2 flex items-end justify-end gap-2 self-end sm:col-span-1">
                        {boats.length > 1 ? (
                          <Field label="For" htmlFor={`${r.key}-boat`} className="w-36">
                            <Select
                              value={r.tripBoatId ?? WHOLE_TRIP}
                              onValueChange={(v) =>
                                setRow(r.key, { tripBoatId: v === WHOLE_TRIP ? null : v })
                              }
                            >
                              <SelectTrigger id={`${r.key}-boat`}>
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
                          </Field>
                        ) : null}
                        <Button
                          type="button"
                          variant="glass"
                          size="icon-round"
                          className="mb-0.5 shrink-0"
                          aria-label="Remove cost"
                          onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </FieldGroup>
          </div>

          <Footer onClose={onClose} busy={busy} />
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The trip's deposit and due date (trip:set-schedule: admins and Operations).
 * Without pay later the deposit can't go below the usual one (or the trip's
 * own, when an admin set it lower) and the balance can't be due after the
 * trip starts (schedule-limits): the fields say so before the server refuses it.
 */
export function ScheduleDialog({ trip, onClose }: { trip: TripPageVM; onClose: () => void }) {
  const run = useTripRunner();
  const [now] = useState(() => new Date());
  const [deposit, setDeposit] = useState(String(trip.terms.depositBps / 100));
  const [dueOn, setDueOn] = useState(trip.terms.balanceDueOn ?? "");
  const [busy, setBusy] = useState(false);
  const limits = scheduleLimits({
    mayPayLater: trip.viewer.canPayLater,
    onPayLater: trip.terms.onPayLater,
    firstDay: trip.terms.firstDay,
    normalDepositBps: trip.terms.normalDepositBps,
    now: { depositBps: trip.terms.depositBps, dueDate: trip.money.dueDate },
  });
  const pct = Number(deposit);
  const bps = Math.round(pct * 100);
  const inRange = deposit.trim() !== "" && Number.isFinite(pct) && pct >= 0 && pct <= 100;
  const tooLow = inRange && limits.minDepositBps !== null && bps < limits.minDepositBps;
  const tooLate = dueOn !== "" && limits.latestDueOn !== null && dueOn > limits.latestDueOn;
  const valid = inRange && !tooLow && !tooLate;
  const dueDays = trip.terms.balanceDueDays;
  const blankWords = `Left blank, it's due ${dueDays} ${dueDays === 1 ? "day" : "days"} before the trip.`;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    const r = await run(() =>
      setPaymentScheduleAction({
        tripId: trip.tripId,
        depositBps: bps,
        balanceDueOn: dueOn || null,
      })
    );
    setBusy(false);
    if (r.ok) onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>Deposit and due date</DialogTitle>
            <DialogDescription>
              The deposit reserves the trip until the due date; from then the whole balance is due.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Deposit (%)"
              htmlFor="schedule-deposit"
              error={!inRange ? "A percent from 0 to 100." : tooLow ? DEPOSIT_LOWER_REFUSED : null}
              hint={
                limits.minDepositBps !== null
                  ? `${formatBps(limits.minDepositBps)} or more: only an admin can go lower.`
                  : undefined
              }
            >
              <Input
                id="schedule-deposit"
                inputMode="decimal"
                value={deposit}
                onChange={(e) => setDeposit(e.target.value)}
                aria-invalid={!inRange || tooLow}
              />
            </Field>
            <Field
              label="Balance due on"
              htmlFor="schedule-due"
              optional
              aside={
                dueOn ? (
                  <button
                    type="button"
                    className="text-xs font-medium text-primary-strong hover:underline"
                    onClick={() => setDueOn("")}
                  >
                    Clear
                  </button>
                ) : null
              }
              error={tooLate ? DUE_AFTER_TRIP_REFUSED : null}
              hint={
                limits.latestDueOn !== null
                  ? `${blankWords} No later than ${localDayWords(limits.latestDueOn, now)}.`
                  : blankWords
              }
            >
              <DatePicker
                id="schedule-due"
                value={dueOn || null}
                onChange={setDueOn}
                placeholder="Not set"
                invalid={tooLate}
              />
            </Field>
          </div>
          <Footer onClose={onClose} busy={busy} disabled={!valid} />
        </form>
      </DialogContent>
    </Dialog>
  );
}
