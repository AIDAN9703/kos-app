"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { NudgeDialog } from "@/features/admin/dashboard/needs-you-dialogs";
import { firstName } from "@/features/reports/domain/needs-you";
import type { NextVerb } from "@/features/pipeline/domain/next-move";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { planRefund } from "@/shared/money/refund-split";
import { sendBalanceLinkAction, sendQuoteAction } from "../../trip.actions";
import { DECISION_HOLDS } from "../../domain/attention";
import type { TripPageVM } from "../../trip-page.types";
import { activeBoats, pageRights } from "./trip-page-rules";
import { useTripDialogs, type TripDialog } from "./TripDialogs";
import { useTripEditing } from "./TripEditing";
import { useTripRunner } from "./TripRunner";

/**
 * The header's one gold button (PORTALS 2.1 principle 2, 9.3): the trip's
 * next step from the Trips list's rule (nextFor), as a verb that does it in
 * place. Sends go out at once (the email, and a text when the guest agreed);
 * the rest open their dialog. No gold button when the ball is with someone
 * else or nothing needs doing, or when this viewer can't do the step.
 */
export function NextButton({ trip, className }: { trip: TripPageVM; className?: string }) {
  const run = useTripRunner();
  const open = useTripDialogs();
  const { openPrice, showDetails } = useTripEditing();
  const [busy, setBusy] = useState(false);
  const [nudging, setNudging] = useState(false);
  const next = trip.next;
  if (next.kind !== "do") return null;

  const rights = pageRights(trip);
  const v = trip.viewer;
  const c = trip.customer;
  const channels = { email: Boolean(c.email), sms: Boolean(c.phone) && c.smsConsent };

  /** The newest refundable payment the refund plan would take first. */
  const refundFirst = (amountCents: number): TripDialog | null => {
    const plan = planRefund({
      amountCents,
      reason: "DUPLICATE",
      paidCents: trip.money.paidCents,
      totalCents: trip.money.totalCents,
      payments: trip.refundables,
    });
    const part = plan.parts[0];
    return part
      ? {
          kind: "refund",
          paymentId: part.paymentId,
          amountCents: part.amountCents,
          reason: trip.money.refundDueCents > 0 ? "DUPLICATE" : "OTHER",
        }
      : null;
  };

  /** What the verb does here, or null when this viewer can't do it from this page. */
  const actionFor = (verb: NextVerb): (() => void | Promise<void>) | "link" | null => {
    switch (verb) {
      case "PRICE":
        return rights.canPrice ? () => openPrice() : null;
      case "FIX_CLASH":
        return rights.editOpen ? showDetails : null;
      case "SET_OWNER_PAY": {
        const boat = activeBoats(trip).find((b) => !b.ownerIsHouse && b.ownerPayCents === null);
        return v.canSetOwnerPay && boat
          ? () => open({ kind: "owner-pay", tripBoatId: boat.tripBoatId })
          : null;
      }
      case "DECIDE_OWNER_PAY": {
        const boat = trip.boats.find(
          (b) => b.payoutHold !== null && DECISION_HOLDS.includes(b.payoutHold)
        );
        return v.canSetOwnerPay && boat
          ? () => open({ kind: "owner-pay", tripBoatId: boat.tripBoatId })
          : null;
      }
      case "SEND_QUOTE":
      case "SEND_QUOTE_AGAIN":
      // The send asks the owner first; the quote goes to the guest on their yes (PORTALS 7.2.2).
      case "ASK_AND_SEND":
        if (!rights.editOpen || (!channels.email && !channels.sms)) return null;
        return async () => {
          setBusy(true);
          await run((ack) =>
            sendQuoteAction({ tripId: trip.tripId, ...channels, acknowledgeWarnings: ack })
          );
          setBusy(false);
        };
      case "NUDGE":
        return rights.editOpen && (channels.email || channels.sms) ? () => setNudging(true) : null;
      case "SEND_BALANCE_LINK":
        if (!rights.canEdit || (!channels.email && !channels.sms)) return null;
        return async () => {
          setBusy(true);
          await run(() => sendBalanceLinkAction({ tripId: trip.tripId, ...channels }));
          setBusy(false);
        };
      case "ANSWER_FOR_OWNER": {
        const id = next.boat?.tripBoatId;
        return rights.editOpen && id
          ? () => open({ kind: "answer-for-owner", tripBoatId: id })
          : null;
      }
      case "OFFER_ANOTHER_BOAT": {
        const id = next.boat?.tripBoatId;
        return rights.editOpen && id ? () => open({ kind: "offer-boat", tripBoatId: id }) : null;
      }
      case "ASSIGN_CAPTAIN": {
        const id = next.boat?.tripBoatId;
        return rights.editOpen && id ? () => open({ kind: "captain", tripBoatId: id }) : null;
      }
      case "MOVE_OR_REFUND":
        return rights.editOpen ? () => open({ kind: "move-or-refund" }) : null;
      case "REFUND": {
        const dialog = refundFirst(
          trip.money.refundDueCents > 0 ? trip.money.refundDueCents : trip.money.paidCents
        );
        return v.canRefund && rights.canEdit && dialog ? () => open(dialog) : null;
      }
      case "REVIEW_REFUND": {
        const refund = trip.payments.flatMap((p) => p.refunds).find((r) => r.needsReview);
        return v.canRefund && rights.canEdit && refund
          ? () => open({ kind: "classify", refundId: refund.id })
          : null;
      }
      case "SEE_DISPUTE":
        return trip.payments.some((p) => p.stripeUrl && p.disputes.some((d) => d.status === "OPEN"))
          ? "link"
          : null;
      case "REPLY":
      case "BUILD_TRIP":
        return null;
    }
  };

  const action = actionFor(next.verb);
  if (action === null) return null;
  // The header's size of the gold pill (UI-GUIDE, Buttons).
  const gold = cn("h-11", className);

  if (action === "link") {
    const disputed = trip.payments.find(
      (p) => p.stripeUrl && p.disputes.some((d) => d.status === "OPEN")
    );
    return (
      <Button asChild size="pill" className={gold}>
        <a href={disputed?.stripeUrl ?? "#"} target="_blank" rel="noreferrer">
          {next.label}
        </a>
      </Button>
    );
  }
  return (
    <>
      <Button size="pill" className={gold} onClick={() => void action()} disabled={busy}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : null}
        {next.label}
      </Button>
      {next.verb === "NUDGE" ? (
        <NudgeDialog
          action={{
            do: "nudge",
            label: next.label,
            tripId: trip.tripId,
            guestFirstName: firstName(c.name),
            email: c.email,
            phone: c.phone,
            canText: channels.sms,
            holdHours: trip.terms.quoteHoldHours,
          }}
          open={nudging}
          onOpenChange={setNudging}
          onDone={() => undefined}
        />
      ) : null}
    </>
  );
}
