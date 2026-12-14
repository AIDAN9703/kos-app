import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { getTripHold } from "@/features/availability/queries/busy-time.reads";
import { getCustomer } from "@/features/customers/queries/customers.reads";
import { holdTripDates } from "@/features/availability/use-cases/hold-trip-dates";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { RegionId, StaffAnswerVia } from "@/shared/domain/values";
import { assertNoHardViolations, type RuleViolation } from "@/shared/lib/errors";
import { ownerShortName } from "@/features/owner-accounts/domain/owner-name";
import { requireActorCan } from "@/shared/lib/auth/actor";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import { firstName } from "@/features/reports/domain/needs-you";
import { needsOwnerYes, ownerAskable } from "../domain/owner-ask";
import { getTripOwnerAskFacts } from "../queries/owner-asks.reads";
import { askOwnerNow, recordStaffYes } from "./owner-answer-steps";
import { formatCents } from "@/shared/money";
import { checkBoatWindow } from "../domain/boat-rules";
import { canTextGuest, guestChannelProblems } from "../domain/guest-channels";
import { assertMove } from "../domain/stages";
import { getLines } from "../queries/trip-lines.reads";
import { lockTripBoats } from "../queries/trip-boats.writes";
import { lockTrip } from "../queries/trips.writes";
import {
  holdHoursProblem,
  assertVisible,
  emailData,
  moneyNow,
  moveStage,
  queueGuestMessage,
  requireStaff,
  tripEvent,
} from "./trip-helpers";
import { captainClashesOnTrip } from "./captain-checks";
import { retryReserve } from "./retry-reserve";
import { loadPricingBoats } from "./trip-pricing";

const HOUR_MS = 3_600_000;

interface QuoteInput {
  tripId: string;
  email: boolean;
  sms: boolean;
  holdHours?: number;
  acknowledgeWarnings?: boolean;
}

/**
 * REQUESTED → QUOTED, or a re-send. The trip must be priced, with owner pay
 * set on non-house boats. Holds the dates (QUOTE_HOLD). After commit:
 * guest.trip_link.
 *
 * Needs trip:send. Each boat's rules are checked again (5.4; staff warnings
 * can be acknowledged), and imported calendars warn (5.3). A Requested trip's
 * captains must be free at its times (5.5), since quoting makes them busy. A
 * paid trip whose dates were taken reserves once it holds them again. The hold lasts
 * holdHours (default quote_hold_hours) and is never shortened by a re-send
 * while a checkout is open. A re-send while a bank payment clears is refused:
 * the dates are held until it clears and the guest can't pay twice. Each
 * send is deliberate, so each one is its own message (trip_link:<trip>:<event>).
 *
 * A channel that can't reach the guest is refused before anything changes
 * (guestChannelProblems): no email address, no phone, or a text to a guest
 * who hasn't agreed to texts or replied STOP (rule 14.1). The delivery would
 * skip that text, so the trip must not go Quoted with "sent by text" on its
 * timeline.
 *
 * The quote itself, for sendQuote and for an owner's yes that sends it on its
 * own (PORTALS 7.6). `auto`: the owner's yes sent it, so the guest gets it by
 * email, and by text only when a text can reach them (a phone, agreed, no
 * STOP), warnings are taken as accepted (the owner just said the date is
 * free), and the hold never runs past the start.
 */
export async function quoteTrip(
  ctx: Ctx,
  input: QuoteInput & { auto?: boolean }
): Promise<{ holdExpiresAt: Date }> {
  const trip = await lockTrip(ctx.tx, input.tripId);
  assertVisible(trip);
  const { money } = await moneyNow(ctx, trip.id);
  assertMove(trip.stage, "QUOTED", { receivedCents: money.receivedCents });
  await lockTripBoats(ctx.tx, trip.id);
  const boats = await loadPricingBoats(ctx, trip.id);
  const lines = await getLines(ctx.tx, trip.id);
  const policy = await getPolicy(ctx.tx);
  const hours = input.holdHours ?? policy.quoteHoldHours;
  const hold = await getTripHold(ctx.tx, trip.id);
  const to = await emailData(ctx, trip.id);
  const auto = input.auto ?? false;
  const customer = await getCustomer(ctx.tx, trip.customerId);
  const reach = {
    name: to.customerName,
    email: to.customerEmail,
    phone: to.customerPhone,
    smsConsentAt: customer?.smsConsentAt ?? null,
    smsOptedOutAt: customer?.smsOptedOutAt ?? null,
  };
  const sms = auto ? canTextGuest(reach) : input.sms;
  const acknowledged = auto || (input.acknowledgeWarnings ?? false);

  const v: RuleViolation[] = [];
  const hoursProblem = holdHoursProblem(hours);
  if (hoursProblem) v.push(hoursProblem);
  if (boats.length === 0) v.push({ code: "NO_BOATS", message: "Add a boat first.", hard: true });
  if (money.totalCents <= 0) {
    v.push({ code: "NOT_PRICED", message: "Price the trip before sending the quote.", hard: true });
  }
  if (hold?.kind === "PAYMENT_CLEARING") {
    v.push({
      code: "PAYMENT_CLEARING",
      message: "A bank payment is clearing: the dates stay held until it clears.",
      hard: true,
    });
  }
  for (const b of boats) {
    if (!lines.some((l) => l.kind === "CHARTER" && l.tripBoatId === b.row.id)) {
      v.push({
        code: "NOT_PRICED",
        message: `${b.boatName} has no charter price yet.`,
        hard: true,
      });
    }
    if (!b.ownerIsHouse && b.row.ownerPayCents === null) {
      v.push({
        code: "OWNER_PAY_MISSING",
        message: `Set ${b.boatName}'s owner pay before sending the quote.`,
        hard: true,
      });
    }
    v.push(
      ...checkBoatWindow({
        boat: b.facts,
        tripRegionId: trip.regionId as RegionId | null,
        startsAt: b.row.startsAt,
        endsAt: b.row.endsAt,
        guestCount: b.row.guestCount,
        now: ctx.now,
        mode: "staff",
        instantBook: false,
      })
    );
  }
  // A Requested trip's captains weren't busy for these dates until now (5.5).
  if (trip.stage === "REQUESTED") {
    for (const c of await captainClashesOnTrip(ctx, trip.id)) v.push(c.violation);
  }
  v.push(...guestChannelProblems({ email: input.email, sms }, reach));
  assertNoHardViolations(v, acknowledged);

  const firstStart = Math.min(...boats.map((b) => b.row.startsAt.getTime()));
  const quoteExpiry = new Date(
    auto
      ? Math.min(ctx.now.getTime() + hours * HOUR_MS, firstStart)
      : ctx.now.getTime() + hours * HOUR_MS
  );
  const holdExpiresAt =
    hold?.kind === "CHECKOUT_HOLD" && hold.expiresAt && hold.expiresAt > quoteExpiry
      ? hold.expiresAt
      : quoteExpiry;
  await holdTripDates(ctx, {
    tripId: trip.id,
    kind: hold?.kind === "CHECKOUT_HOLD" ? "CHECKOUT_HOLD" : "QUOTE_HOLD",
    expiresAt: holdExpiresAt,
    imports: "warn",
    acknowledgeWarnings: acknowledged,
  });
  if (trip.stage === "REQUESTED") {
    await moveStage(ctx, trip, "QUOTED", { receivedCents: money.receivedCents });
  }
  const channels = [input.email ? "email" : null, sms ? "text" : null].filter(Boolean);
  const eventId = await tripEvent(ctx, trip.id, {
    type: EVENT_TYPES.QUOTE_SENT,
    summary:
      channels.length > 0
        ? `${auto ? `Quote sent to ${firstName(to.customerName)} on the owner's yes,` : "Quote sent"} by ${channels.join(" and ")}: ${formatCents(money.totalCents)}`
        : `Quote marked as sent: ${formatCents(money.totalCents)}`,
    data: {
      email: input.email,
      sms,
      auto,
      holdExpiresAt,
      holdHours: hours,
      totalCents: money.totalCents,
      warnings: v.filter((x) => !x.hard).map((x) => x.code),
    },
  });
  // A trip paid while its dates were taken can reserve now that it holds them again.
  await retryReserve(ctx, trip.id);

  const data = await emailData(ctx, trip.id);
  queueGuestMessage(ctx, {
    template: "guest.trip_link",
    data: { trip: data, holdExpiresAt: holdExpiresAt.toISOString(), tripUrl: data.tripUrl },
    dedupeKey: `trip_link:${trip.id}:${eventId}`,
    trip: data,
    customerId: trip.customerId,
    email: input.email,
    sms,
  });
  return { holdExpiresAt };
}

/**
 * Staff press Send the quote, or Ask {owner} and send (PORTALS 7.2). Needs
 * trip:send. The quote goes now: the guest may pay before the owner answers
 * (Luke's B36). On a Requested trip, each boat without a yes:
 * - with `ownerOk` ("I already have the owner's OK", by phone or text,
 *   trip:confirm), the yes is recorded for every boat first, KOS fleet's too
 * - otherwise each owner's boat is asked with the quote (unless an ask is
 *   already out: Ask again is its own button, 7.2.4). The quote holds the
 *   date. `askedOwners` names them. A KOS fleet boat's owner isn't asked by
 *   link: staff record their OK.
 */
export const sendQuote: UseCase<
  QuoteInput & { ownerOk?: { via: StaffAnswerVia; note?: string | null } | null },
  { holdExpiresAt: Date; askedOwners: string[] }
> = async (ctx, input) => {
  const userId = requireStaff(ctx, { trip: ["send"] });
  const trip = await lockTrip(ctx.tx, input.tripId);
  if (trip.stage !== "REQUESTED") return { ...(await quoteTrip(ctx, input)), askedOwners: [] };
  await lockTripBoats(ctx.tx, trip.id);
  const waiting = (await getTripOwnerAskFacts(ctx.tx, trip.id)).filter(needsOwnerYes);
  if (waiting.length > 0 && input.ownerOk) {
    requireActorCan(ctx.actor, { trip: ["confirm"] }, "Only the KOS team can record the owner's OK.");
    for (const f of waiting) {
      await recordStaffYes(ctx, f, { userId, via: input.ownerOk.via, note: input.ownerOk.note });
    }
    return { ...(await quoteTrip(ctx, input)), askedOwners: [] };
  }
  const quoted = await quoteTrip(ctx, input);
  const askedOwners: string[] = [];
  for (const f of waiting.filter(ownerAskable)) {
    const out = f.ownerAnswerDueAt !== null && f.ownerDeclinedAt === null;
    if (!out) await askOwnerNow(ctx, f, { holdDates: false, changed: null });
    askedOwners.push(ownerShortName(f.ownerName, f.ownerIsHouse));
  }
  return { ...quoted, askedOwners: [...new Set(askedOwners)] };
};
