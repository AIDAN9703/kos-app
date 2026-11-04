import "server-only";

import { cache } from "react";
import { z } from "zod";
import { db } from "@/database/client";
import { addOnService } from "@/features/add-ons/add-on.service";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { busyWindow } from "@/features/availability/domain/busy-window";
import { findBusyConflicts } from "@/features/availability/queries/busy-time.reads";
import { broughtCommission } from "@/features/commissions/domain/brought";
import { findBrokerByUser, listBrokers } from "@/features/commissions/queries/brokers.reads";
import { getCustomer } from "@/features/customers/queries/customers.reads";
import { reachesCustomer } from "@/features/customers/use-cases/broker-clients";
import type { TimelineItem } from "@/features/history/queries/events.reads";
import { assertInquiryAccess } from "@/features/inquiries/inquiry-access";
import {
  HIDDEN_OWNER,
  ownerNameFor,
  ownerShortName,
} from "@/features/owner-accounts/domain/owner-name";
import { nextFor } from "@/features/pipeline/domain/next-move";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { atLocalMinutes, localDate, type LocalDate } from "@/shared/domain/local-time";
import { RULES, type Policy } from "@/shared/domain/policy";
import { formatTripRef } from "@/shared/domain/trip-ref";
import {
  CHANNELS,
  MARKETPLACE_CHANNELS,
  OPEN_STAGES,
  type CancelReason,
  type Channel,
  type LostReason,
  type RateUnit,
  type TripStage,
} from "@/shared/domain/values";
import { staffActor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import config from "@/shared/lib/config";
import { AccessDenied, parseOrThrow, RuleError, type RuleViolation } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import {
  cancellationOwnerShareCents,
  charterFromRates,
  depositCents,
  keptCents,
  moneyCard,
  payoutHold,
  refundableCents,
  suggestedOwnerPayCents,
  sumCents,
  totalBeforeCreditsCents,
  tripEconomics,
  tripMoney,
  type PayoutHold,
  type RateFact,
} from "@/shared/money";
import { refundablePayments } from "@/shared/money/refund-split";
import { attentionFlags, attentionFlagsFor, DECISION_HOLDS } from "./domain/attention";
import { checkBoatWindow } from "./domain/boat-rules";
import { confirmationGaps } from "./domain/confirmation";
import { hideOwnerNames } from "./domain/hide-owners";
import { ownerAskMode } from "./domain/owner-ask";
import { ownerJob, ownerLineWords } from "./domain/owner-job";
import { moneyCardFacts } from "./domain/money-card-facts";
import {
  charterUnderRate,
  DISCOUNT_REFUSED,
  draftLines,
  noPrice,
  underListPrice,
  type PriceInput,
} from "./domain/pricing";
import { getBoatAskFacts, getBoatRuleFacts, getTripBoat } from "./queries/trip-boats.reads";
import { getAddOnPrices } from "./queries/trip-lines.reads";
import { DEFAULT_TIMEZONE } from "./queries/trip-sql";
import { getTripPageExtras, type TripPageExtras } from "./queries/trip-page-extras.reads";
import { getTripPageData, type TripPageData } from "./queries/trip-views.reads";
import { findTripIdByInquiry, getStaffUser, resolveLegacyId } from "./queries/trips.reads";
import { portalCan, tripsBaseFor, type StaffPortal } from "./staff-portal";
import { assertTripAccess, type TripViewer } from "./trip-access";
import type { ComposerVM, PricePreview, RateCharter, TripPageVM } from "./trip-page.types";
import type { ReserveOutcome } from "./trip.types";
import * as tripUseCases from "./use-cases";
import {
  addTripBoatSchema,
  addTripNoteSchema,
  assignCaptainSchema,
  cancelAndRefundSchema,
  answerForOwnerSchema,
  askOwnerAgainSchema,
  createTripSchema,
  dropTripBoatSchema,
  extendQuoteHoldSchema,
  logTripContactSchema,
  markTripLostSchema,
  priceTripSchema,
  reserveWithoutPaymentSchema,
  sendBalanceLinkSchema,
  sendQuoteSchema,
  setBroughtBySchema,
  setCrewSchema,
  setOwnerPaySchema,
  setPaymentScheduleSchema,
  setTripCostsSchema,
  swapTripBoatSchema,
  tripIdSchema,
  updateTripDetailsSchema,
} from "./trip.validation";

/**
 * The staff trip page and the composer (W3-2). Each door checks who is asking
 * (assertTripAccess: admins on any trip, brokers on their own), validates
 * with the trip schemas, then runs one use case, or reads and builds a view
 * model. Money a broker may not see (trip:view-economics) never leaves here.
 *
 * What a broker may do on their own trip (section 9): price it, send the
 * quote and the pay link, and change it until it's booked ("draft": details,
 * boats, notes). The rest is the team's: "edit" (Brought by, no-show,
 * reopen, cancel, costs and payments), "confirm" (the owner's yes, Ask
 * again, captain and crew) and marking it lost.
 */

type TripAction = Parameters<typeof assertTripAccess>[1];

/** Access through a trip boat: the trip it belongs to (an unknown boat is "not found"). */
async function assertTripBoatAccess(
  tripBoatId: string,
  action: TripAction
): Promise<{ user: SessionUser; viewer: TripViewer; tripId: string }> {
  const row = await getTripBoat(db, tripBoatId);
  if (!row) throw new AccessDenied("That trip doesn't exist.", 404);
  const { user, viewer } = await assertTripAccess(row.tripId, action);
  return { user, viewer, tripId: row.tripId };
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

const UNIT_WORDS: Record<RateUnit, [string, string]> = {
  HOUR: ["hour", "hours"],
  DAY: ["day", "days"],
  WEEK: ["week", "weeks"],
};

/** "4 hours", "1 day × 3". */
function rateLabel(rate: Pick<RateFact, "unit" | "quantity"> | undefined, times: number): string {
  if (!rate) return times > 1 ? `Rate × ${times}` : "Rate";
  const [one, many] = UNIT_WORDS[rate.unit];
  const unit = `${rate.quantity} ${rate.quantity === 1 ? one : many}`;
  return times > 1 ? `${unit} × ${times}` : unit;
}

/** The charter the boat's rates give for this length, labelled, or null. */
function rateCharterFor(rates: readonly RateFact[], startsAt: Date, endsAt: Date) {
  const charter = charterFromRates(rates, startsAt, endsAt);
  if (!charter) return { charter: null, rateCharter: null };
  const rateCharter: RateCharter = {
    rateId: charter.rateId,
    unitCents: charter.unitCents,
    quantity: charter.quantity,
    label: rateLabel(
      rates.find((r) => r.id === charter.rateId),
      charter.quantity
    ),
  };
  return { charter, rateCharter };
}

function stripeDashboardUrl(paymentIntentId: string | null): string | null {
  if (!paymentIntentId) return null;
  const base = config.stripeLive
    ? "https://dashboard.stripe.com"
    : "https://dashboard.stripe.com/test";
  return `${base}/payments/${paymentIntentId}`;
}

type PageBoat = TripPageData["boats"][number];

/** A boat's owner answer as ownerJob reads it (PORTALS 7.10). */
function ownerJobFacts(b: PageBoat, extras: TripPageExtras, stage: TripStage) {
  const x = extras.boats.get(b.id);
  return {
    stage,
    ownerIsHouse: b.ownerIsHouse,
    ownerApproval: x?.ownerApproval ?? ("ASK" as const),
    startsAt: b.startsAt,
    removedAt: b.removedAt,
    ownerOk: b.ownerConfirmedAt !== null,
    askedAt: b.ownerAskedAt,
    dueAt: b.ownerAnswerDueAt,
    declinedAt: b.ownerDeclinedAt,
    declineReason: b.ownerDeclineReason,
    dateTakenAt: x?.dateTakenAt ?? null,
  };
}

/** The trip page's view model, from what getTripPageData read and the pure rules. */
function buildTripPage(
  data: TripPageData,
  extras: TripPageExtras,
  viewer: TripViewer,
  policy: Policy,
  pickers: TripPageVM["pickers"],
  now: Date,
  /** Admins: owners by name. Brokers read "the owner" (5.1). */
  seesOwners: boolean
): TripPageVM {
  const { trip, moneyFacts: facts } = data;
  const econ = viewer.canSeeEconomics;
  const ownerOf = (b: { ownerName: string; ownerIsHouse: boolean }) =>
    ownerNameFor(b.ownerName, b.ownerIsHouse, seesOwners);
  // Brokers read "the owner" on the timeline too (its summaries carry names).
  const forViewer = (items: TimelineItem[]) =>
    seesOwners
      ? items
      : hideOwnerNames(
          items,
          data.boats.filter((b) => !b.ownerIsHouse).map((b) => b.ownerName),
          data.boats.map((b) => b.boatName)
        );
  const isAdmin = viewer.basePath === "/admin/trips";
  const today = localDate(now, data.timezone);
  const money = tripMoney(facts, today);
  const active = data.boats.filter((b) => b.removedAt === null);
  const gaps = confirmationGaps(
    active.map((b) => ({
      tripBoatId: b.id,
      removedAt: b.removedAt,
      ownerConfirmedAt: b.ownerConfirmedAt,
      captainUserId: b.captainUserId,
    }))
  );
  const holds = new Map<string, PayoutHold | null>(
    data.boats.map((b) => {
      const f = data.payoutHoldFacts.get(b.id);
      return [b.id, f ? payoutHold(f) : null];
    })
  );
  const holdList = [...holds.values()];
  const ownerPayMissing = active.some((b) => !b.ownerIsHouse && b.ownerPayCents === null);
  const firstStartAt = active.reduce<Date | null>(
    (min, b) => (min === null || b.startsAt.getTime() < min.getTime() ? b.startsAt : min),
    null
  );
  const holdExpiresAt = data.hold?.expiresAt ?? null;
  const attention = attentionFlags({
    stage: trip.stage,
    money,
    gaps,
    firstStartAt,
    holdExpiresAt,
    ownerPayMissing,
    payoutHolds: holdList,
    refundsNeedingReview: data.refunds.filter((r) => r.needsReview).length,
    importClash: active.some((b) => b.importClash),
    now,
    policy,
    closedAt: trip.closedAt,
    payments: facts.payments
      .filter((p) => p.state === "SUCCEEDED")
      .map((p) => ({ receivedAt: p.receivedAt, refundableCents: refundableCents(p.id, facts) })),
  });
  const decisionBoat = data.boats.find((b) => {
    const h = holds.get(b.id) ?? null;
    return h !== null && DECISION_HOLDS.includes(h);
  });
  const next = nextFor(
    {
      kind: "trip",
      stage: trip.stage,
      bookedVia: trip.bookedVia,
      createdAt: trip.createdAt,
      guestName: data.customer.name,
      timezone: data.timezone,
      totalCents: money.totalCents,
      balanceCents: money.balanceCents,
      refundDueCents: money.refundDueCents,
      clearingCents: money.clearingCents,
      dueDate: money.dueDate,
      holdExpiresAt,
      // A broker never sees owner pay (section 9): the list's rule, attentionFlagsFor.
      flags: attention.filter((f) => attentionFlagsFor(econ).includes(f)),
      boats: [...active]
        .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
        .map((b) => ({
          ...ownerJobFacts(b, extras, trip.stage),
          tripBoatId: b.id,
          boatName: b.boatName,
          startsAt: b.startsAt,
          ownerName: ownerOf(b),
          ownerIsHouse: b.ownerIsHouse,
          ownerOk: b.ownerConfirmedAt !== null,
          hasCaptain: b.captainUserId !== null,
          ownerPayMissing: !b.ownerIsHouse && b.ownerPayCents === null,
        })),
      decisionOwner: decisionBoat
        ? ownerShortName(decisionBoat.ownerName, decisionBoat.ownerIsHouse)
        : null,
    },
    {
      now,
      notConfirmedAlertHours: policy.notConfirmedAlertHours,
      balanceReminderDays: policy.balanceReminderDays,
      seesOwnerPay: viewer.canSetOwnerPay,
    }
  );
  const totalBefore = totalBeforeCreditsCents(facts.lines);
  const kept = Math.max(0, keptCents(facts)); // refunds not sent yet aren't kept

  // The money card (PORTALS 8.1): the brought broker at their rate, the owners' payout days.
  const broker = extras.broker;
  /** The viewer is the broker who brought it: they may see their own rate. */
  const ownBroker = broker !== null && broker.userId === viewer.userId;
  const cardBroker = broughtCommission({
    broker: broker
      ? {
          name: broker.name,
          isTeam: broker.isTeam,
          defaultCommissionBps: broker.defaultCommissionBps,
        }
      : null,
    commissions: facts.commissions,
    boats: data.boats,
    timezone: data.timezone,
  });
  const card = moneyCard({
    facts: moneyCardFacts({
      facts,
      timezone: data.timezone,
      now,
      lines: data.lines.map((l) => ({
        kind: l.kind,
        amountCents: l.amountCents,
        tripBoatId: l.tripBoatId,
        kosCostCents: l.kosCostCents,
        refundId: l.refundId,
        label: l.label,
        vendor: l.vendor,
      })),
      costs: data.costs.map((c) => ({
        kind: c.kind,
        amountCents: c.amountCents,
        tripBoatId: c.tripBoatId,
        label: c.label,
      })),
      payments: data.payments.map((p) => ({
        id: p.id,
        reference: p.reference,
        checkoutOption: p.checkoutOption,
      })),
      boats: data.boats.map((b) => {
        const charter = charterFromRates(b.rates, b.startsAt, b.endsAt);
        const rate = charter ? b.rates.find((r) => r.id === charter.rateId) : undefined;
        const fromRate = suggestedOwnerPayCents({ isHouse: b.ownerIsHouse, charter });
        return {
          tripBoatId: b.id,
          boatName: b.boatName,
          ownerName: b.ownerName,
          captainName: b.captainName,
          payoutMethod: extras.boats.get(b.id)?.payoutMethod ?? null,
          netRate:
            charter && rate && fromRate !== null && b.ownerPayCents === fromRate
              ? { unit: rate.unit, quantity: rate.quantity, times: charter.quantity }
              : null,
          payoutHold: holds.get(b.id) ?? null,
          payouts: extras.boats.get(b.id)?.payouts ?? [],
        };
      }),
    }),
    today,
    timezone: data.timezone,
    broughtBy: cardBroker,
  });
  const linked = new Set(
    data.payments.filter((p) => p.stripePaymentIntentId !== null).map((p) => p.id)
  );

  const closeReason: LostReason | CancelReason | null =
    trip.stage === "LOST" ? trip.lostReason : trip.stage === "CANCELLED" ? trip.cancelReason : null;

  return {
    tripId: trip.id,
    tripRef: formatTripRef(trip.number),
    stage: trip.stage,
    bookedVia: trip.bookedVia,
    channel: trip.channel,
    next,
    attention,
    customer: {
      id: data.customer.id,
      name: data.customer.name,
      email: data.customer.email,
      phone: data.customer.phone,
      hasAccount: data.customer.userId !== null,
      smsConsent: data.customer.smsConsentAt !== null && data.customer.smsOptedOutAt === null,
    },
    inquiryId: trip.inquiryId,
    staff: data.staff,
    broughtBy:
      data.broughtBy !== null
        ? {
            brokerId: data.broughtBy.brokerId,
            name: data.broughtBy.name,
            // The rate and team flag are economics: admins, or the broker who brought it.
            isTeam: econ || ownBroker ? (broker?.isTeam ?? false) : null,
            rateBps: econ || ownBroker ? (cardBroker?.rateBps ?? null) : null,
          }
        : null,
    regionId: trip.regionId as TripPageVM["regionId"],
    timezone: data.timezone,
    occasion: trip.occasion,
    guestNotes: trip.guestNotes,
    staffNotes: trip.staffNotes,
    payLaterReason: trip.payLaterReason,
    close:
      closeReason !== null && trip.closedAt !== null
        ? { at: trip.closedAt, by: data.closedByName, reason: closeReason, note: trip.closeNote }
        : null,
    hold: data.hold,
    createdAt: trip.createdAt,
    noShow: trip.noShow,
    terms: {
      serviceFeeBps: trip.serviceFeeBps,
      depositBps: trip.depositBps,
      balanceDueDays: trip.balanceDueDays,
      balanceDueOn: trip.balanceDueOn,
      quoteHoldHours: policy.quoteHoldHours,
    },
    boats: data.boats.map((b) => {
      const hold = holds.get(b.id) ?? null;
      const answerFacts = ownerJobFacts(b, extras, trip.stage);
      const job = ownerJob(answerFacts, now, policy.notConfirmedAlertHours);
      const { charter, rateCharter } = rateCharterFor(b.rates, b.startsAt, b.endsAt);
      const rateOwnerPay = econ
        ? suggestedOwnerPayCents({ isHouse: b.ownerIsHouse, charter })
        : null;
      return {
        tripBoatId: b.id,
        boatId: b.boatId,
        boatName: b.boatName,
        model: extras.boats.get(b.id)?.model ?? null,
        image: b.image,
        ownerAccountId: seesOwners ? b.ownerAccountId : null,
        ownerName: ownerOf(b),
        ownerLabel: ownerShortName(ownerOf(b), b.ownerIsHouse),
        ownerPhone:
          isAdmin && !b.ownerIsHouse ? (extras.boats.get(b.id)?.ownerPhone ?? null) : null,
        ownerIsHouse: b.ownerIsHouse,
        startsAt: b.startsAt,
        endsAt: b.endsAt,
        guestCount: b.guestCount,
        pickupLocation: b.pickupLocation,
        captain: b.captainUserId ? { userId: b.captainUserId, name: b.captainName ?? "" } : null,
        crew: b.crew,
        ownerConfirmedAt: b.ownerConfirmedAt,
        ownerAnsweredVia: b.ownerAnsweredVia,
        ownerConfirmationNote: b.ownerConfirmationNote,
        ownerApproval: answerFacts.ownerApproval,
        ownerJob: job.kind,
        ownerDeclineReason: b.ownerDeclinedAt ? b.ownerDeclineReason : null,
        ownerStatus: ownerLineWords({
          job,
          ownerIsHouse: b.ownerIsHouse,
          ownerApproval: answerFacts.ownerApproval,
          ownerConfirmedAt: b.ownerConfirmedAt,
          ownerAnsweredVia: b.ownerAnsweredVia,
          askedAt: b.ownerAskedAt,
          holdExpiresAt: trip.stage === "REQUESTED" ? holdExpiresAt : null,
          open:
            OPEN_STAGES.includes(trip.stage) &&
            b.removedAt === null &&
            b.startsAt.getTime() > now.getTime(),
          now,
          timezone: data.timezone,
        }),
        removedAt: b.removedAt,
        removedReason: b.removedReason,
        ownerPayCents: econ ? b.ownerPayCents : null,
        captainCostCents: econ ? b.captainCostCents : null,
        payoutHold: econ ? hold : null,
        suggestedOwnerPayCents:
          econ && hold === "CANCELLED_AWAITING_DECISION" && b.ownerPayCents !== null
            ? cancellationOwnerShareCents({
                ownerPayCents: b.ownerPayCents,
                totalBeforeCreditsCents: totalBefore,
                keptCents: kept,
              })
            : null,
        importClash: b.importClash,
        rateCharter,
        rateOwnerPayCents: rateOwnerPay,
        ownerPayDiffersFromRate:
          econ &&
          !b.ownerIsHouse &&
          b.ownerPayCents !== null &&
          rateOwnerPay !== null &&
          b.ownerPayCents !== rateOwnerPay,
      };
    }),
    lines: data.lines.map((l) => ({
      id: l.id,
      kind: l.kind,
      label: l.label,
      quantity: l.quantity,
      unitCents: l.unitCents,
      amountCents: l.amountCents,
      tripBoatId: l.tripBoatId,
      refundId: l.refundId,
      addOnId: l.addOnId,
    })),
    costs: econ
      ? data.costs.map((c) => ({
          id: c.id,
          kind: c.kind,
          label: c.label,
          vendor: c.vendor,
          amountCents: c.amountCents,
          tripBoatId: c.tripBoatId,
        }))
      : null,
    money,
    economics: econ
      ? tripEconomics(facts, { broughtRateBps: broker?.defaultCommissionBps ?? null })
      : null,
    card: {
      guest: card.guest,
      whereItGoes: econ ? card.whereItGoes : [],
      // A broker sees only their own commission, on a trip they brought (8.3).
      forBroker: !econ && ownBroker ? card.forBroker : null,
      lowMargin: econ && card.lowMargin,
    },
    refundables: refundablePayments(facts, linked),
    totalBeforeCreditsCents: econ ? totalBefore : null,
    // Money that moved or tried to: open and abandoned checkouts aren't payments.
    payments: data.payments
      .filter((p) => p.state === "SUCCEEDED" || p.state === "PROCESSING" || p.state === "FAILED")
      .map((p) => ({
        id: p.id,
        amountCents: p.amountCents,
        method: p.method,
        state: p.state,
        reference: p.reference,
        receivedAt: p.receivedAt,
        recordedBy: p.recordedByName,
        stripeFeeCents: econ ? p.stripeFeeCents : null,
        refundableCents: p.state === "SUCCEEDED" ? refundableCents(p.id, facts) : 0,
        checkoutOption: p.checkoutOption,
        note: p.note,
        stripeUrl: econ ? stripeDashboardUrl(p.stripePaymentIntentId) : null,
        refunds: data.refunds
          .filter((r) => r.paymentId === p.id)
          .map((r) => ({
            id: r.id,
            kind: r.kind,
            amountCents: r.amountCents,
            status: r.status,
            reason: r.reason,
            note: r.note,
            creditCents: r.creditCents,
            needsReview: r.needsReview,
            decidedBy: r.decidedByName,
            createdAt: r.createdAt,
          })),
        disputes: data.disputes
          .filter((d) => d.paymentId === p.id)
          .map((d) => ({
            id: d.id,
            amountCents: d.amountCents,
            status: d.status,
            reason: d.reason,
            evidenceDueAt: d.evidenceDueAt,
          })),
      })),
    timeline: forViewer(econ ? data.timeline : timelineWithoutEconomics(data.timeline)),
    viewer,
    pickers,
  };
}

/**
 * The timeline for a viewer who may not see economics (rule 13): owner
 * payout events go (their summaries carry owner pay), no raw event data
 * reaches the page (fees, amounts, before/after), a message keeps only its
 * channel, and an owner-pay note stays with the staff who can see owner pay.
 */
function timelineWithoutEconomics(items: readonly TimelineItem[]): TimelineItem[] {
  return items
    .filter((i) => !i.type.startsWith("owner_payout."))
    .map((i) => ({
      ...i,
      content: i.type === EVENT_TYPES.OWNER_PAY_SET ? null : i.content,
      data:
        i.kind === "message"
          ? { channel: (i.data as { channel?: string } | null)?.channel ?? null }
          : null,
    }));
}

/**
 * The add-ons and brokers the trip page's and the composer's pickers offer.
 * The brokers only to those who pick Brought by (trip:edit): a broker's own
 * trips are brought in by them. A broker's rate is economics: only viewers
 * who see what KOS keeps get the rates.
 */
async function loadPickers(o: {
  broughtBy: boolean;
  economics: boolean;
}): Promise<TripPageVM["pickers"]> {
  const catalog = await addOnService.getActiveAddOns();
  const brokers = o.broughtBy ? await listBrokers(db) : [];
  return {
    addOns: catalog.map((a) => ({
      id: a.id,
      name: a.name,
      defaultPriceCents: a.defaultPriceCents,
    })),
    brokers: brokers.map((b) => ({
      id: b.id,
      name: b.name,
      isTeam: b.isTeam,
      defaultCommissionBps: o.economics ? b.defaultCommissionBps : null,
    })),
  };
}

/**
 * The trip page, as the portal it's opened in shows it (`portal`, from the
 * route): under /brokers its links stay in the broker portal and it shows
 * what a broker sees, even to an admin. Who may open the trip is the user's
 * own access either way.
 */
async function readTripPage(id: string, portal: StaffPortal = "admin"): Promise<TripPageVM> {
  const { user, viewer } = await assertTripAccess(id, "view", portal);
  const data = await getTripPageData(db, id);
  if (!data) throw new AccessDenied("That trip doesn't exist.", 404);
  const extras = await getTripPageExtras(db, id, data.trip.broughtByBrokerId);
  const policy = await getPolicy(db);
  return buildTripPage(
    data,
    extras,
    viewer,
    policy,
    await loadPickers({ broughtBy: viewer.canEdit, economics: viewer.canSeeEconomics }),
    new Date(),
    portalCan(user, portal, { trip: ["view-all"] })
  );
}

/** One read per request: the page and its tab title (generateMetadata) share it. */
export const getTripPage = cache(readTripPage);

/**
 * An old /admin/bookings/[id] or /brokers/deals/[id] link (a trip, an old
 * booking or an inquiry id) → where it lives now, in the portal the old link
 * was in (`portal`), or null. The page it leads to checks access to that
 * trip or inquiry.
 */
export async function resolveLegacyAdminLink(
  id: string,
  portal: StaffPortal = "admin"
): Promise<string | null> {
  const user = await assertCan({ trip: ["view"] });
  if (!user.isAdmin && !user.isBroker) throw new AccessDenied();
  const found = await resolveLegacyId(db, id);
  if (!found) return null;
  const trips = tripsBaseFor(user, portal);
  if (found.kind === "trip") return `${trips}/${found.id}`;
  // An old inquiry that has since become a trip opens the trip.
  const tripId = await findTripIdByInquiry(db, found.id);
  if (tripId) return `${trips}/${tripId}`;
  return `${trips}/leads/${found.id}`;
}

const uuid = z.string().uuid("That id isn't valid.");
const composerQuerySchema = z.object({
  inquiryId: uuid.optional(),
  customerId: uuid.optional(),
  boatId: uuid.optional(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    // A real calendar day: 2026-02-30 matches the pattern but isn't one.
    .refine((d) => {
      const t = new Date(`${d}T00:00:00Z`);
      return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
    }, "Pick a date.")
    .optional(),
});

/** A new trip starts at 10:00 on the day asked for, for four hours: staff change it. */
const DEFAULT_START_MINUTES = 10 * 60;
const DEFAULT_LENGTH_MS = 4 * 3_600_000;

/**
 * The staff member creating trips, and what the composer shows them in this
 * portal (no trip yet, so no row checks): in the broker portal, a broker's
 * composer, even for an admin (staff-portal.ts).
 */
async function composerViewer(
  portal: StaffPortal
): Promise<{ user: SessionUser; viewer: ComposerVM["viewer"]; policy: Policy }> {
  const user = await assertCan({ trip: ["create"] });
  if (!user.isAdmin && !user.isBroker) throw new AccessDenied();
  const policy = await getPolicy(db);
  const lens = (request: Parameters<typeof portalCan>[2]) => portalCan(user, portal, request);
  return {
    user,
    policy,
    viewer: {
      userId: user.id,
      basePath: tripsBaseFor(user, portal),
      canAssign: lens({ trip: ["assign"] }),
      canSetBroughtBy: lens({ trip: ["edit"] }),
      canConfirm: lens({ trip: ["confirm"] }),
      canDiscount: lens({ trip: ["discount"] }),
      canSeeEconomics: lens({ trip: ["view-economics"] }),
      canSetOwnerPay: lens({ trip: ["owner-pay"] }),
      // Their own, not the portal's: the guest search answers for who they are.
      ownClientsOnly: !can(user, { customer: ["view-all"] }),
    },
  };
}

/** The broker record of a broker (not an admin) who logged a lead, while it's in the pickers. */
async function brokerWhoLogged(userId: string): Promise<string | null> {
  const logger = await getStaffUser(db, userId);
  if (!logger || logger.roles.includes("admin")) return null;
  const record = await findBrokerByUser(db, userId);
  return record?.isActive ? record.id : null;
}

/**
 * What the composer needs: raw is { inquiryId?, customerId?, boatId?, date? }
 * from the page's search params; `portal` is the route's (its back arrow,
 * where it saves to, and what it shows). Converting an inquiry needs edit
 * access to it, and starts from what the guest asked for, brought by the
 * broker who logged it (the team can change that). A broker starts from
 * their own clients only: anyone else's customerId is as if unknown.
 */
export async function getComposerData(
  raw: unknown,
  portal: StaffPortal = "admin"
): Promise<ComposerVM> {
  const input = parseOrThrow(composerQuerySchema, raw);
  const { user, viewer, policy } = await composerViewer(portal);

  let inquiry: ComposerVM["inquiry"] = null;
  let customer: ComposerVM["customer"] = null;
  let inquiryBoatId: string | null = null;
  let guestCount: number | null = null;
  let occasion: string | null = null;
  let channel: Channel = "PHONE";
  let date: LocalDate | null = input.date ?? null;
  let broughtByBrokerId: string | null = null;

  if (input.inquiryId) {
    const { inquiry: row } = await assertInquiryAccess(input.inquiryId, "edit");
    if (viewer.canSetBroughtBy && row.createdByUserId) {
      broughtByBrokerId = await brokerWhoLogged(row.createdByUserId);
    }
    inquiry = {
      id: row.id,
      customerId: row.customerId,
      customerName: row.customerName,
      customerEmail: row.customerEmail,
      customerPhone: row.customerPhone,
      channel: row.channel,
      message: row.message,
      boatName: row.boatName,
      preferredDate: row.preferredDate,
      guestCount: row.guestCount,
      budgetCents: row.budgetCents,
      regionId: row.regionId,
      durationHours: row.durationHours,
      convertedTripId: row.convertedTripId,
    };
    customer = {
      id: row.customerId,
      name: row.customerName,
      email: row.customerEmail,
      phone: row.customerPhone,
    };
    inquiryBoatId = row.boatId;
    guestCount = row.guestCount;
    occasion = row.occasion;
    channel = row.channel;
    date = date ?? row.preferredDate;
  } else if (input.customerId) {
    const row = await getCustomer(db, input.customerId);
    if (row && (await reachesCustomer(db, staffActor(user), row.id))) {
      customer = { id: row.id, name: row.name, email: row.email, phone: row.phone };
    }
  }

  const boatId = input.boatId ?? inquiryBoatId;
  const facts = boatId ? (await getBoatRuleFacts(db, [boatId])).get(boatId) : undefined;
  const timezone = facts?.timezone ?? DEFAULT_TIMEZONE;
  const startsAt = date ? atLocalMinutes(date, DEFAULT_START_MINUTES, timezone) : null;

  const pickers = await loadPickers({
    broughtBy: viewer.canSetBroughtBy,
    economics: viewer.canSeeEconomics,
  });
  return {
    inquiry,
    customer,
    prefill: {
      boat: facts
        ? { id: facts.boatId, name: facts.name, timezone: facts.timezone, capacity: facts.capacity }
        : null,
      startsAt,
      endsAt: startsAt ? new Date(startsAt.getTime() + DEFAULT_LENGTH_MS) : null,
      guestCount,
      occasion,
      channel,
      broughtByBrokerId,
    },
    addOns: pickers.addOns,
    brokers: pickers.brokers,
    viewer,
    policy: {
      serviceFeeBps: policy.serviceFeeBps,
      depositBps: policy.depositBps,
      quoteHoldHours: policy.quoteHoldHours,
    },
  };
}

const cents = z.number().int("Whole cents only.").min(0, "0 or more.").max(100_000_000_000);
const previewSchema = z.object({
  channel: z.enum(CHANNELS).default("PHONE"),
  boats: z
    .array(
      z.object({
        boatId: uuid,
        startsAt: z.coerce.date(),
        endsAt: z.coerce.date(),
        guestCount: z.number().int().min(1).max(1000),
        charterUnitCents: cents.optional(),
        useRate: z.boolean().optional(),
        cleaningCents: cents.nullable().optional(),
        ownerPayCents: cents.nullable().optional(),
      })
    )
    .min(1, "Pick a boat.")
    .max(10),
  addOns: z
    .array(
      z.object({
        boatIndex: z.number().int().min(0).optional(),
        addOnId: uuid.nullable().default(null),
        label: z.string().trim().max(200).optional(),
        quantity: z.number().int().min(1).max(1000),
        unitCents: cents.optional(),
      })
    )
    .max(50)
    .default([]),
  discountCents: cents.optional(),
  other: z
    .array(z.object({ label: z.string().trim().max(200), cents }))
    .max(20)
    .optional(),
});

/**
 * The composer's live price, saving nothing: the lines createTrip would
 * write (draftLines), the fee and the deposit, with the rule checks (5.4,
 * staff mode), boats already busy then, rule 13 for a broker (no discount,
 * nothing typed under the rate card) and owner pay above the charter as
 * warnings. Hard ones mean the trip can't be saved as it is.
 */
export async function previewPrice(
  raw: unknown,
  portal: StaffPortal = "admin"
): Promise<PricePreview> {
  const input = parseOrThrow(previewSchema, raw);
  const { user, viewer, policy } = await composerViewer(portal);
  const now = new Date();
  const facts = await getBoatRuleFacts(
    db,
    input.boats.map((b) => b.boatId)
  );
  const askFacts = await getBoatAskFacts(
    db,
    input.boats.map((b) => b.boatId)
  );
  // Brokers read "the owner" (5.1), and no number of a trip that isn't theirs.
  const viewAll = portalCan(user, portal, { trip: ["view-all"] });
  const warnings: RuleViolation[] = [];
  const boats = input.boats.map((b) => facts.get(b.boatId));
  const known = boats.filter((f): f is NonNullable<typeof f> => f !== undefined);
  if (known.length < boats.length) {
    warnings.push({ code: "NO_BOAT", message: "That boat doesn't exist.", hard: true });
  }
  const tripRegionId = known.find((f) => f.regionId !== null)?.regionId ?? null;
  const serviceFeeBps = (MARKETPLACE_CHANNELS as readonly Channel[]).includes(input.channel)
    ? RULES.marketplaceServiceFeeBps
    : policy.serviceFeeBps;

  // Each boat: its rules, its charter (by hand, else the rate), cleaning, and owner pay from the net.
  const priced: PriceInput["boats"] = [];
  const previewBoats: PricePreview["boats"] = [];
  const windows: { index: number; boatId: string; startsAt: Date; busyUntil: Date }[] = [];
  input.boats.forEach((b, index) => {
    const f = boats[index];
    if (!f) return;
    warnings.push(
      ...checkBoatWindow({
        boat: f,
        tripRegionId,
        startsAt: b.startsAt,
        endsAt: b.endsAt,
        guestCount: b.guestCount,
        now,
        mode: "staff",
        instantBook: false,
      })
    );
    const validRange = b.endsAt.getTime() > b.startsAt.getTime();
    if (validRange) {
      const w = busyWindow(b.startsAt, b.endsAt, f.turnaroundMinutes);
      windows.push({ index, boatId: f.boatId, startsAt: w.startsAt, busyUntil: w.busyUntil });
    }
    const { charter: fromRates, rateCharter } = validRange
      ? rateCharterFor(f.rates, b.startsAt, b.endsAt)
      : { charter: null, rateCharter: null };
    const charter =
      b.charterUnitCents !== undefined
        ? { unitCents: b.charterUnitCents, quantity: 1, rateId: null, fromRate: false }
        : b.useRate !== false && fromRates
          ? {
              unitCents: fromRates.unitCents,
              quantity: fromRates.quantity,
              rateId: fromRates.rateId,
              fromRate: true,
            }
          : null;
    const cleaningCents = b.cleaningCents !== undefined ? b.cleaningCents : f.cleaningFeeCents;
    // Rule 13 by the portal's lens (composerViewer): a broker's, in /brokers, even for an admin.
    if (!viewer.canDiscount && b.charterUnitCents !== undefined) {
      const rateCents = fromRates && fromRates.unitCents * fromRates.quantity;
      warnings.push(...charterUnderRate(f.name, b.charterUnitCents, rateCents));
    }
    if (!viewer.canDiscount && b.cleaningCents !== undefined) {
      warnings.push(
        ...underListPrice(`Cleaning for ${f.name}`, b.cleaningCents, f.cleaningFeeCents)
      );
    }
    const rateOwnerPay = viewer.canSeeEconomics
      ? suggestedOwnerPayCents({ isHouse: f.ownerIsHouse, charter: fromRates })
      : null;
    if (!charter) {
      warnings.push(noPrice(f.name, !viewer.canDiscount));
    } else {
      priced.push({
        tripBoatId: `b${index}`,
        boatName: f.name,
        charter: {
          unitCents: charter.unitCents,
          quantity: charter.quantity,
          rateId: charter.rateId,
        },
        cleaningCents,
      });
      const ownerPay = b.ownerPayCents !== undefined ? b.ownerPayCents : rateOwnerPay;
      if (b.ownerPayCents !== undefined && b.ownerPayCents !== null && !viewer.canSetOwnerPay) {
        warnings.push({
          code: "OWNER_PAY",
          message: "Only an admin can set owner pay by hand.",
          hard: true,
        });
      }
      if (b.ownerPayCents !== undefined && b.ownerPayCents !== null && f.ownerIsHouse) {
        warnings.push({
          code: "HOUSE_OWNER_PAY",
          message: `${f.name} is KOS's own boat: it has no owner pay.`,
          hard: true,
        });
      }
      if (
        viewer.canSeeEconomics &&
        ownerPay !== null &&
        ownerPay > charter.unitCents * charter.quantity
      ) {
        warnings.push({
          code: "OWNER_PAY_OVER_CHARTER",
          message: `${f.name}'s owner pay is more than its charter: KOS would lose money on it.`,
          hard: false,
        });
      }
    }
    const ask = askFacts.get(b.boatId);
    previewBoats.push({
      index,
      boatName: f.name,
      timezone: f.timezone,
      capacity: f.capacity,
      ownerIsHouse: f.ownerIsHouse,
      asksOwner: ask ? ownerAskMode(ask) === "ASK" : false,
      ownerLabel: ownerShortName(
        ownerNameFor(ask?.ownerName ?? "", f.ownerIsHouse, viewAll),
        f.ownerIsHouse
      ),
      rate: rateCharter,
      charter: charter
        ? { unitCents: charter.unitCents, quantity: charter.quantity, fromRate: charter.fromRate }
        : null,
      cleaningCents,
      rateOwnerPayCents: rateOwnerPay,
    });
  });

  // Already busy then: sending the quote would be refused, so say so now.
  const conflicts = await findBusyConflicts(db, windows, [], now);
  for (const c of conflicts) {
    const w = windows.find(
      (x) =>
        x.boatId === c.boatId &&
        x.startsAt.getTime() < c.busyUntil.getTime() &&
        x.busyUntil.getTime() > c.startsAt.getTime()
    );
    const name = w ? (boats[w.index]?.name ?? "The boat") : "The boat";
    warnings.push({
      code: "BUSY",
      message: `${name} is already busy then${viewAll && c.tripRef ? ` (${c.tripRef})` : ""}.`,
      hard: false,
    });
  }

  // Add-ons, priced for their boat as the save will price them.
  const prices = await getAddOnPrices(
    db,
    input.addOns.map((a) => a.addOnId).filter((x): x is string => x !== null),
    input.boats.map((b) => b.boatId)
  );
  const addOns: PriceInput["addOns"] = [];
  for (const a of input.addOns) {
    const boatId = a.boatIndex !== undefined ? (input.boats[a.boatIndex]?.boatId ?? null) : null;
    const tripBoatId = a.boatIndex !== undefined && boatId ? `b${a.boatIndex}` : null;
    if (a.addOnId === null) {
      if (!a.label || a.unitCents === undefined) {
        warnings.push({
          code: "ADD_ON",
          message: "A one-off add-on needs a name and a price.",
          hard: true,
        });
        continue;
      }
      addOns.push({
        tripBoatId,
        addOnId: null,
        label: a.label,
        quantity: a.quantity,
        unitCents: a.unitCents,
        kosCostCents: null,
        vendor: null,
      });
      continue;
    }
    const price = prices.get(`${boatId ?? ""}:${a.addOnId}`) ?? prices.get(`:${a.addOnId}`);
    if (!price) {
      warnings.push({ code: "ADD_ON", message: "That add-on isn't in the catalog.", hard: true });
      continue;
    }
    const listCents = price.complimentary ? 0 : price.priceCents;
    const unitCents = a.unitCents !== undefined ? a.unitCents : listCents;
    if (unitCents === null) {
      warnings.push({
        code: "ADD_ON",
        message: `${price.name} has no price yet: enter one.`,
        hard: true,
      });
      continue;
    }
    if (!viewer.canDiscount) warnings.push(...underListPrice(price.name, unitCents, listCents));
    addOns.push({
      tripBoatId,
      addOnId: price.addOnId,
      label: a.label || price.name,
      quantity: a.quantity,
      unitCents,
      kosCostCents: price.costCents === null ? null : price.costCents * a.quantity,
      vendor: price.vendor,
    });
  }

  let lines: ReturnType<typeof draftLines> = [];
  try {
    lines = draftLines({
      boats: priced,
      addOns,
      discountCents: input.discountCents ?? 0,
      other: (input.other ?? []).map((o) => ({
        tripBoatId: null,
        label: o.label || "Other",
        cents: o.cents,
      })),
      tax: [],
      serviceFeeBps,
    });
  } catch (error) {
    if (error instanceof RuleError) warnings.push(...error.violations);
    else if (error instanceof RangeError) {
      warnings.push({ code: "BAD_LINE", message: "A line's amount isn't valid.", hard: true });
    } else throw error;
  }
  if (!viewer.canDiscount && (input.discountCents ?? 0) > 0) {
    warnings.push({ code: "DISCOUNT", message: DISCOUNT_REFUSED, hard: true });
  }

  const amount = (l: { unitCents: number; quantity: number }) => l.unitCents * l.quantity;
  const totalCents = sumCents(lines.map(amount));
  return {
    boats: previewBoats,
    lines: lines.map((l) => ({
      kind: l.kind,
      label: l.label,
      quantity: l.quantity,
      unitCents: l.unitCents,
      amountCents: amount(l),
      boatIndex: l.tripBoatId ? Number(l.tripBoatId.slice(1)) : null,
      kosCostCents: viewer.canSeeEconomics ? l.kosCostCents : null,
    })),
    serviceFeeBps,
    feeCents: sumCents(lines.filter((l) => l.kind === "SERVICE_FEE").map(amount)),
    totalCents,
    depositBps: policy.depositBps,
    depositCents: depositCents(totalCents, policy.depositBps),
    warnings,
  };
}

// ---------------------------------------------------------------------------
// Writes: access, validate, one use case
// ---------------------------------------------------------------------------

export async function createTrip(
  raw: unknown
): Promise<{ tripId: string; number: number; warnings: RuleViolation[] }> {
  const input = parseOrThrow(createTripSchema, raw);
  const user = await assertCan({ trip: ["create"] });
  return runUseCase(tripUseCases.createTrip, input, staffActor(user));
}

export async function priceTrip(raw: unknown): Promise<{
  totalCents: number;
  balanceCents: number;
  refundDueCents: number;
  warnings: RuleViolation[];
}> {
  const input = parseOrThrow(priceTripSchema, raw);
  const { user } = await assertTripAccess(input.tripId, "price");
  return runUseCase(tripUseCases.priceTrip, input, staffActor(user));
}

export async function updateTripDetails(raw: unknown): Promise<{ backToReserved: boolean }> {
  const input = parseOrThrow(updateTripDetailsSchema, raw);
  const { user } = await assertTripAccess(input.tripId, "draft");
  return runUseCase(tripUseCases.updateTripDetails, input, staffActor(user));
}

export async function addTripBoat(raw: unknown): Promise<{ tripBoatId: string }> {
  const input = parseOrThrow(addTripBoatSchema, raw);
  const { user } = await assertTripAccess(input.tripId, "draft");
  return runUseCase(tripUseCases.addTripBoat, input, staffActor(user));
}

export async function swapTripBoat(raw: unknown): Promise<void> {
  const input = parseOrThrow(swapTripBoatSchema, raw);
  const { user } = await assertTripBoatAccess(input.tripBoatId, "draft");
  await runUseCase(tripUseCases.swapTripBoat, input, staffActor(user));
}

export async function dropTripBoat(raw: unknown): Promise<void> {
  const input = parseOrThrow(dropTripBoatSchema, raw);
  const { user } = await assertTripBoatAccess(input.tripBoatId, "draft");
  await runUseCase(tripUseCases.dropTripBoat, input, staffActor(user));
}

export async function setOwnerPay(raw: unknown): Promise<void> {
  const input = parseOrThrow(setOwnerPaySchema, raw);
  const { user } = await assertTripBoatAccess(input.tripBoatId, "owner-pay");
  await runUseCase(tripUseCases.setOwnerPay, input, staffActor(user));
}

export async function setTripCosts(raw: unknown): Promise<void> {
  const input = parseOrThrow(setTripCostsSchema, raw);
  const { user } = await assertTripAccess(input.tripId, "edit");
  await runUseCase(tripUseCases.setTripCosts, input, staffActor(user));
}

export async function setPaymentSchedule(raw: unknown): Promise<void> {
  const input = parseOrThrow(setPaymentScheduleSchema, raw);
  const { user } = await assertTripAccess(input.tripId, "set-schedule");
  await runUseCase(tripUseCases.setPaymentSchedule, input, staffActor(user));
}

export async function sendQuote(
  raw: unknown
): Promise<{ holdExpiresAt: Date | null; askedOwners: string[] }> {
  const input = parseOrThrow(sendQuoteSchema, raw);
  const { user } = await assertTripAccess(input.tripId, "send");
  const sent = await runUseCase(tripUseCases.sendQuote, input, staffActor(user));
  // Brokers read "the owner" (5.1): the toast names who was asked.
  if (sent.askedOwners.length === 0 || can(user, { trip: ["view-all"] })) return sent;
  return { ...sent, askedOwners: [HIDDEN_OWNER] };
}

export async function extendQuoteHold(raw: unknown): Promise<{ expiresAt: Date }> {
  const input = parseOrThrow(extendQuoteHoldSchema, raw);
  const { user } = await assertTripAccess(input.tripId, "send");
  return runUseCase(tripUseCases.extendQuoteHold, input, staffActor(user));
}

export async function reserveWithoutPayment(raw: unknown): Promise<ReserveOutcome> {
  const input = parseOrThrow(reserveWithoutPaymentSchema, raw);
  const { user } = await assertTripAccess(input.tripId, "pay-later");
  return runUseCase(tripUseCases.reserveWithoutPayment, input, staffActor(user));
}

/** Answer for the owner, yes or no (PORTALS 2.2, 7): trip:confirm, as Record the OK was. */
export async function answerForOwner(raw: unknown): Promise<tripUseCases.AnswerOutcome> {
  const input = parseOrThrow(answerForOwnerSchema, raw);
  const { user } = await assertTripBoatAccess(input.tripBoatId, "confirm");
  return runUseCase(tripUseCases.answerForOwner, input, staffActor(user));
}

/** Ask again (7.2.4): a fresh link to the owner, the old one dead. */
export async function askOwnerAgain(raw: unknown): Promise<{ asked: boolean; dueAt: Date | null }> {
  const input = parseOrThrow(askOwnerAgainSchema, raw);
  const { user } = await assertTripBoatAccess(input.tripBoatId, "confirm");
  return runUseCase(tripUseCases.askOwnerAgain, input, staffActor(user));
}

export async function assignCaptain(raw: unknown): Promise<{ tripConfirmed: boolean }> {
  const input = parseOrThrow(assignCaptainSchema, raw);
  const { user } = await assertTripBoatAccess(input.tripBoatId, "confirm");
  return runUseCase(tripUseCases.assignCaptain, input, staffActor(user));
}

export async function setCrew(raw: unknown): Promise<void> {
  const input = parseOrThrow(setCrewSchema, raw);
  const { user } = await assertTripBoatAccess(input.tripBoatId, "confirm");
  await runUseCase(tripUseCases.setCrew, input, staffActor(user));
}

export async function markTripLost(raw: unknown): Promise<void> {
  const input = parseOrThrow(markTripLostSchema, raw);
  const { user } = await assertTripAccess(input.tripId, "mark-lost");
  await runUseCase(tripUseCases.markTripLost, input, staffActor(user));
}

/**
 * Cancel and refund (PORTALS 6.1 j): one dialog cancels the trip and gives
 * back one amount, split across the payments. The flow checks
 * trip:cancel-paid, and payment:refund for any refund.
 */
export async function cancelAndRefund(raw: unknown): Promise<{
  stripeCents: number;
  recordedCents: number;
  toSend: { paymentId: string; amountCents: number; method: string }[];
  problems: string[];
}> {
  const input = parseOrThrow(cancelAndRefundSchema, raw);
  const { user } = await assertTripAccess(input.tripId, "edit");
  const done = await tripUseCases.cancelAndRefundFlow(input, staffActor(user));
  return {
    stripeCents: done.stripeCents,
    recordedCents: done.recordedCents,
    toSend: done.toSend,
    problems: done.problems,
  };
}

/** Send the balance link (PORTALS 6.1 g): the guest's trip link to pay what's left. */
export async function sendBalanceLink(raw: unknown): Promise<{ balanceCents: number }> {
  const input = parseOrThrow(sendBalanceLinkSchema, raw);
  const { user } = await assertTripAccess(input.tripId, "send");
  return runUseCase(tripUseCases.sendBalanceLink, input, staffActor(user));
}

export async function reopenTrip(id: string): Promise<void> {
  const { tripId } = parseOrThrow(tripIdSchema, { tripId: id });
  const { user } = await assertTripAccess(tripId, "edit");
  await runUseCase(tripUseCases.reopenTrip, { tripId }, staffActor(user));
}

export async function markNoShow(id: string): Promise<void> {
  const { tripId } = parseOrThrow(tripIdSchema, { tripId: id });
  const { user } = await assertTripAccess(tripId, "edit");
  await runUseCase(tripUseCases.markNoShow, { tripId }, staffActor(user));
}

export async function setBroughtBy(raw: unknown): Promise<void> {
  const input = parseOrThrow(setBroughtBySchema, raw);
  const { user } = await assertTripAccess(input.tripId, "edit");
  await runUseCase(tripUseCases.setBroughtBy, input, staffActor(user));
}

export async function addTripNote(raw: unknown): Promise<void> {
  const input = parseOrThrow(addTripNoteSchema, raw);
  const { user } = await assertTripAccess(input.tripId, "draft");
  await runUseCase(tripUseCases.addTripNote, input, staffActor(user));
}

export async function logTripContact(raw: unknown): Promise<void> {
  const input = parseOrThrow(logTripContactSchema, raw);
  const { user } = await assertTripAccess(input.tripId, "draft");
  await runUseCase(tripUseCases.logTripContact, input, staffActor(user));
}
