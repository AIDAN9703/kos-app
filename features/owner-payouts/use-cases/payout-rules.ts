import { formatInTimeZone } from "date-fns-tz";
import type { PayoutMethod } from "@/shared/domain/values";
import { requireActorCan, type Actor } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import { formatCents, type PayoutHold } from "@/shared/money";
import type { PayoutLine } from "../payout.types";

/**
 * The payout engine's small rules, shared by its use cases and flows. Pure:
 * data in, data out.
 */

/**
 * Holds that wait for a staff decision on owner pay. While one is on, what's
 * owed isn't decided, so nothing is reversed or released for it.
 */
export const AWAITING_DECISION: ReadonlySet<PayoutHold> = new Set<PayoutHold>([
  "CANCELLED_AWAITING_DECISION",
  "DROPPED_AWAITING_DECISION",
  "REFUNDED_BEFORE_TRIP",
]);

export function awaitsDecision(hold: PayoutHold | null): boolean {
  return hold !== null && AWAITING_DECISION.has(hold);
}

/** KOS can send this owner money by transfer: direct deposit chosen, ready on Stripe, not the house account. */
export function takesTransfers(o: {
  payoutMethod: "STRIPE" | "ZELLE" | null;
  stripeAccountId: string | null;
  stripePayoutsEnabled: boolean;
  isHouse: boolean;
}): o is typeof o & { stripeAccountId: string } {
  return (
    o.payoutMethod === "STRIPE" &&
    Boolean(o.stripeAccountId) &&
    o.stripePayoutsEnabled &&
    !o.isHouse
  );
}

/** Why a line's pay waits, in words the team can act on. */
export function holdReason(line: Pick<PayoutLine, "hold" | "suggestedAfterCancelCents">): string {
  const suggestion =
    line.suggestedAfterCancelCents !== null
      ? ` The app suggests ${formatCents(line.suggestedAfterCancelCents)}.`
      : "";
  switch (line.hold) {
    case "DISPUTE_OPEN":
      return "A chargeback is open on this trip, so the owner's pay waits until it's settled (rule 9.8).";
    case "CANCELLED_AWAITING_DECISION":
      return `The trip was cancelled. Set what the owner gets on the trip page; the next run follows that.${suggestion}`;
    case "DROPPED_AWAITING_DECISION":
      return "This boat was dropped from the trip. Set what the owner gets on the trip page; the next run follows that.";
    case "REFUNDED_BEFORE_TRIP":
      return "The guest was refunded in full before the trip, but it's still on, so nothing was sent or released. If the trip is off, cancel it. If the owner should still be paid, set what they get on the trip page; the next run follows that.";
    case "NOT_BOOKED":
      return "The trip isn't booked, so the owner isn't paid for it.";
    case null:
      return "";
  }
}

/** "Sea Ray 42, Sat, Jun 6" in the trip's time zone. */
export function tripDay(l: { boatName: string; startsAt: Date; timezone: string }): string {
  return `${l.boatName}, ${formatInTimeZone(l.startsAt, l.timezone, "EEE, MMM d")}`;
}

/** The transfer's description in Stripe: "KOS-1042 · Sea Ray 42 · Jun 6, 2026". */
export function transferDescription(l: {
  tripRef: string;
  boatName: string;
  startsAt: Date;
  timezone: string;
}): string {
  return `${l.tripRef} · ${l.boatName} · ${formatInTimeZone(l.startsAt, l.timezone, "MMM d, yyyy")}`;
}

/**
 * How the owner is paid is the account's Owners' business (Managers see no
 * money, rule 11.5), or staff with owner:edit. Stripe, cron and the system
 * pass: the door or webhook that let them in already checked.
 */
export function requireOwnerMoneyAccess(actor: Actor, ownerAccountId: string): void {
  if (actor.kind === "OWNER") {
    if (actor.ownerAccountId === ownerAccountId && actor.role === "OWNER") return;
    throw new AccessDenied("Only the account's Owners manage how it's paid.", 403);
  }
  requireActorCan(actor, { owner: ["edit"] });
}

/** Switching to direct deposit starts it now: trips that ended before are the team's to settle. */
export function directDepositStart(
  from: "STRIPE" | "ZELLE" | null,
  to: "STRIPE" | "ZELLE" | null,
  now: Date
): { directDepositSince?: Date } {
  return to === "STRIPE" && from !== "STRIPE" ? { directDepositSince: now } : {};
}

const METHOD_WORDS: Record<PayoutMethod, string> = {
  STRIPE: "direct deposit",
  ZELLE: "Zelle",
  OUTSIDE_APP: "paid outside the app",
};

export function methodWords(method: PayoutMethod): string {
  return METHOD_WORDS[method];
}
