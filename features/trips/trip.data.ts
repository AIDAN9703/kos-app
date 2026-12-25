import "server-only";

import { cache } from "react";
import { z } from "zod";
import { db } from "@/database/client";
import { addOnService } from "@/features/add-ons/add-on.service";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { busyWindow } from "@/features/availability/domain/busy-window";
import { findBusyConflicts } from "@/features/availability/queries/busy-time.reads";
import { brokerCommission } from "@/features/commissions/domain/brought";
import type { CustomerOption, CustomerRow } from "@/features/customers/customer.types";
import { NOT_YOUR_CLIENT } from "@/features/customers/domain/guest-box";
import {
  clientBrokerOption,
  findCustomerByEmail,
  getClientBroker,
  getCustomer,
} from "@/features/customers/queries/customers.reads";
import { isListOnlyCustomer } from "@/features/customers/queries/list-only.reads";
import { reachesCustomer } from "@/features/customers/use-cases/broker-clients";
import {
  cleanContact,
  matchCustomer,
} from "@/features/customers/use-cases/find-or-create-customer";
import { timelineForViewer } from "@/features/history/domain/timeline-for-viewer";
import type { TimelineItem } from "@/features/history/queries/events.reads";
import { LEAD_BECAME_TEAMS } from "@/features/inquiries/domain/inquiry-status";
import { assertInquiryAccess } from "@/features/inquiries/inquiry-access";
import {
  HIDDEN_OWNER,
  ownerNameFor,
  ownerShortName,
} from "@/features/owner-accounts/domain/owner-name";
import { nextFor } from "@/features/pipeline/domain/next-move";
import { keepsLeadTrip } from "@/features/pipeline/queries/assignee.reads";
import { cleanOfferCode, offerCents } from "@/features/offers/domain/offer-rules";
import type { OfferTerms, OfferUse, QuotedOffer, SpentCode } from "@/features/offers/offer.types";
import {
  checkOffer,
  getSpentCode,
  getTripOfferTerms,
  getTripOfferUse,
} from "@/features/offers/queries/offers.reads";
import {
  atLocalMinutes,
  DEFAULT_TIMEZONE,
  localDate,
  type LocalDate,
} from "@/shared/domain/local-time";
import { RULES, type Policy } from "@/shared/domain/policy";
import { tripSpan } from "@/shared/domain/trip-dates";
import { formatTripRef } from "@/shared/domain/trip-ref";
import {
  BOOKING_SOURCES,
  isMarketplace,
  OPEN_STAGES,
  type BookingSource,
  type CancelReason,
  type LostReason,
  type RateUnit,
  type TripStage,
} from "@/shared/domain/values";
import { staffActor } from "@/shared/lib/auth/actor";
import { moneyLens, type MoneyLens } from "@/shared/lib/auth/money-access";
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
import { attentionFlags, DECISION_HOLDS, flagsForViewer } from "./domain/attention";
import { checkBoatWindow } from "./domain/boat-rules";
import { confirmationGaps } from "./domain/confirmation";
import { canTextGuest } from "./domain/guest-channels";
import { hideOtherBrokers } from "./domain/hide-brokers";
import { hideOwnerNames } from "./domain/hide-owners";
import { hideTripRefsInText, ownTripsOnly } from "./domain/hide-trip-refs";
import { ownerJob, ownerLineWords } from "./domain/owner-job";
import { ownerWordsFor } from "./domain/owner-words";
import { moneyCardFacts } from "./domain/money-card-facts";
import {
  charterCentsOf,
  charterUnderRate,
  DISCOUNT_REFUSED,
  draftLines,
  noPrice,
  underListPrice,
  type PriceInput,
} from "./domain/pricing";
import { tripCodeView } from "./domain/trip-code";
import { getBoatAskFacts, getBoatRuleFacts, getTripBoat } from "./queries/trip-boats.reads";
import { getAddOnPrices } from "./queries/trip-lines.reads";
import {
  getOtherBrokerNames,
  getTripPageExtras,
  type TripPageExtras,
} from "./queries/trip-page-extras.reads";
import { getTripPageData, type TripPageData } from "./queries/trip-views.reads";
import { findTripIdByInquiry, getTrip, resolveLegacyId } from "./queries/trips.reads";
import { portalCan, tripsBaseFor, type StaffPortal } from "./staff-portal";
import { assertTripAccess, type TripViewer } from "./trip-access";
import type {
  ComposerVM,
  PricePreview,
  RateCharter,
  TripOfferCheck,
  TypedGuest,
  TripPageVM,
} from "./trip-page.types";
import type { ReserveOutcome } from "./trip.types";
import * as tripUseCases from "./use-cases";
import {
  addTripBoatSchema,
  addTripNoteSchema,
  assignCaptainSchema,
  cancelAndRefundSchema,
  changeTripCodeSchema,
  checkTripOfferSchema,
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
 * boats, notes). The rest is the team's: "edit" (no-show, reopen, cancel,
 * costs and payments), "confirm" (the owner's yes, Ask again, captain and
 * crew) and marking it lost.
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

const amount = (l: { unitCents: number; quantity: number }) => l.unitCents * l.quantity;

type PageBoat = TripPageData["boats"][number];

/** A boat's owner answer as ownerJob reads it (PORTALS 7.10). */
function ownerJobFacts(b: PageBoat, extras: TripPageExtras, stage: TripStage) {
  const x = extras.boats.get(b.id);
  return {
    stage,
    ownerIsHouse: b.ownerIsHouse,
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
  seesOwners: boolean,
  /** For a broker: the names of the other brokers on the trip, which they never see. */
  otherBrokers: readonly string[],
  /** The money the viewer may see in this portal: the timeline's lens (timelineForViewer). */
  lens: MoneyLens,
  /** The trip's code: its terms, and the team's (null for a broker): its uses, and where it was used up. */
  code: { terms: OfferTerms | null; use: OfferUse | null; spent: SpentCode | null }
): TripPageVM {
  const { trip, moneyFacts: facts } = data;
  const econ = viewer.canSeeEconomics;
  const ownerOf = (b: { ownerName: string; ownerIsHouse: boolean }) =>
    ownerNameFor(b.ownerName, b.ownerIsHouse, seesOwners);
  // Brokers read "the owner" and "another broker" on the timeline too (summaries carry names),
  // and no other trip's number or imported event's title (hide-trip-refs).
  const forViewer = (items: TimelineItem[]) =>
    seesOwners
      ? items
      : hideOtherBrokers(
          hideOwnerNames(
            items,
            data.boats.filter((b) => !b.ownerIsHouse).map((b) => b.ownerName),
            data.boats.map((b) => b.boatName)
          ),
          otherBrokers
        ).map((i) => ({
          ...i,
          summary: hideTripRefsInText(i.summary),
          content: hideTripRefsInText(i.content),
        }));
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
  const firstStartAt = tripSpan(active)?.firstStartAt ?? null;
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
      flags: flagsForViewer(attention, econ),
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
          captainClash: b.captainClash,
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

  // The money card (PORTALS 8.1): the assigned broker at their rate, the owners' payout days.
  const broker = extras.broker;
  /** The viewer is the broker the trip is assigned to: they may see their own rate. */
  const ownBroker = broker !== null && broker.userId === viewer.userId;
  // A broker's card reads only their own commission (13.4): a trip a super admin moved to them
  // may carry another broker's, and while that one stands (paid, or a fixed amount) this broker
  // earns none on it (commissionSteps).
  const ownRows = facts.commissions.filter((c) => c.brokerId === broker?.id);
  const cardFacts = econ ? facts : { ...facts, commissions: ownRows };
  const anotherEarns =
    ownRows.every((c) => c.status === "CANCELLED") &&
    facts.commissions.some((c) => c.status !== "CANCELLED" && c.brokerId !== broker?.id);
  const cardBroker = brokerCommission({
    broker: broker
      ? { id: broker.id, name: broker.name, defaultCommissionBps: broker.defaultCommissionBps }
      : null,
    commissions: cardFacts.commissions,
    // Admins see another broker's commission that still stands on the trip, by name.
    names: econ ? extras.commissionBrokers : undefined,
    boats: data.boats,
    timezone: data.timezone,
  });
  const card = moneyCard({
    facts: moneyCardFacts({
      facts: cardFacts,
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
          releasedAt: extras.boats.get(b.id)?.releasedAt ?? null,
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
    broker: cardBroker,
  });
  const linked = new Set(
    data.payments.filter((p) => p.stripePaymentIntentId !== null).map((p) => p.id)
  );

  const { offer, offerLocked } = tripCodeView({
    terms: code.terms,
    use: code.use,
    spent: code.spent,
    charterCents: data.lines.some((l) => l.kind === "CHARTER") ? charterCentsOf(data.lines) : null,
    stage: trip.stage,
    paid: money.receivedCents > 0 || money.clearingCents > 0,
    kind: {
      customerBrokerId: data.customer.brokerId,
      assignedToBroker: extras.broker !== null,
      source: trip.source,
    },
    now,
  });

  const closeReason: LostReason | CancelReason | null =
    trip.stage === "LOST" ? trip.lostReason : trip.stage === "CANCELLED" ? trip.cancelReason : null;

  return {
    tripId: trip.id,
    tripRef: formatTripRef(trip.number),
    stage: trip.stage,
    bookedVia: trip.bookedVia,
    source: trip.source,
    next,
    attention: flagsForViewer(attention, econ),
    customer: {
      id: data.customer.id,
      name: data.customer.name,
      email: data.customer.email,
      phone: data.customer.phone,
      hasAccount: data.customer.userId !== null,
      smsConsent: data.customer.smsConsentAt !== null && data.customer.smsOptedOutAt === null,
    },
    staff: data.staff,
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
    termsAcceptedAt: trip.termsAcceptedAt,
    noShow: trip.noShow,
    terms: {
      serviceFeeBps: trip.serviceFeeBps,
      depositBps: trip.depositBps,
      balanceDueDays: trip.balanceDueDays,
      balanceDueOn: trip.balanceDueOn,
      firstDay: facts.schedule.firstStartLocalDate,
      normalDepositBps: policy.depositBps,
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
        // The owner's own words: figures and a no for the price stay with the economics.
        ownerConfirmationNote: ownerWordsFor(b.ownerConfirmationNote, {
          economics: econ,
          declinedForPrice: b.ownerDeclinedAt !== null && b.ownerDeclineReason === "PRICE",
        }),
        ownerJob: job.kind,
        ownerDeclineReason: b.ownerDeclinedAt ? b.ownerDeclineReason : null,
        ownerStatus: ownerLineWords({
          job,
          ownerIsHouse: b.ownerIsHouse,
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
      offerId: l.offerId,
    })),
    offer,
    offerLocked,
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
      ? tripEconomics(facts, { brokerRateBps: broker?.defaultCommissionBps ?? null })
      : null,
    card: {
      guest: card.guest,
      whereItGoes: econ ? card.whereItGoes : [],
      // A broker sees only their own commission, on a trip assigned to them (8.3).
      forBroker: !econ && ownBroker && !anotherEarns ? card.forBroker : null,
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
    // Money first (one rule for every timeline), then who the portal may name.
    timeline: forViewer(
      timelineForViewer(data.timeline, lens, { ownBrokerId: ownBroker ? broker.id : null })
    ),
    viewer,
    pickers,
  };
}

/** The add-ons the trip page's and the composer's pickers offer. */
async function loadPickers(): Promise<TripPageVM["pickers"]> {
  const catalog = await addOnService.getActiveAddOns();
  return {
    addOns: catalog.map((a) => ({
      id: a.id,
      name: a.name,
      defaultPriceCents: a.defaultPriceCents,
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
  const extras = await getTripPageExtras(db, id, data.trip.staffUserId);
  const policy = await getPolicy(db);
  const seesOwners = portalCan(user, portal, { trip: ["view-all"] });
  const code = data.trip.offerId
    ? {
        terms: await getTripOfferTerms(db, id),
        use: seesOwners ? await getTripOfferUse(db, id) : null,
        spent: seesOwners ? await getSpentCode(db, id) : null,
      }
    : { terms: null, use: null, spent: null };
  return buildTripPage(
    data,
    extras,
    viewer,
    policy,
    await loadPickers(),
    new Date(),
    seesOwners,
    seesOwners ? [] : await getOtherBrokerNames(db, { tripId: id }, user.id),
    moneyLens((request) => portalCan(user, portal, request)),
    code
  );
}

/** One read per request: the page and its tab title (generateMetadata) share it. */
export const getTripPage = cache(readTripPage);

/**
 * An old /admin/bookings/[id] or /brokers/deals/[id] link (a trip, an old
 * booking or an inquiry id) → where it lives now, in the portal the old link
 * was in (`portal`), or null. Null too for a trip or lead the viewer can't
 * open (its page's own check): to a broker, anyone else's is "not found", so
 * an old link never names another trip. An old inquiry opens the trip it
 * became when the viewer may open that, else the lead; and the trip when
 * only the trip is theirs.
 */
export async function resolveLegacyAdminLink(
  id: string,
  portal: StaffPortal = "admin"
): Promise<string | null> {
  const user = await assertCan({ trip: ["view"] });
  if (!user.isStaff && !user.isBroker) throw new AccessDenied();
  const found = await resolveLegacyId(db, id);
  if (!found) return null;
  const trips = tripsBaseFor(user, portal);
  const notFound = (error: unknown): null => {
    if (error instanceof AccessDenied && error.status === 404) return null;
    throw error;
  };
  if (found.kind === "inquiry") {
    const lead = await assertInquiryAccess(found.id, "view").then((a) => a.inquiry, notFound);
    if (lead) {
      return lead.convertedTripId
        ? `${trips}/${lead.convertedTripId}`
        : `${trips}/leads/${found.id}`;
    }
  }
  // A trip, or the trip a lead the viewer can't open became (it may be theirs).
  const tripId = found.kind === "trip" ? found.id : await findTripIdByInquiry(db, found.id);
  if (!tripId) return null;
  return assertTripAccess(tripId, "view", portal).then(() => `${trips}/${tripId}`, notFound);
}

const uuid = z.string().guid("That id isn't valid.");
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

/** A guest typed by hand, as far as they're typed. */
const typedContactSchema = z.object({ email: z.string().max(320), phone: z.string().max(60) });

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
  if (!user.isStaff && !user.isBroker) throw new AccessDenied();
  const policy = await getPolicy(db);
  const lens = (request: Parameters<typeof portalCan>[2]) => portalCan(user, portal, request);
  return {
    user,
    policy,
    viewer: {
      userId: user.id,
      basePath: tripsBaseFor(user, portal),
      canAssign: lens({ trip: ["assign"] }),
      canConfirm: lens({ trip: ["confirm"] }),
      canDiscount: lens({ trip: ["discount"] }),
      canSeeEconomics: lens({ trip: ["view-economics"] }),
      canSetOwnerPay: lens({ trip: ["owner-pay"] }),
      // Their own, not the portal's: the guest search answers for who they are.
      ownClientsOnly: !can(user, { customer: ["view-all"] }),
    },
  };
}

/**
 * What the composer needs: raw is { inquiryId?, customerId?, boatId?, date? }
 * from the page's search params; `portal` is the route's (its back arrow,
 * where it saves to, and what it shows). Converting an inquiry needs edit
 * access to it, and starts from what the guest asked for. A broker starts
 * from their own clients only: anyone else's customerId is as if unknown,
 * and their lead for a guest who isn't their client now, or that became a
 * trip they can't open, is refused in plain words. Only the team's composer
 * (the admin portal's) learns the guest's broker.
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
  let source: BookingSource = "PHONE";
  let date: LocalDate | null = input.date ?? null;

  if (input.inquiryId) {
    const { inquiry: row } = await assertInquiryAccess(input.inquiryId, "edit");
    if (row.status === "CONVERTED" && row.convertedTripId === null) {
      throw new AccessDenied(LEAD_BECAME_TEAMS);
    }
    if (!(await reachesCustomer(db, staffActor(user), row.customerId))) {
      throw new AccessDenied(NOT_YOUR_CLIENT);
    }
    inquiry = {
      id: row.id,
      customerId: row.customerId,
      customerName: row.customerName,
      customerEmail: row.customerEmail,
      customerPhone: row.customerPhone,
      source: row.source,
      message: row.message,
      boatName: row.boatName,
      preferredDate: row.preferredDate,
      guestCount: row.guestCount,
      budgetCents: row.budgetCents,
      regionId: row.regionId,
      durationHours: row.durationHours,
      convertedTripId: row.convertedTripId,
      assignee:
        row.staffUserId &&
        row.staffName &&
        (await keepsLeadTrip(db, row.customerId, row.staffUserId))
          ? { userId: row.staffUserId, name: row.staffName }
          : null,
    };
    customer = {
      id: row.customerId,
      name: row.customerName,
      email: row.customerEmail,
      phone: row.customerPhone,
      canText: Boolean(row.customerPhone) && row.customerCanText,
    };
    inquiryBoatId = row.boatId;
    guestCount = row.guestCount;
    occasion = row.occasion;
    source = row.source;
    date = date ?? row.preferredDate;
  } else if (input.customerId) {
    const row = await getCustomer(db, input.customerId);
    if (row && (await reachesCustomer(db, staffActor(user), row.id))) customer = optionOf(row);
  }
  // The team's composer names the guest's broker (Assigned to, the commission estimate);
  // a broker's, or an admin's in the broker portal, never does.
  if (customer && viewer.canAssign) {
    customer = {
      ...customer,
      broker: clientBrokerOption(await getClientBroker(db, customer.id)),
    };
  }

  const boatId = input.boatId ?? inquiryBoatId;
  const facts = boatId ? (await getBoatRuleFacts(db, [boatId])).get(boatId) : undefined;
  const timezone = facts?.timezone ?? DEFAULT_TIMEZONE;
  const startsAt = date ? atLocalMinutes(date, DEFAULT_START_MINUTES, timezone) : null;

  const pickers = await loadPickers();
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
      source,
    },
    addOns: pickers.addOns,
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
  source: z.enum(BOOKING_SOURCES).default("PHONE"),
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
  /** A code typed on it, and who it's for: the guest, and who the trip goes to. */
  offerCode: z.string().trim().max(40, "That code isn't valid.").nullish(),
  customerId: uuid.nullish(),
  /** A guest typed by hand, as far as they're typed: they may be on file already. */
  contact: typedContactSchema.nullish(),
  staffUserId: uuid.nullish(),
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
 * warnings. Hard ones mean the trip can't be saved as it is. A code
 * (offerCode) is checked without taking a use of it, and answered in `offer`:
 * the lines are the price without it when it doesn't work.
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
  const serviceFeeBps = isMarketplace(input.source)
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

  const charterCents = sumCents(priced.map((b) => (b.charter ? amount(b.charter) : 0)));
  const code = input.offerCode ? cleanOfferCode(input.offerCode) : null;
  // The guest the save will put on the trip, so the code answers here as it will there. A broker's
  // own client only (reachesCustomer): for anyone else it answers as for a new guest.
  const typed = code && !input.customerId ? await typedGuest(input.contact) : null;
  const guestId = code ? (input.customerId ?? typed?.customer.id ?? null) : null;
  const customerId =
    guestId && (await reachesCustomer(db, staffActor(user), guestId)) ? guestId : null;
  const checked = code
    ? await checkOffer(db, {
        code,
        charterCents: priced.length > 0 ? charterCents : null,
        guest: { customerId, joins: typed?.joins },
        trip: {
          id: null,
          source: input.source,
          staffUserId: viewer.canAssign ? (input.staffUserId ?? user.id) : user.id,
        },
        now,
      })
    : null;
  let offer: QuotedOffer | null = null;
  if (code && checked) {
    offer = checked.ok
      ? {
          ok: true,
          code: checked.terms.code,
          savesCents: offerCents(checked.terms, charterCents),
          note: checked.note,
        }
      : { ok: false, code, reason: checked.reason, message: checked.message };
  }

  let lines: ReturnType<typeof draftLines> = [];
  try {
    lines = draftLines({
      boats: priced,
      addOns,
      offer: checked?.ok ? checked.terms : null,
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
    offer,
    offerOpenTo: checked?.ok ? checked.openTo : null,
    warnings,
  };
}

const optionOf = (c: CustomerRow): CustomerOption => ({
  id: c.id,
  name: c.name,
  email: c.email,
  phone: c.phone,
  canText: canTextGuest(c),
});

/**
 * The guest on file a typed email and phone already are, matched as the save matches them. Found
 * by the phone, they have no email yet: the save gives them the one typed, and the mailing list's
 * record of it, if there is one, becomes theirs (`joins`, joinListRecord).
 */
async function typedGuest(typed: { email: string; phone: string } | null | undefined) {
  if (!typed) return null;
  const contact = cleanContact({ name: "", ...typed, source: "staff" });
  const match = await matchCustomer(db, contact);
  if (!match) return null;
  const onList =
    match.matchedBy === "PHONE" && contact.email
      ? await findCustomerByEmail(db, contact.email)
      : null;
  return { ...match, joins: onList?.id };
}

/**
 * Who on file a guest typed into the composer already is, for "Use that person": the one the save
 * would put on the trip. A broker hears of their own clients only; the save refuses them anyone
 * else's. The team learns whose client they are, and whether they're only on the mailing list.
 */
export async function findTypedGuest(raw: unknown): Promise<TypedGuest | null> {
  const user = await assertCan({ customer: ["view"] });
  const match = await typedGuest(parseOrThrow(typedContactSchema, raw));
  if (!match) return null;
  const { id } = match.customer;
  if (!(await reachesCustomer(db, staffActor(user), id))) return null;
  const by = match.matchedBy === "EMAIL" ? "email" : "phone";
  const guest = optionOf(match.customer);
  if (!can(user, { customer: ["view-all"] })) return { by, guest };
  const broker = clientBrokerOption(await getClientBroker(db, id));
  return { by, guest: { ...guest, broker, listOnly: await isListOnlyCustomer(db, id) } };
}

/**
 * A code typed in the trip page's price editor, checked against the charter
 * on screen before it's saved: its terms for the live total, or why it
 * doesn't work here. Takes no use of it: priceTrip claims it. The code the
 * trip already has is never checked again.
 */
export async function checkTripOffer(raw: unknown): Promise<TripOfferCheck> {
  const input = parseOrThrow(checkTripOfferSchema, raw);
  await assertTripAccess(input.tripId, "price");
  const trip = await getTrip(db, input.tripId);
  if (!trip) throw new AccessDenied("That trip doesn't exist.", 404);
  const own = trip.offerId ? await getTripOfferTerms(db, trip.id) : null;
  if (own && own.code === cleanOfferCode(input.code)) {
    return { ok: true, terms: own, openTo: null, note: null };
  }
  const check = await checkOffer(db, {
    code: input.code,
    charterCents: input.charterCents,
    guest: { customerId: trip.customerId },
    trip: { id: trip.id, source: trip.source, staffUserId: trip.staffUserId },
    now: new Date(),
  });
  return check.ok
    ? { ok: true, terms: check.terms, openTo: check.openTo, note: check.note }
    : { ok: false, reason: check.reason, message: check.message };
}

// ---------------------------------------------------------------------------
// Writes: access, validate, one use case
// ---------------------------------------------------------------------------

export async function createTrip(
  raw: unknown
): Promise<{ tripId: string; number: number; warnings: RuleViolation[] }> {
  const input = parseOrThrow(createTripSchema, raw);
  const user = await assertCan({ trip: ["create"] });
  return ownTripsOnly(seesAllTrips(user), () =>
    runUseCase(tripUseCases.createTrip, input, staffActor(user))
  );
}

export async function priceTrip(raw: unknown): Promise<{
  totalCents: number;
  balanceCents: number;
  refundDueCents: number;
  warnings: RuleViolation[];
}> {
  const input = parseOrThrow(priceTripSchema, raw);
  const { user } = await assertTripAccess(input.tripId, "price");
  return ownTripsOnly(seesAllTrips(user), () =>
    runUseCase(tripUseCases.priceTrip, input, staffActor(user))
  );
}

/** The trip's code by itself, for the price editor when nothing else on it changed. */
export async function changeTripCode(raw: unknown): Promise<void> {
  const input = parseOrThrow(changeTripCodeSchema, raw);
  const { user } = await assertTripAccess(input.tripId, "price");
  await runUseCase(tripUseCases.changeTripCode, input, staffActor(user));
}

/** Whether this user sees every trip, so may read other trips' numbers (hide-trip-refs). */
function seesAllTrips(user: SessionUser): boolean {
  return can(user, { trip: ["view-all"] });
}

export async function updateTripDetails(raw: unknown): Promise<{ backToReserved: boolean }> {
  const input = parseOrThrow(updateTripDetailsSchema, raw);
  const { user } = await assertTripAccess(input.tripId, "draft");
  return ownTripsOnly(seesAllTrips(user), () =>
    runUseCase(tripUseCases.updateTripDetails, input, staffActor(user))
  );
}

export async function addTripBoat(raw: unknown): Promise<{ tripBoatId: string }> {
  const input = parseOrThrow(addTripBoatSchema, raw);
  const { user } = await assertTripAccess(input.tripId, "draft");
  return ownTripsOnly(seesAllTrips(user), () =>
    runUseCase(tripUseCases.addTripBoat, input, staffActor(user))
  );
}

export async function swapTripBoat(raw: unknown): Promise<void> {
  const input = parseOrThrow(swapTripBoatSchema, raw);
  const { user } = await assertTripBoatAccess(input.tripBoatId, "draft");
  await ownTripsOnly(seesAllTrips(user), () =>
    runUseCase(tripUseCases.swapTripBoat, input, staffActor(user))
  );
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
  const sent = await ownTripsOnly(seesAllTrips(user), () =>
    runUseCase(tripUseCases.sendQuote, input, staffActor(user))
  );
  // Brokers read "the owner" (5.1): the toast names who was asked.
  if (sent.askedOwners.length === 0 || can(user, { trip: ["view-all"] })) return sent;
  return { ...sent, askedOwners: [HIDDEN_OWNER] };
}

export async function extendQuoteHold(raw: unknown): Promise<{ expiresAt: Date }> {
  const input = parseOrThrow(extendQuoteHoldSchema, raw);
  const { user } = await assertTripAccess(input.tripId, "send");
  return ownTripsOnly(seesAllTrips(user), () =>
    runUseCase(tripUseCases.extendQuoteHold, input, staffActor(user))
  );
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

/** `note`: the trip's code is past its limit now (never a refusal), or null. */
export async function reopenTrip(id: string): Promise<{ note: string | null }> {
  const { tripId } = parseOrThrow(tripIdSchema, { tripId: id });
  const { user } = await assertTripAccess(tripId, "edit");
  return runUseCase(tripUseCases.reopenTrip, { tripId }, staffActor(user));
}

export async function markNoShow(id: string): Promise<void> {
  const { tripId } = parseOrThrow(tripIdSchema, { tripId: id });
  const { user } = await assertTripAccess(tripId, "edit");
  await runUseCase(tripUseCases.markNoShow, { tripId }, staffActor(user));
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
