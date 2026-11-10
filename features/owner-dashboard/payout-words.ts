import { formatInTimeZone } from "date-fns-tz";
import { autoPayoutDate } from "@/features/owner-accounts/owner-accounts.constants";
import type { PayoutMethod, PayoutStatus } from "@/shared/domain/values";
import type { OwnerCharter, OwnerPayState, OwnerPayoutRow } from "./owner.types";
import type { ChipTone } from "./owner-presentation";

/**
 * One set of payout words for the owner (PORTALS 8.7): a chip and one
 * sentence under it, never a tooltip. The sentence depends on how the owner
 * is paid. Pure, client-safe.
 */

export type PayoutWordKey =
  | "UPCOMING"
  | "TO_RELEASE"
  | "SCHEDULED"
  | "SENDING"
  | "PAID"
  | "PAID_TO_PREVIOUS"
  | "ON_HOLD"
  | "PROBLEM"
  | "TAKEN_BACK";

export interface PayoutWords {
  key: PayoutWordKey;
  chip: string;
  tone: ChipTone;
  sentence: string;
}

/** How this owner is paid now: what the sentences name. */
export interface PayoutMethodNow {
  method: "STRIPE" | "ZELLE" | null;
  /** The direct deposit bank's last four, once Stripe has it. */
  bankLast4: string | null;
}

/** The latest payout row for the charter to this owner (not a correction). */
export interface LastPayout {
  status: PayoutStatus;
  method: PayoutMethod;
  at: Date;
}

const CHIPS: Record<PayoutWordKey, { chip: string; tone: ChipTone }> = {
  UPCOMING: { chip: "Upcoming", tone: "info" },
  TO_RELEASE: { chip: "To be released", tone: "info" },
  SCHEDULED: { chip: "Scheduled", tone: "info" },
  SENDING: { chip: "Sending", tone: "info" },
  PAID: { chip: "Paid", tone: "success" },
  PAID_TO_PREVIOUS: { chip: "Paid to the previous owner", tone: "muted" },
  ON_HOLD: { chip: "On hold", tone: "warning" },
  PROBLEM: { chip: "Problem", tone: "destructive" },
  TAKEN_BACK: { chip: "Taken back", tone: "muted" },
};

const words = (key: PayoutWordKey, sentence: string): PayoutWords => ({
  key,
  ...CHIPS[key],
  sentence,
});

/**
 * Their bank, said one way everywhere (Overview, Earnings, a charter, How KOS
 * pays you): "your bank •••4421", or "your bank" with no last four yet.
 */
export function bankWords(last4: string | null): string {
  return last4 ? `your bank •••${last4}` : "your bank";
}

/**
 * The words for one charter's pay. KOS pays a charter once a super admin
 * releases it (B37): `released` says it was (direct deposit), and `payoutOn`
 * is then the day the run pays it (autoPayoutDate, on the trip's clock).
 * Before that, and for Zelle, there's no day to promise. Null when nothing
 * is owed.
 */
export function ownerPayoutWords(i: {
  payState: OwnerPayState;
  how: PayoutMethodNow;
  released: boolean;
  payoutOn: Date;
  timezone: string;
  lastPayout?: LastPayout | null;
}): PayoutWords | null {
  const on = `on ${formatInTimeZone(i.payoutOn, i.timezone, "EEE, MMM d")}`;
  const last = i.lastPayout ?? null;
  const zelle = i.how.method === "ZELLE";

  // A payout that came back is the thing to say while nothing else is on its way.
  if (last && (i.payState === "TO_BE_PAID" || i.payState === "NONE")) {
    if (last.status === "FAILED")
      return words("PROBLEM", "Your bank returned it. Update your bank.");
    if (last.status === "REVERSED") return words("TAKEN_BACK", "Returned after a cancellation.");
  }

  switch (i.payState) {
    case "BOOKED":
      if (zelle)
        return words("UPCOMING", "KOS sends it by Zelle once it releases it, after the charter.");
      if (i.how.method === "STRIPE")
        return words("UPCOMING", "Paid to your bank once KOS releases it, after the charter.");
      return words("UPCOMING", "Paid once KOS releases it, after you set up how you're paid.");
    case "TO_BE_PAID":
      if (zelle) return words("TO_RELEASE", "KOS sends it by Zelle once it releases it.");
      if (i.how.method === "STRIPE")
        return i.released
          ? words("SCHEDULED", `Paid to ${bankWords(i.how.bankLast4)} ${on}.`)
          : words("TO_RELEASE", `Paid to ${bankWords(i.how.bankLast4)} once KOS releases it.`);
      return words("TO_RELEASE", "KOS pays it once you set up how you're paid.");
    case "HELD":
      return i.released
        ? words("SCHEDULED", `Releases to ${bankWords(i.how.bankLast4)} ${on}.`)
        : words("TO_RELEASE", `Paid to ${bankWords(i.how.bankLast4)} once KOS releases it.`);
    case "SENDING":
      return words("SENDING", "On its way to your bank. Banks take 1–2 business days.");
    case "PAID": {
      if (!last) return words("PAID", "In your bank.");
      const day = formatInTimeZone(last.at, i.timezone, "MMM d");
      return words(
        "PAID",
        last.method === "STRIPE"
          ? `${day} · direct deposit to ${bankWords(i.how.bankLast4)}`
          : last.method === "ZELLE"
            ? `${day} · Zelle`
            : `${day} · paid outside the app`
      );
    }
    case "PAID_TO_PREVIOUS":
      return words("PAID_TO_PREVIOUS", "Ask KOS if that's not right.");
    case "DECIDING":
      return words(
        "ON_HOLD",
        "The charter was cancelled. KOS is settling your share and will email you."
      );
    case "DISPUTE":
      return words("ON_HOLD", "A card dispute is open on this charter.");
    case "ON_HOLD":
      return words(
        "ON_HOLD",
        "The guest was refunded before the charter. KOS is settling your share and will email you."
      );
    case "NONE":
      return null;
  }
}

/** How a payout reaches them, in a few words ("Direct deposit to your bank •••4421", "Sent by Zelle"). */
export function payoutHow(how: PayoutMethodNow): string {
  if (how.method === "STRIPE")
    return how.bankLast4 ? `Direct deposit to ${bankWords(how.bankLast4)}` : "Direct deposit";
  if (how.method === "ZELLE") return "Sent by Zelle";
  return "Once you set up how you're paid";
}

/** The latest payout row for one charter (corrections left out), or null. */
export function lastPayoutFor(
  rows: readonly OwnerPayoutRow[],
  tripBoatId: string
): LastPayout | null {
  const mine = rows
    .filter((r) => r.tripBoatId === tripBoatId && !r.isCorrection)
    .sort((a, b) => b.at.getTime() - a.at.getTime());
  return mine[0] ? { status: mine[0].status, method: mine[0].method, at: mine[0].at } : null;
}

/** The payout words for one of the owner's charters (the statement, the charter page). */
export function charterPayoutWords(
  c: Pick<OwnerCharter, "id" | "payState" | "released" | "endsAt" | "timezone">,
  how: PayoutMethodNow,
  payouts: readonly OwnerPayoutRow[],
  now: Date
): PayoutWords | null {
  if (!c.payState) return null;
  return ownerPayoutWords({
    payState: c.payState,
    how,
    released: c.released,
    payoutOn: autoPayoutDate(c.endsAt, c.timezone, now),
    timezone: c.timezone,
    lastPayout: lastPayoutFor(payouts, c.id),
  });
}
