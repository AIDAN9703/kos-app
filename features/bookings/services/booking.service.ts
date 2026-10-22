import "server-only";

/**
 * Booking queries. Server-only and not access-checked: pages, routes and
 * actions go through the data layer (deal.data.ts, proposal.data.ts,
 * booking-request.data.ts), which checks who's asking first.
 *
 * - Multi-step writes run in one transaction (withTransaction): they land
 *   together or not at all.
 * - Delegates to the pricing, status and events services, and to payments
 *   (features/payments).
 * - All money is in CENTS.
 */

import { randomUUID } from "crypto";

import { db, withTransaction } from "@/database/db";
import { bookings, boats, users, bookingPricing, bookingGroups, bookingStatusHistory, legacyPayments as payments, bookingOps, boatPricingTiers } from "@/database/schema";
import {
  and,
  count,
  eq,
  ne,
  desc,
  or,
  ilike,
  isNull,
  isNotNull,
  sql,
  gte,
  lte,
  lt,
  asc,
  aliasedTable,
  inArray,
} from "drizzle-orm";

import {
  type BookingFilterInput,
  type CreateBookingsInput,
  INQUIRY_GROUP_TYPES,
} from "@/features/bookings/booking.validation";
import {
  type BookingSingleFieldUpdate,
  auditSnapshotForBookingField,
  bookingRowPatchFromSingleFieldUpdate,
} from "@/features/bookings/booking-single-field-update";
import { type PaginatedBookingsResponse, type BookingListItem, type BookingDetails, type BookingAddOn, type CalendarBooking } from "@/features/bookings/booking.types";
import { type Booking, type BookingSource, type BookingType, type NewBooking } from "@/database/types";
import {
  calculateBookingPriceCents,
  serviceFeeFromSnapshot,
  type ServiceFee,
} from "@/shared/lib/utils/pricing-utils";
import { dollarsToCents } from "@/shared/lib/utils/money-utils";
import { calculateEndDateTime } from "@/shared/lib/utils/date-helpers";
import { computePaymentDisplayStatus } from "@/shared/lib/utils/payment-display";
import { effectiveTotalCents } from "@/features/bookings/lib/booking-money";
import { resolveAdminListPagination } from "@/shared/admin/list-pagination";
import { bookingGroupService } from "@/features/booking-groups/booking-group.service";
import { bookingPricingService } from "@/features/bookings/services/booking-pricing.service";
import { bookingStatusService } from "@/features/bookings/services/booking-status.service";
import { bookingEventsService } from "@/features/bookings/services/booking-events.service";
import { bookingExpenseLineService } from "@/features/bookings/services/booking-expense-line.service";
import { reclaimFromPreviousOwners } from "@/features/owner-accounts/owner-payouts.service";
import { netPaidCents, netPaidCentsSql, paymentService } from "@/features/payments/payment.service";
import { BOOKING_EVENT_TYPES } from "@/features/bookings/booking-events.constants";
import { fetchBoatAndTier, fetchBoatsAndTiersBulk } from "@/features/bookings/services/booking-helpers";
import { getAppSettings } from "@/features/app-settings/app-settings.service";
import {
  availabilityService,
  isOverlapConstraintError,
  SlotUnavailableError,
} from "@/features/availability/services/availability.service";
import { UserFacingError } from "@/shared/lib/errors";

/**
 * Stage rule shared by the list filter and the type-count strip: an
 * inquiry-family row is "priced past inquiry" (displays as BOOKING) once its
 * status moved beyond the lead stage — or it was cancelled with real pricing
 * attached (a dead booking, not a dead lead). SQL twin of getDisplayKind in
 * deal-presentation.tsx; requires booking_pricing to be joined.
 */
function pricedPastInquirySql() {
  return sql`(${bookings.bookingStatus} IN ('PROPOSED', 'BOOKED', 'COMPLETED')
    OR (${bookings.bookingStatus} = 'CANCELLED' AND COALESCE(${bookingPricing.totalAmountCents}, 0) > 0))`;
}

// ============================================================================
// BOOKING SERVICE CLASS
// ============================================================================

/**
 * Availability gate with a message an admin can act on: WHICH boat and WHY,
 * not just "slot unavailable". Wraps assertSlotAvailable (bookings that block
 * the calendar, owner blocks, external calendar events).
 */
async function assertBoatWindowFree(
  boatId: string,
  boatName: string,
  start: Date,
  end: Date,
  excludeBookingId?: string
): Promise<void> {
  try {
    await availabilityService.assertSlotAvailable(boatId, start, end, excludeBookingId);
  } catch (error) {
    if (error instanceof SlotUnavailableError) {
      const why = error.conflicts
        .map((c) => c.reason)
        .filter(Boolean)
        .join("; ");
      throw new UserFacingError(
        `${boatName} isn't available for that window${why ? ` (${why})` : ""}. Pick another time or boat.`,
        409
      );
    }
    throw error;
  }
}

class BookingService {
  // ==========================================================================
  // CREATE OPERATIONS
  // ==========================================================================

  /**
   * Create multiple bookings in a group - unified flow with per-booking customer/dates
   */
  async createBookings(
    input: CreateBookingsInput,
    assignedAdminId?: string | null
  ): Promise<{ bookingIds: string[]; publicToken: string | null; groupId: string | null }> {
    const now = new Date();
    const boatIds = [...new Set(input.bookings.map((b) => b.boatId))];
    const tierIds = input.bookings.map((b) => b.pricingTierId).filter((id): id is string => !!id);
    const { boatsById, tiersById } = await fetchBoatsAndTiersBulk(boatIds, tierIds);

    // Resolve every boat's window and refuse the WHOLE create if any slot is
    // already sold (BOOKED, owner blocks, external calendars). A
    // proposal doesn't block the calendar itself, so this is the only gate
    // between "admin proposes a sold slot" and "customer finds out at Accept".
    // Runs before any write: a mid-party failure would otherwise leave the
    // earlier boats (and the group) created.
    const windows: { startDateTime: Date; endDateTime: Date }[] = [];
    for (const b of input.bookings) {
      const boat = boatsById.get(b.boatId);
      const tier = b.pricingTierId ? tiersById.get(b.pricingTierId) : null;
      if (!boat) throw new Error(`Boat not found: ${b.boatId}`);
      if (b.pricingTierId && (!tier || tier.boatId !== b.boatId)) {
        throw new Error(`Pricing tier not found for this boat: ${b.pricingTierId}`);
      }
      const startDateTime = new Date(b.startDateTime);
      const endDateTime = b.endDateTime
        ? new Date(b.endDateTime)
        : tier
          ? calculateEndDateTime(startDateTime, tier.hours)
          : null;
      if (!endDateTime) throw new UserFacingError("End date & time is required for custom pricing");
      await assertBoatWindowFree(
        boat.id,
        boat.name,
        startDateTime,
        endDateTime,
        input.dealId ?? undefined
      );
      windows.push({ startDateTime, endDateTime });
    }

    let groupId: string | null = null;
    if (input.bookings.length > 1 || input.groupName) {
      const group = await bookingGroupService.create({
        name: input.groupName ?? `Booking Group ${now.toLocaleDateString()}`,
        createdById: assignedAdminId ?? null,
      });
      groupId = group.id;
    }

    const publicToken = crypto.randomUUID();
    const bookingIds: string[] = [];
    let leadBookingType: BookingType | null = null;
    let leadUserId: string | null = null;

    for (let i = 0; i < input.bookings.length; i++) {
      const b = input.bookings[i];
      const boat = boatsById.get(b.boatId);
      const tier = b.pricingTierId ? tiersById.get(b.pricingTierId) : null;

      if (!boat) throw new Error(`Boat not found: ${b.boatId}`);
      if (b.pricingTierId && !tier) throw new Error(`Pricing tier not found: ${b.pricingTierId}`);

      const basePrice = tier ? (b.basePrice ?? tier.price) : b.basePrice;
      if (basePrice == null || basePrice < 0)
        throw new UserFacingError("Base price is required and must be positive");

      const { startDateTime, endDateTime } = windows[i];

      const addOnsForThisBooking = b.addOns ?? [];
      const addOnsTotalDollars = addOnsForThisBooking.reduce(
        (sum, item) => sum + item.unitPrice * item.quantity,
        0
      );
      const addOnsCents = dollarsToCents(addOnsTotalDollars);
      const basePriceCents = dollarsToCents(basePrice);

      const depositDollars =
        b.depositAmount != null && b.depositAmount >= 0
          ? b.depositAmount
          : (boat.depositAmount ?? 0);
      const depositCents = dollarsToCents(depositDollars);

      const addOnsPayload = addOnsForThisBooking.map((item) => ({
        name: item.name,
        description: item.description ?? null,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
        total: item.unitPrice * item.quantity,
      }));

      const tokenForThisBooking = i === 0 ? publicToken : null;
      const publishNow = input.publishNow ?? false;

      // One-table flow: pricing an INQUIRY deal UPGRADES that same row to a
      // PROPOSED — its id, entry type/source, and history stay intact.
      // Extra group sections (and creates without a deal) insert new rows.
      const upgradeDealId = i === 0 ? (input.dealId ?? null) : null;

      const dealFields = {
        userId: b.userId ?? null,
        ownerAccountId: boat.ownerAccountId,
        boatId: boat.id,
        pricingTierId: tier?.id ?? null,
        bookingGroupId: groupId,
        customerName: b.customerName,
        customerEmail: b.customerEmail,
        customerPhone: b.customerPhone ?? null,
        isMultiDay: false,
        startDateTime,
        endDateTime,
        numberOfPassengers: input.numberOfPassengers,
        pickupLocation: input.pickupLocation ?? null,
        dropoffLocation: input.dropoffLocation ?? null,
        adminNotes: input.adminNotes ?? null,
        addOns: addOnsPayload.length > 0 ? addOnsPayload : null,
        assignedAdminId: assignedAdminId ?? null,
        publicToken: tokenForThisBooking,
        publishedAt: publishNow ? now : null,
      };

      let bookingId: string;
      if (upgradeDealId) {
        // Compare-and-swap: only a row still at INQUIRY can be upgraded. Two
        // admins pricing the same lead → second one fails loudly here instead
        // of silently overwriting.
        const [upgraded] = await db
          .update(bookings)
          .set({
            ...dealFields,
            // The inquiry keeps its guest's account unless staff picked one
            // (undefined leaves the column as it is).
            userId: b.userId ?? undefined,
            // crewRequired boats force a captain; otherwise the customer's
            // stored preference survives the upgrade untouched.
            ...(boat.crewRequired ? { needsCaptain: true } : {}),
            updatedAt: now,
          })
          .where(
            and(eq(bookings.id, upgradeDealId), eq(bookings.bookingStatus, "INQUIRY"))
          )
          .returning({ id: bookings.id, bookingType: bookings.bookingType, userId: bookings.userId });
        if (!upgraded) {
          throw new UserFacingError(
            "This deal is no longer at the inquiry stage — it may have just been priced by another admin. Refresh to see the latest."
          );
        }
        await bookingStatusService.transitionStatus({
          bookingId: upgraded.id,
          newStatus: "PROPOSED",
          changedByUserId: assignedAdminId ?? null,
          reason: "Priced into a proposal",
        });
        leadBookingType = upgraded.bookingType;
        leadUserId = upgraded.userId;
        bookingId = upgraded.id;
      } else {
        const [created] = await db
          .insert(bookings)
          .values({
            // Party siblings inherit the lead's type; scratch creates stay
            // EXTERNAL_BOOKING.
            bookingType: leadBookingType ?? "EXTERNAL_BOOKING",
            bookingStatus: "PROPOSED",
            source: "ADMIN" as BookingSource,
            needsCaptain: boat.crewRequired,
            ...dealFields,
            // Party siblings of a priced inquiry join the lead's account.
            userId: b.userId ?? leadUserId,
          })
          .returning({ id: bookings.id });
        await bookingStatusService.createInitialHistory(
          created.id,
          "PROPOSED",
          assignedAdminId,
          "Booking created"
        );
        bookingId = created.id;
      }

      await bookingPricingService.createPricingWithCalculation(bookingId, {
        basePriceCents,
        addOnsCents,
        cleaningFeeCents: dollarsToCents(boat.cleaningFee ?? 0),
        depositAmountCents: depositCents || undefined,
        currency: boat.currency ?? "USD",
      });

      bookingIds.push(bookingId);
    }

    // Only log "published" when the proposal actually went out — saving a
    // proposal without sending must not fabricate a timeline entry.
    if (publicToken && bookingIds.length > 0 && (input.publishNow ?? false)) {
      await bookingEventsService.logProposalPublished({
        bookingId: bookingIds[0],
        actorId: assignedAdminId ?? null,
        publicToken,
        groupId,
        allBookingIds: bookingIds,
      });
    }

    return {
      bookingIds,
      publicToken,
      groupId,
    };
  }

  /**
   * The proposal (one booking or a whole party) with boats and pricing, for the public page
   */
  async getProposalForPublicDisplay(token: string) {
    const rawRows = await this.getProposalBookingsByPublicToken(token);
    // A proposal is only presentable once it's priced against a real boat and
    // trip window — INQUIRY-phase rows can never leak to the public page.
    const proposalBookings = (rawRows ?? []).filter(
      (b): b is typeof b & { boatId: string; startDateTime: Date } =>
        b.boatId != null && b.startDateTime != null
    );
    if (proposalBookings.length === 0) return null;

    const boatIds = [...new Set(proposalBookings.map((b) => b.boatId))];
    const [boatsRows, pricingRows] = await Promise.all([
      db
        .select({
          id: boats.id,
          name: boats.name,
          mainImage: boats.mainImage,
          timezone: boats.timezone,
        })
        .from(boats)
        .where(inArray(boats.id, boatIds)),
      db
        .select()
        .from(bookingPricing)
        .where(
          inArray(
            bookingPricing.bookingId,
            proposalBookings.map((b) => b.id)
          )
        ),
    ]);
    const boatsById = new Map(boatsRows.map((b) => [b.id, b]));
    const pricingByBooking = new Map(pricingRows.map((p) => [p.bookingId, p]));

    const first = proposalBookings[0];
    // Fee-aware: a waived card fee drops out of what the customer owes.
    const totalCents = proposalBookings.reduce((sum, b) => {
      const pr = pricingByBooking.get(b.id);
      return pr ? sum + effectiveTotalCents({
        totalAmountCents: Number(pr.totalAmountCents),
        serviceFeeCents: pr.serviceFeeCents != null ? Number(pr.serviceFeeCents) : null,
        serviceFeeWaived: pr.serviceFeeWaived,
      }) : sum;
    }, 0);

    // Paid so far across the group — drives the public page's state
    // (unpaid → pay buttons, paid → confirmation).
    const paidByBooking = await paymentService.getPaidCentsByBooking(proposalBookings.map((b) => b.id));
    const paidRow = { paid: [...paidByBooking.values()].reduce((sum, cents) => sum + cents, 0) };

    return {
      id: first.id,
      customerName: first.customerName,
      // Freshness stamp for the public page — latest edit across the party.
      updatedAt: proposalBookings.reduce<Date | null>(
        (latest, b) =>
          b.updatedAt && (!latest || b.updatedAt > latest) ? b.updatedAt : latest,
        null
      ),
      startDateTime: first.startDateTime,
      endDateTime: first.endDateTime,
      numberOfPassengers: first.numberOfPassengers,
      pickupLocation: first.pickupLocation,
      dropoffLocation: first.dropoffLocation,
      // Charter times display in the BOAT's local time everywhere.
      timezone: (first.boatId ? boatsById.get(first.boatId)?.timezone : null) ?? null,
      totalPaidCents: Number(paidRow?.paid ?? 0),
      totalAmountCents: totalCents,
      bookings: proposalBookings.map((b) => {
        const boat = boatsById.get(b.boatId);
        const pricing = pricingByBooking.get(b.id);
        const addOns = (b.addOns ?? null) as Array<{
          name: string;
          description?: string | null;
          unitPrice: number;
          quantity: number;
          total: number;
        }> | null;
        const basePriceCents = pricing ? Number(pricing.basePriceCents) : 0;
        const captainFeeCents = pricing ? Number(pricing.captainFeeCents ?? 0) : 0;
        const cleaningFeeCents = pricing ? Number(pricing.cleaningFeeCents ?? 0) : 0;
        const depositCents =
          pricing?.depositAmountCents != null ? Number(pricing.depositAmountCents) : null;
        const serviceFeeCents = pricing ? Number(pricing.serviceFeeCents ?? 0) : 0;
        const totalCents = pricing ? Number(pricing.totalAmountCents) : 0;
        const serviceFeeWaived = Boolean(pricing?.serviceFeeWaived);
        const serviceFee = serviceFeeFromSnapshot(pricing ?? {});
        return {
          id: b.id,
          boatId: b.boatId,
          boatName: boat?.name ?? "Charter",
          boatMainImage: boat?.mainImage ?? null,
          timezone: boat?.timezone ?? null,
          startDateTime: b.startDateTime,
          endDateTime: b.endDateTime,
          basePriceCents,
          captainFeeCents,
          cleaningFeeCents,
          serviceFeeCents,
          serviceFee,
          serviceFeeWaived,
          totalCents,
          depositCents,
          addOns: addOns ?? null,
        };
      }),
    };
  }

  /**
   * The chargeable charter party for a booking: the booking itself plus every
   * group sibling, each with its boat and pricing. Lead booking (the one
   * whose id was passed) comes first. Single bookings return a party of one —
   * checkout treats both identically.
   */
  async getChargeableParty(bookingId: string) {
    const [lead] = await db.select().from(bookings).where(eq(bookings.id, bookingId)).limit(1);
    if (!lead) return null;

    // A boat cancelled out of the party is no longer part of it: it isn't
    // shown, charged or booked (the booking asked for always is).
    const partyRows = lead.bookingGroupId
      ? await db
          .select()
          .from(bookings)
          .where(
            and(
              eq(bookings.bookingGroupId, lead.bookingGroupId),
              or(ne(bookings.bookingStatus, "CANCELLED"), eq(bookings.id, bookingId))
            )
          )
          .orderBy(bookings.startDateTime)
      : [lead];

    // Lead first — Stripe metadata and the confirmation email key off it.
    partyRows.sort((a, b) => (a.id === bookingId ? -1 : b.id === bookingId ? 1 : 0));

    const boatIds = [...new Set(partyRows.map((b) => b.boatId).filter((id): id is string => !!id))];
    const [boatsRows, pricingRows] = await Promise.all([
      boatIds.length
        ? db
            .select({
              id: boats.id,
              name: boats.name,
              mainImage: boats.mainImage,
              timezone: boats.timezone,
            })
            .from(boats)
            .where(inArray(boats.id, boatIds))
        : Promise.resolve([]),
      db
        .select()
        .from(bookingPricing)
        .where(
          inArray(
            bookingPricing.bookingId,
            partyRows.map((b) => b.id)
          )
        ),
    ]);
    const boatsById = new Map(boatsRows.map((b) => [b.id, b]));
    const pricingByBooking = new Map(pricingRows.map((p) => [p.bookingId, p]));

    return partyRows.map((b) => ({
      booking: b,
      boat: b.boatId ? (boatsById.get(b.boatId) ?? null) : null,
      pricing: pricingByBooking.get(b.id) ?? null,
    }));
  }

  /**
   * The rows behind a proposal link — single booking or the whole party.
   * Null when the link isn't live (settled deal, or never published).
   */
  async getProposalBookingsByPublicToken(token: string) {
    const [first] = await db
      .select()
      .from(bookings)
      .where(eq(bookings.publicToken, token))
      .limit(1);

    if (!first) return null;
    // PROPOSED = open proposal, BOOKED = deposit or full payment in (or booked
    // by an admin) — the link stays the customer's payment page throughout.
    if (!["PROPOSED", "BOOKED"].includes(first.bookingStatus)) return null;
    // Unsent proposals are private: the token only works once the proposal has
    // actually been published (emailed/SMS'd or link explicitly shared).
    if (!first.publishedAt) return null;

    if (first.bookingGroupId) {
      // Boats cancelled out of the party drop off the guest's page and total.
      const groupBookings = await db
        .select()
        .from(bookings)
        .where(
          and(
            eq(bookings.bookingGroupId, first.bookingGroupId),
            or(ne(bookings.bookingStatus, "CANCELLED"), eq(bookings.id, first.id))
          )
        )
        .orderBy(bookings.startDateTime);
      return groupBookings;
    }

    return [first];
  }

  /**
   * Customer asked for changes from the public proposal page — lands on the
   * deal timeline (loud amber marker) so the admin sees it and edits the trip.
   */
  async requestProposalChanges(
    publicToken: string,
    message: string
  ): Promise<{ bookingId: string; customerName: string }> {
    const proposalBookings = await this.getProposalBookingsByPublicToken(publicToken);
    if (!proposalBookings || proposalBookings.length === 0) {
      throw new UserFacingError("Proposal not found", 404);
    }

    for (const b of proposalBookings) {
      await bookingEventsService.logEvent({
        bookingId: b.id,
        eventType: BOOKING_EVENT_TYPES.CHANGE_REQUESTED,
        actorType: "user",
        channel: "web",
        displayMessage: "Customer requested changes",
        content: message,
      });
    }
    return { bookingId: proposalBookings[0].id, customerName: proposalBookings[0].customerName };
  }

  /**
   * Create an instant booking (payment at checkout)
   */
  async createInstantBooking(input: {
    boatId: string;
    pricingTierId: string | null;
    userId?: string | null;
    customerName: string;
    customerEmail: string;
    customerPhone: string;
    startDateTime: Date;
    endDateTime: Date | null;
    numberOfPassengers: number;
    needsCaptain: boolean;
    stripePaymentIntentId?: string;
    stripeCustomerId?: string;
    stripeCheckoutSessionId?: string;
    /** Priced add-on snapshot (already reflected in pricingOverrideCents total). */
    addOns?: BookingAddOn[];
    /** When provided (e.g. from webhook metadata), use these instead of calculating from boat+tier */
    pricingOverrideCents?: {
      basePriceCents: number;
      cleaningFeeCents: number;
      captainFeeCents: number;
      serviceFeeCents: number;
      totalPriceCents: number;
      depositAmountCents?: number;
      /** The fee the checkout was priced with (snapshot). */
      serviceFee: ServiceFee;
    };
    /**
     * The paid-but-conflicting escape hatch: the customer's money is already
     * captured but the slot is taken, so the booking lands as PROPOSED (which
     * does NOT block the calendar and cannot violate the overlap constraint)
     * flagged for manual resolution — refund, move, or rebook.
     */
    holdForReview?: { reason: string };
  }): Promise<Booking> {
    const { boat, tier } = await fetchBoatAndTier(input.boatId, input.pricingTierId);

    let priceBreakdown: {
      basePriceCents: number;
      captainFeeCents: number;
      cleaningFeeCents: number;
      serviceFeeCents: number;
      totalPriceCents: number;
    };
    let depositAmountCents: number;
    let resolvedEndDateTime: Date | null;
    let serviceFee: ServiceFee;

    if (input.pricingOverrideCents) {
      priceBreakdown = input.pricingOverrideCents;
      depositAmountCents = input.pricingOverrideCents.depositAmountCents ?? 0;
      serviceFee = input.pricingOverrideCents.serviceFee;
      resolvedEndDateTime = input.endDateTime;
    } else {
      if (!tier) throw new Error("pricingTierId or pricingOverrideCents required");
      resolvedEndDateTime =
        input.endDateTime ?? calculateEndDateTime(input.startDateTime, tier.hours);
      serviceFee = (await getAppSettings()).serviceFee;
      priceBreakdown = calculateBookingPriceCents(
        dollarsToCents(tier.price),
        dollarsToCents(boat.cleaningFee ?? 0),
        0,
        0,
        serviceFee
      );
      depositAmountCents = dollarsToCents(boat.depositAmount ?? 0);
    }

    const now = new Date();
    const bookingId = randomUUID();
    const status = input.holdForReview ? "PROPOSED" : "BOOKED";
    const historyReason = input.holdForReview
      ? "Instant booking — PAID but slot conflict, held for manual resolution"
      : "Instant booking - payment received";
    const bookingCurrency = boat.currency ?? "USD";

    // One transaction: the booking, its pricing, its first status and its
    // payment land together or not at all. The checkout session id is unique
    // on the booking, so when the webhook and the success page race, the
    // second insert fails as a whole and the caller finds the first booking.
    const newBooking = await withTransaction(async () => {
      const [created] = await db
      .insert(bookings)
      .values({
        id: bookingId,
        bookingType: "INSTANT_BOOK",
        bookingStatus: status,
        stripeCheckoutSessionId: input.stripeCheckoutSessionId ?? null,
        adminNotes: input.holdForReview
          ? `⚠ OVERLAP — paid instant booking held for manual resolution: ${input.holdForReview.reason}`
          : null,
        source: "WEBSITE" as BookingSource,
        userId: input.userId ?? null,
        ownerAccountId: boat.ownerAccountId,
        boatId: input.boatId,
        pricingTierId: input.pricingTierId ?? null,
        customerName: input.customerName,
        customerEmail: input.customerEmail,
        customerPhone: input.customerPhone,
        isMultiDay: false,
        needsCaptain: input.needsCaptain,
        startDateTime: input.startDateTime,
        endDateTime: resolvedEndDateTime,
        numberOfPassengers: input.numberOfPassengers,
        addOns: input.addOns && input.addOns.length > 0 ? input.addOns : null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
      await db.insert(bookingPricing).values({
        bookingId,
        basePriceCents: priceBreakdown.basePriceCents,
        captainFeeCents: priceBreakdown.captainFeeCents || null,
        cleaningFeeCents: priceBreakdown.cleaningFeeCents || null,
        serviceFeeCents: priceBreakdown.serviceFeeCents,
        serviceFeeBps: serviceFee.bps,
        serviceFeeFixedCents: serviceFee.fixedCents,
        depositAmountCents: depositAmountCents || null,
        totalAmountCents: priceBreakdown.totalPriceCents,
        currency: bookingCurrency,
      });
      await db.insert(bookingStatusHistory).values({
        bookingId,
        fromStatus: null,
        toStatus: status,
        changedByUserId: input.userId ?? null,
        reason: historyReason,
      });
      await db.insert(payments).values({
        payableType: "BOOKING",
        payableId: bookingId,
        paymentType: "FULL_PAYMENT",
        amountCents: priceBreakdown.totalPriceCents,
        currency: bookingCurrency,
        status: "SUCCEEDED",
        paymentMethodType: "STRIPE_CHECKOUT",
        stripePaymentIntentId: input.stripePaymentIntentId ?? null,
        stripeCheckoutSessionId: input.stripeCheckoutSessionId ?? null,
        stripeCustomerId: input.stripeCustomerId ?? null,
        processedAt: now,
      });
      return created;
    });

    await bookingEventsService.logStatusChange({
      bookingId,
      fromStatus: null,
      toStatus: status,
      actorType: input.userId ? "user" : "system",
      actorId: input.userId ?? null,
      reason: historyReason,
    });

    // The owner's rate for this trip length becomes its owner payout.
    if (status === "BOOKED") await bookingExpenseLineService.lockOwnerPayout(bookingId);

    return newBooking;
  }

  // ==========================================================================
  // READ OPERATIONS
  // ==========================================================================

  /**
   * Get paginated and filtered bookings
   * Returns cents-based pricing from booking_pricing table
   */
  async getAllBookings(filters?: BookingFilterInput): Promise<PaginatedBookingsResponse> {
    const { page, limit, offset } = resolveAdminListPagination(filters);

    const whereClause = boardConditions(filters);

    const assignedAdmin = aliasedTable(users, "assignedAdmin");
    const captainUser = aliasedTable(users, "captainUser");

    const selectFields = {
      id: bookings.id,
      bookingType: bookings.bookingType,
      bookingStatus: bookings.bookingStatus,
      confirmedAt: bookings.confirmedAt,
      source: bookings.source,
      paymentStatus: sql<string>`(
        SELECT p.status FROM legacy_payment p 
        WHERE p.payable_type = 'BOOKING' AND p.payable_id = ${bookings.id} AND p.payment_type != 'REFUND'
        ORDER BY p.created_at DESC LIMIT 1
      )`.as("paymentStatus"),
      totalPaidCents: netPaidCentsSql(bookings.id).as("totalPaidCents"),
      hasRefund: sql<boolean>`EXISTS (
        SELECT 1 FROM legacy_payment p
        WHERE p.payable_type = 'BOOKING' AND p.payable_id = ${bookings.id}
          AND (p.status = 'REFUNDED' OR (p.payment_type = 'REFUND' AND p.status = 'SUCCEEDED'))
      )`.as("hasRefund"),
      customerName: bookings.customerName,
      customerEmail: bookings.customerEmail,
      customerPhone: bookings.customerPhone,
      startDateTime: bookings.startDateTime,
      endDateTime: bookings.endDateTime,
      numberOfPassengers: bookings.numberOfPassengers,
      // Pricing from booking_pricing table (in cents)
      totalAmountCents: bookingPricing.totalAmountCents,
      serviceFeeCents: bookingPricing.serviceFeeCents,
      serviceFeeWaived: bookingPricing.serviceFeeWaived,
      serviceFeeBps: bookingPricing.serviceFeeBps,
      serviceFeeFixedCents: bookingPricing.serviceFeeFixedCents,
      currency: bookingPricing.currency,
      // stripePaymentLinkId removed - stored in payments table
      needsCaptain: bookings.needsCaptain,
      createdAt: bookings.createdAt,
      // Lead-phase fields (unified deal hub)
      customerMessage: bookings.customerMessage,
      preferredDate: bookings.preferredDate,
      preferredTimeOfDay: bookings.preferredTimeOfDay,
      destination: bookings.destination,
      requestedDurationDays: bookings.requestedDurationDays,
      budgetCents: bookings.budgetCents,
      estimatedValueCents: bookings.estimatedValueCents,
      smsConsent: bookings.smsConsent,
      firstContactedAt: bookings.firstContactedAt,
      archivedAt: bookings.archivedAt,
      boatId: bookings.boatId,
      pricingTierId: bookings.pricingTierId,
      bookingGroupId: bookings.bookingGroupId,
      bookingGroupName: bookingGroups.name,
      // Party size: how many boats sail under this booking's group (1 = solo).
      bookingGroupSize: sql<number>`CASE WHEN ${bookings.bookingGroupId} IS NOT NULL THEN (SELECT COUNT(*)::int FROM ${bookings} AS party WHERE party.booking_group_id = ${bookings.bookingGroupId}) ELSE NULL END`,
      boatName: boats.name,
      boatCategory: boats.category,
      boatMainImage: boats.mainImage,
      boatTimezone: boats.timezone,
      userId: bookings.userId,
      userFirstName: users.firstName,
      userLastName: users.lastName,
      userEmail: users.email,
      userProfileImage: users.profileImage,
      assignedAdminId: bookings.assignedAdminId,
      assignedAdminFirstName: assignedAdmin.firstName,
      assignedAdminLastName: assignedAdmin.lastName,
      assignedAdminEmail: assignedAdmin.email,
      captainUserId: bookings.captainUserId,
      captainFirstName: captainUser.firstName,
      captainLastName: captainUser.lastName,
      captainEmail: captainUser.email,
      // Ops fields (from booking_ops - Excel workflow tracking)
      opsExpenseCents: bookingOps.expenseCents,
      opsGmvCents: bookingOps.gmvCents,
      // Live, never the stored cache: GMV (override, else the price minus the
      // card fee) minus expenses — so price edits show up immediately.
      opsRevenueCents: sql<number | null>`CASE
        WHEN ${bookingOps.gmvCents} IS NULL AND ${bookingPricing.totalAmountCents} IS NULL THEN NULL
        ELSE COALESCE(${bookingOps.gmvCents}, ${bookingPricing.totalAmountCents} - COALESCE(${bookingPricing.serviceFeeCents}, 0))
          - COALESCE(${bookingOps.expenseCents}, 0)
      END`,
      opsPaidCents: bookingOps.paidCents,
      opsSentToOwnerCents: bookingOps.sentToOwnerCents,
      opsClientPaid: bookingOps.clientPaid,
      opsSourceOverride: bookingOps.sourceOverride,
    };

    const [bookingsData, countResult] = await Promise.all([
      db
        .select(selectFields)
        .from(bookings)
        .leftJoin(bookingPricing, eq(bookings.id, bookingPricing.bookingId))
        .leftJoin(bookingOps, eq(bookings.id, bookingOps.bookingId))
        .leftJoin(boats, eq(bookings.boatId, boats.id))
        .leftJoin(bookingGroups, eq(bookings.bookingGroupId, bookingGroups.id))
        .leftJoin(users, eq(bookings.userId, users.id))
        .leftJoin(assignedAdmin, eq(bookings.assignedAdminId, assignedAdmin.id))
        .leftJoin(captainUser, eq(bookings.captainUserId, captainUser.id))
        .where(whereClause)
        .limit(limit)
        .offset(offset)
        .orderBy(resolveBoardOrder(filters)),
      db
        .select({ value: count() })
        .from(bookings)
        .leftJoin(bookingPricing, eq(bookings.id, bookingPricing.bookingId))
        .leftJoin(boats, eq(bookings.boatId, boats.id))
        .where(whereClause),
    ]);

    const mappedBookings: BookingListItem[] = bookingsData.map((b) => {
      const totalAmountCents = b.totalAmountCents ?? 0;
      const totalPaidCents = Number(b.totalPaidCents) || 0;
      const hasRefund = Boolean(b.hasRefund);
      const latestPaymentStatus = b.paymentStatus ?? null;

      const serviceFeeCents = b.serviceFeeCents != null ? Number(b.serviceFeeCents) : null;
      const serviceFeeWaived = Boolean(b.serviceFeeWaived);
      return {
        ...b,
        totalAmountCents,
        serviceFeeCents,
        serviceFeeWaived,
        totalPaidCents,
        hasRefund,
        currency: b.currency ?? "USD",
        paymentStatus: latestPaymentStatus,
        // "Paid" means the customer paid what they OWE — fee-aware.
        paymentDisplayStatus: computePaymentDisplayStatus({
          totalPaidCents,
          totalAmountCents: effectiveTotalCents({ totalAmountCents, serviceFeeCents, serviceFeeWaived }),
          latestPaymentStatus,
          hasRefund,
        }),
      };
    });

    return {
      bookings: mappedBookings,
      totalCount: countResult[0].value,
      page,
      limit,
      totalPages: Math.ceil(countResult[0].value / limit),
    };
  }

  /**
   * The bookings calendar: deals that start in [from, to), with the board's
   * filters, only the fields a day cell shows. Not paged — the range bounds
   * it (a month); the cap is a safety net.
   */
  async getCalendarBookings(filters: BookingFilterInput, from: Date, to: Date): Promise<CalendarBooking[]> {
    const rows = await db
      .select({
        id: bookings.id,
        bookingType: bookings.bookingType,
        bookingStatus: bookings.bookingStatus,
        customerName: bookings.customerName,
        startDateTime: bookings.startDateTime,
        totalAmountCents: bookingPricing.totalAmountCents,
        boatName: boats.name,
        boatTimezone: boats.timezone,
      })
      .from(bookings)
      .leftJoin(bookingPricing, eq(bookings.id, bookingPricing.bookingId))
      .leftJoin(boats, eq(bookings.boatId, boats.id))
      .where(
        and(
          boardConditions({ ...filters, dateFrom: undefined, dateTo: undefined }),
          gte(bookings.startDateTime, from),
          lt(bookings.startDateTime, to)
        )
      )
      .orderBy(asc(bookings.startDateTime))
      .limit(1000);
    return rows.flatMap((r) => (r.startDateTime ? [{ ...r, startDateTime: r.startDateTime }] : []));
  }

  /**
   * Locks the booking's row until the open transaction ends, so money
   * changes to one booking happen one after another. Call inside withTransaction.
   */
  async lockForUpdate(bookingId: string): Promise<void> {
    await db.select({ id: bookings.id }).from(bookings).where(eq(bookings.id, bookingId)).for("update");
  }

  /**
   * Get single booking by ID with full details
   * Pricing comes from booking_pricing table (in cents)
   */
  async getBookingById(id: string): Promise<BookingDetails | null> {
    const assignedAdmin = aliasedTable(users, "assignedAdmin");
    const captainUser = aliasedTable(users, "captainUser");

    const [booking] = await db
      .select({
        id: bookings.id,
        bookingType: bookings.bookingType,
        bookingStatus: bookings.bookingStatus,
        source: bookings.source,
        userId: bookings.userId,
        boatId: bookings.boatId,
        captainUserId: bookings.captainUserId,
        captainFirstName: captainUser.firstName,
        captainLastName: captainUser.lastName,
        captainEmail: captainUser.email,
        pricingTierId: bookings.pricingTierId,
        customerName: bookings.customerName,
        customerEmail: bookings.customerEmail,
        customerPhone: bookings.customerPhone,
        isMultiDay: bookings.isMultiDay,
        needsCaptain: bookings.needsCaptain,
        startDateTime: bookings.startDateTime,
        endDateTime: bookings.endDateTime,
        numberOfPassengers: bookings.numberOfPassengers,
        addOns: bookings.addOns,
        pickupLocation: bookings.pickupLocation,
        dropoffLocation: bookings.dropoffLocation,
        publicToken: bookings.publicToken,
        publishedAt: bookings.publishedAt,
        confirmedAt: bookings.confirmedAt,
        // Lead-phase fields (unified deal hub)
        customerMessage: bookings.customerMessage,
        preferredDate: bookings.preferredDate,
        preferredTimeOfDay: bookings.preferredTimeOfDay,
        destination: bookings.destination,
        requestedDurationDays: bookings.requestedDurationDays,
        budgetCents: bookings.budgetCents,
        estimatedValueCents: bookings.estimatedValueCents,
        smsConsent: bookings.smsConsent,
        firstContactedAt: bookings.firstContactedAt,
        archivedAt: bookings.archivedAt,
        // stripePaymentLinkId removed - stored in payments table
        // Pricing from booking_pricing (in cents)
        basePriceCents: bookingPricing.basePriceCents,
        captainFeeCents: bookingPricing.captainFeeCents,
        cleaningFeeCents: bookingPricing.cleaningFeeCents,
        serviceFeeCents: bookingPricing.serviceFeeCents,
        serviceFeeWaived: bookingPricing.serviceFeeWaived,
        serviceFeeBps: bookingPricing.serviceFeeBps,
        serviceFeeFixedCents: bookingPricing.serviceFeeFixedCents,
        totalAmountCents: bookingPricing.totalAmountCents,
        depositAmountCents: bookingPricing.depositAmountCents,
        currency: bookingPricing.currency,
        paymentStatus: sql<string>`(
          SELECT p.status FROM legacy_payment p 
          WHERE p.payable_type = 'BOOKING' AND p.payable_id = ${bookings.id} AND p.payment_type != 'REFUND'
          ORDER BY p.created_at DESC LIMIT 1
        )`.as("paymentStatus"),
        paymentMethod: sql<string>`(
          SELECT p.payment_method_type FROM legacy_payment p 
          WHERE p.payable_type = 'BOOKING' AND p.payable_id = ${bookings.id} AND p.payment_type != 'REFUND'
          ORDER BY p.created_at DESC LIMIT 1
        )`.as("paymentMethod"),
        totalPaidCents: netPaidCentsSql(bookings.id).as("totalPaidCents"),
        hasRefund: sql<boolean>`EXISTS (
          SELECT 1 FROM legacy_payment p
          WHERE p.payable_type = 'BOOKING' AND p.payable_id = ${bookings.id}
            AND (p.status = 'REFUNDED' OR (p.payment_type = 'REFUND' AND p.status = 'SUCCEEDED'))
        )`.as("hasRefund"),
        bookingGroupId: bookings.bookingGroupId,
        bookingGroupName: bookingGroups.name,
        assignedAdminId: bookings.assignedAdminId,
        // contactedAt removed - derive from booking_admin_notes
        cancelledAt: bookings.cancelledAt,
        cancellationReason: bookings.cancellationReason,
        createdAt: bookings.createdAt,
        updatedAt: bookings.updatedAt,
        // Boat info
        boatName: boats.name,
        boatCategory: boats.category,
        boatMainImage: boats.mainImage,
        boatCapacity: boats.capacity,
        boatTimezone: boats.timezone,
        // User info
        userFirstName: users.firstName,
        userLastName: users.lastName,
        userEmail: users.email,
        userProfileImage: users.profileImage,
        // Assigned admin info
        assignedAdminFirstName: assignedAdmin.firstName,
        assignedAdminLastName: assignedAdmin.lastName,
        assignedAdminEmail: assignedAdmin.email,
      })
      .from(bookings)
      .leftJoin(bookingPricing, eq(bookings.id, bookingPricing.bookingId))
      .leftJoin(boats, eq(bookings.boatId, boats.id))
      .leftJoin(bookingGroups, eq(bookings.bookingGroupId, bookingGroups.id))
      .leftJoin(users, eq(bookings.userId, users.id))
      .leftJoin(assignedAdmin, eq(bookings.assignedAdminId, assignedAdmin.id))
      .leftJoin(captainUser, eq(bookings.captainUserId, captainUser.id))
      .where(eq(bookings.id, id))
      .limit(1);

    if (!booking) return null;

    const totalAmountCents = booking.totalAmountCents ?? 0;
    const totalPaidCents = Number(booking.totalPaidCents) || 0;
    const hasRefund = Boolean(booking.hasRefund);
    const latestPaymentStatus = booking.paymentStatus ?? null;

    const details: BookingDetails = {
      ...booking,
      addOns: (booking.addOns as BookingAddOn[] | null) ?? null,
      totalAmountCents,
      totalPaidCents,
      hasRefund,
      currency: booking.currency ?? "USD",
      paymentStatus: latestPaymentStatus,
      paymentMethod: booking.paymentMethod ?? null,
      serviceFeeWaived: Boolean(booking.serviceFeeWaived),
      paymentDisplayStatus: computePaymentDisplayStatus({
        totalPaidCents,
        totalAmountCents: effectiveTotalCents({
          totalAmountCents,
          serviceFeeCents: booking.serviceFeeCents != null ? Number(booking.serviceFeeCents) : null,
          serviceFeeWaived: Boolean(booking.serviceFeeWaived),
        }),
        latestPaymentStatus,
        hasRefund,
      }),
    };
    return details;
  }

  // ==========================================================================
  // UPDATE OPERATIONS
  // ==========================================================================

  /**
   * Reprice booking after switching boats (tier affinity + default tier fallback).
   */
  /**
   * "Actually, we want a second boat" — grow an existing booking into a
   * charter party (or grow the party). Creates the group on first use, then
   * inserts a sibling row: same customer snapshot, same trip window by
   * default, its own boat/tier/pricing. The sibling enters as PROPOSED, so the
   * calendar isn't blocked until the customer re-accepts — the lead's one
   * proposal link now shows every boat, and the admin resends it.
   */
  async addBoatToParty(
    bookingId: string,
    input: { boatId: string; pricingTierId: string },
    adminId: string | null
  ): Promise<{ siblingId: string; groupId: string }> {
    const lead = await this.getBookingById(bookingId);
    if (!lead) throw new UserFacingError("Booking not found", 404);
    if (!["PROPOSED", "BOOKED"].includes(lead.bookingStatus)) {
      throw new UserFacingError("Only a priced booking can grow into a charter party");
    }
    if (!lead.startDateTime) throw new UserFacingError("Set the trip dates before adding a boat");
    if (!lead.customerName || !lead.customerEmail) {
      throw new UserFacingError("Add the customer's name and email before adding a boat");
    }

    const { boatsById, tiersById } = await fetchBoatsAndTiersBulk(
      [input.boatId],
      [input.pricingTierId]
    );
    const boat = boatsById.get(input.boatId);
    const tier = tiersById.get(input.pricingTierId);
    if (!boat) throw new UserFacingError("Boat not found", 404);
    if (!tier || tier.boatId !== input.boatId) throw new UserFacingError("Pick a pricing option for this boat");

    // First extra boat creates the container.
    let groupId = lead.bookingGroupId ?? null;
    if (!groupId) {
      const group = await bookingGroupService.create({
        name: `${lead.customerName ?? "Charter"} party`,
        createdById: adminId,
      });
      groupId = group.id;
      await db
        .update(bookings)
        .set({ bookingGroupId: groupId, updatedAt: new Date() })
        .where(eq(bookings.id, bookingId));
    }

    const startDateTime = new Date(lead.startDateTime);
    const endDateTime = lead.endDateTime
      ? new Date(lead.endDateTime)
      : calculateEndDateTime(startDateTime, tier.hours);

    // Same gate as the composer: never grow a party onto a sold slot.
    await assertBoatWindowFree(boat.id, boat.name, startDateTime, endDateTime);

    const [sibling] = await db
      .insert(bookings)
      .values({
        bookingType: lead.bookingType as BookingType,
        bookingStatus: "PROPOSED",
        source: "ADMIN" as BookingSource,
        userId: lead.userId ?? null,
        ownerAccountId: boat.ownerAccountId,
        boatId: boat.id,
        pricingTierId: tier.id,
        bookingGroupId: groupId,
        customerName: lead.customerName,
        customerEmail: lead.customerEmail,
        customerPhone: lead.customerPhone ?? null,
        isMultiDay: false,
        startDateTime,
        endDateTime,
        numberOfPassengers: lead.numberOfPassengers,
        pickupLocation: lead.pickupLocation ?? null,
        dropoffLocation: lead.dropoffLocation ?? null,
        needsCaptain: boat.crewRequired,
        assignedAdminId: lead.assignedAdminId ?? adminId,
        publicToken: null, // the lead's link shows the whole party
        publishedAt: null,
      })
      .returning({ id: bookings.id });

    await bookingStatusService.createInitialHistory(
      sibling.id,
      "PROPOSED",
      adminId,
      "Boat added to charter party"
    );
    await bookingPricingService.createPricingWithCalculation(sibling.id, {
      basePriceCents: dollarsToCents(tier.price),
      addOnsCents: 0,
      cleaningFeeCents: dollarsToCents(boat.cleaningFee ?? 0),
      depositAmountCents: dollarsToCents(boat.depositAmount ?? 0) || undefined,
      currency: boat.currency ?? "USD",
    });
    await bookingEventsService.logEvent({
      bookingId,
      eventType: BOOKING_EVENT_TYPES.UPDATED,
      actorType: "admin",
      actorId: adminId,
      channel: "admin_portal",
      displayMessage: `${boat.name} added to the charter party`,
      metadata: { siblingBookingId: sibling.id, groupId },
    });

    return { siblingId: sibling.id, groupId };
  }

  async applyBoatIdChange(
    bookingId: string,
    newBoatId: string,
    before: BookingDetails
  ): Promise<void> {
    const [boat] = await db
      .select({
        id: boats.id,
        ownerAccountId: boats.ownerAccountId,
        cleaningFee: boats.cleaningFee,
        depositAmount: boats.depositAmount,
        currency: boats.currency,
      })
      .from(boats)
      .where(eq(boats.id, newBoatId))
      .limit(1);

    if (!boat) throw new Error(`Boat not found: ${newBoatId}`);

    let nextTierId: string | null = before.pricingTierId ?? null;
    let basePriceDollars: number;

    let matchedTier: typeof boatPricingTiers.$inferSelect | undefined;
    if (nextTierId) {
      const [t] = await db
        .select()
        .from(boatPricingTiers)
        .where(eq(boatPricingTiers.id, nextTierId))
        .limit(1);
      if (t?.boatId === newBoatId) matchedTier = t;
    }

    if (matchedTier) {
      nextTierId = matchedTier.id;
      basePriceDollars = matchedTier.price;
    } else {
      nextTierId = null;
      const tiersOnBoat = await db
        .select()
        .from(boatPricingTiers)
        .where(and(eq(boatPricingTiers.boatId, newBoatId), eq(boatPricingTiers.isActive, true)));

      const preferred =
        tiersOnBoat.find((t) => t.isDefault) ??
        [...tiersOnBoat].sort((a, b) => a.price - b.price || a.hours - b.hours)[0];

      if (preferred) {
        nextTierId = preferred.id;
        basePriceDollars = preferred.price;
      } else {
        basePriceDollars = (before.basePriceCents ?? 0) / 100;
      }
    }

    const captainFeeDollars = (before.captainFeeCents ?? 0) / 100;
    const cleaningFeeDollars = boat.cleaningFee ?? 0;

    // Add-ons ride along on a swap: their JSON lines stay on the booking, so
    // the new total must keep counting them (it used to silently drop them).
    const addOnsCents = dollarsToCents(
      (before.addOns ?? []).reduce((sum, a) => sum + (Number(a.total) || 0), 0)
    );
    // The customer keeps the fee they were quoted, even on another boat.
    const serviceFee = serviceFeeFromSnapshot(before);
    const breakdown = calculateBookingPriceCents(
      dollarsToCents(basePriceDollars),
      dollarsToCents(cleaningFeeDollars),
      dollarsToCents(captainFeeDollars),
      addOnsCents,
      serviceFee
    );

    // Once the guest has paid, the price and deposit they agreed to stay as
    // they are: a new boat's price could fall below what's paid. The team
    // re-prices on purpose (the price editor checks it), never by a swap.
    const paid = netPaidCents(await paymentService.getBookingPayments(bookingId));

    await withTransaction(async () => {
      // The charter now belongs to the new boat's owner: they're the one paid.
      await db
        .update(bookings)
        .set({
          boatId: newBoatId,
          pricingTierId: nextTierId,
          ownerAccountId: boat.ownerAccountId,
          updatedAt: new Date(),
        })
        .where(eq(bookings.id, bookingId));

      if (paid === 0) {
        await db
          .update(bookingPricing)
          .set({
            basePriceCents: breakdown.basePriceCents,
            cleaningFeeCents: breakdown.cleaningFeeCents || null,
            captainFeeCents: breakdown.captainFeeCents || null,
            serviceFeeCents: breakdown.serviceFeeCents,
            serviceFeeBps: serviceFee.bps,
            serviceFeeFixedCents: serviceFee.fixedCents,
            totalAmountCents: breakdown.totalPriceCents,
            depositAmountCents: dollarsToCents(boat.depositAmount ?? 0) || null,
            currency: boat.currency ?? "USD",
          })
          .where(eq(bookingPricing.bookingId, bookingId));
      }

      // The old boat's owner rate doesn't follow the charter.
      await bookingExpenseLineService.relockOwnerPayoutForNewBoat(bookingId);
    });
    // Anything held for the old owner comes back (Stripe, so once it's saved).
    await reclaimFromPreviousOwners([bookingId]);
  }

  /**
   * Apply a single validated field change (admin one-field-at-a-time editor).
   */
  async applyBookingSingleFieldUpdate(
    id: string,
    update: BookingSingleFieldUpdate,
    actorId: string
  ): Promise<BookingDetails> {
    const current = await this.getBookingById(id);
    if (!current) {
      throw new UserFacingError("Booking not found", 404);
    }

    const previousValue = auditSnapshotForBookingField(update.field, current);

    if (update.field === "boatId") {
      if (update.value === current.boatId) {
        return current;
      }
      await this.applyBoatIdChange(id, update.value, current);
    } else {
      const rowPatch = bookingRowPatchFromSingleFieldUpdate(update);

      // The trip window arrives as an atomic pair (end-after-start already
      // validated in the patch builder). BOOKED holds the
      // calendar, so recheck the new window — friendly refusal instead of a
      // constraint blast.
      if (
        update.field === "tripWindow" &&
        current.bookingStatus === "BOOKED" &&
        current.boatId &&
        rowPatch.startDateTime &&
        rowPatch.endDateTime
      ) {
        await availabilityService.assertSlotAvailable(
          current.boatId,
          rowPatch.startDateTime as Date,
          rowPatch.endDateTime as Date,
          id
        );
      }

      try {
        await db
          .update(bookings)
          .set({ ...rowPatch, updatedAt: new Date() })
          .where(eq(bookings.id, id));
      } catch (error) {
        // Race loser on the no-overlap exclusion constraint.
        if (isOverlapConstraintError(error)) {
          throw new SlotUnavailableError([]);
        }
        throw error;
      }
    }

    const next = await this.getBookingById(id);
    if (!next) {
      throw new Error(`Failed to load booking after update: ${id}`);
    }

    const nextValue = auditSnapshotForBookingField(update.field, next);
    if (JSON.stringify(previousValue) !== JSON.stringify(nextValue)) {
      await bookingEventsService.logBookingUpdated({
        bookingId: id,
        actorId,
        previousState: { [update.field]: previousValue },
        newState: { [update.field]: nextValue },
        changedFields: [update.field],
      });
    }

    return next;
  }

  // ==========================================================================
  // DEAL BOOKKEEPING (small reads and writes behind the deal data layer)
  // ==========================================================================

  /** Who each booking is assigned to — the input to every deal access check. */
  async getAssignments(bookingIds: string[]): Promise<{ id: string; assignedAdminId: string | null }[]> {
    if (bookingIds.length === 0) return [];
    return db
      .select({ id: bookings.id, assignedAdminId: bookings.assignedAdminId })
      .from(bookings)
      .where(inArray(bookings.id, bookingIds));
  }

  /** This booking's charter party: its own id plus every group sibling's. */
  /**
   * The booking and its charter-party siblings. With `active`, a sibling
   * that was cancelled (taken out of the party) is left out; the booking
   * itself always stays.
   */
  async getPartyIds(bookingId: string, options?: { active?: boolean }): Promise<string[]> {
    const [row] = await db
      .select({ id: bookings.id, bookingGroupId: bookings.bookingGroupId })
      .from(bookings)
      .where(eq(bookings.id, bookingId))
      .limit(1);
    if (!row) return [];
    if (!row.bookingGroupId) return [row.id];
    const siblings = await db
      .select({ id: bookings.id, status: bookings.bookingStatus })
      .from(bookings)
      .where(eq(bookings.bookingGroupId, row.bookingGroupId));
    return siblings
      .filter((s) => !options?.active || s.id === bookingId || s.status !== "CANCELLED")
      .map((s) => s.id);
  }

  /**
   * The guest's money across the whole charter party (a single booking is a
   * party of one): what they owe in all, what they've paid net of refunds,
   * and what one checkout session paid. A boat taken out of the party
   * counts only for money it kept.
   */
  async getPartyMoney(
    bookingId: string,
    checkoutSessionId?: string | null
  ): Promise<{ boats: number; totalCents: number; paidCents: number; paidNowCents: number }> {
    const ids = await this.getPartyIds(bookingId);
    const [rows, partyPayments] = await Promise.all([
      db
        .select({
          id: bookings.id,
          status: bookings.bookingStatus,
          totalAmountCents: bookingPricing.totalAmountCents,
          serviceFeeCents: bookingPricing.serviceFeeCents,
          serviceFeeWaived: bookingPricing.serviceFeeWaived,
        })
        .from(bookings)
        .leftJoin(bookingPricing, eq(bookingPricing.bookingId, bookings.id))
        .where(inArray(bookings.id, ids)),
      db
        .select()
        .from(payments)
        .where(and(eq(payments.payableType, "BOOKING"), inArray(payments.payableId, ids))),
    ]);
    const money = { boats: 0, totalCents: 0, paidCents: 0, paidNowCents: 0 };
    for (const row of rows) {
      const own = partyPayments.filter((p) => p.payableId === row.id);
      const paid = netPaidCents(own);
      if (row.status === "CANCELLED" && paid === 0 && row.id !== bookingId) continue;
      money.boats += 1;
      money.totalCents += effectiveTotalCents({
        totalAmountCents: row.totalAmountCents != null ? Number(row.totalAmountCents) : null,
        serviceFeeCents: row.serviceFeeCents != null ? Number(row.serviceFeeCents) : null,
        serviceFeeWaived: row.serviceFeeWaived ?? false,
      });
      money.paidCents += paid;
      if (checkoutSessionId) {
        money.paidNowCents += own
          .filter((p) => p.status === "SUCCEEDED" && p.paymentType !== "REFUND" && p.stripeCheckoutSessionId === checkoutSessionId)
          .reduce((sum, p) => sum + Number(p.amountCents), 0);
      }
    }
    return money;
  }

  /** The pipeline flags the deal actions act on. */
  async getDealState(bookingId: string) {
    const [deal] = await db
      .select({
        id: bookings.id,
        bookingStatus: bookings.bookingStatus,
        firstContactedAt: bookings.firstContactedAt,
        archivedAt: bookings.archivedAt,
      })
      .from(bookings)
      .where(eq(bookings.id, bookingId))
      .limit(1);
    return deal ?? null;
  }

  /** Stamp the deal's first contact. True only for the call that stamped it. */
  async markFirstContacted(bookingId: string): Promise<boolean> {
    const now = new Date();
    const stamped = await db
      .update(bookings)
      .set({ firstContactedAt: now, updatedAt: now })
      .where(and(eq(bookings.id, bookingId), isNull(bookings.firstContactedAt)))
      .returning({ id: bookings.id });
    return stamped.length > 0;
  }

  async setArchived(bookingId: string, archived: boolean): Promise<void> {
    await db
      .update(bookings)
      .set({ archivedAt: archived ? new Date() : null, updatedAt: new Date() })
      .where(eq(bookings.id, bookingId));
  }

  /** What sending or sharing the proposal link needs. */
  async getProposalLinkInfo(bookingId: string) {
    const [row] = await db
      .select({
        id: bookings.id,
        publicToken: bookings.publicToken,
        publishedAt: bookings.publishedAt,
        bookingStatus: bookings.bookingStatus,
        customerName: bookings.customerName,
        customerEmail: bookings.customerEmail,
        customerPhone: bookings.customerPhone,
        smsConsent: bookings.smsConsent,
        bookingGroupId: bookings.bookingGroupId,
        boatName: boats.name,
      })
      .from(bookings)
      .leftJoin(boats, eq(bookings.boatId, boats.id))
      .where(eq(bookings.id, bookingId))
      .limit(1);
    return row ?? null;
  }

  /**
   * Whether the guest agreed to texts (rule 14.1): staff record a yes, a STOP
   * clears it. Not a trip edit, so the proposal's "Updated" date stays.
   */
  async setSmsConsent(bookingId: string, smsConsent: boolean): Promise<void> {
    await db.update(bookings).set({ smsConsent }).where(eq(bookings.id, bookingId));
  }

  /** Publish the proposal link. True only for the call that published it. */
  /** The team confirmed these bookings (a party is confirmed together). */
  async markConfirmed(bookingIds: string[], confirmedByUserId: string): Promise<void> {
    if (bookingIds.length === 0) return;
    const now = new Date();
    await db
      .update(bookings)
      .set({ confirmedAt: now, confirmedByUserId, updatedAt: now })
      .where(and(inArray(bookings.id, bookingIds), isNull(bookings.confirmedAt)));
  }

  async markPublished(bookingId: string): Promise<boolean> {
    const now = new Date();
    const published = await db
      .update(bookings)
      .set({ publishedAt: now, updatedAt: now })
      .where(and(eq(bookings.id, bookingId), isNull(bookings.publishedAt)))
      .returning({ id: bookings.id });
    return published.length > 0;
  }

  /** Undo a first publish when nothing reached the customer. */
  async unpublish(bookingId: string): Promise<void> {
    await db.update(bookings).set({ publishedAt: null, updatedAt: new Date() }).where(eq(bookings.id, bookingId));
  }

  /** The tier and add-ons a re-priced deal is quoted with. */
  async setQuoteSelection(
    bookingId: string,
    selection: { pricingTierId: string | null; addOns: BookingAddOn[] }
  ): Promise<void> {
    await db
      .update(bookings)
      .set({
        pricingTierId: selection.pricingTierId,
        addOns: selection.addOns.length > 0 ? selection.addOns : null,
        updatedAt: new Date(),
      })
      .where(eq(bookings.id, bookingId));
  }

  /** Each booking's total and card fee (party economics). */
  async getPricingTotals(bookingIds: string[]) {
    if (bookingIds.length === 0) return [];
    return db
      .select({
        bookingId: bookingPricing.bookingId,
        totalAmountCents: bookingPricing.totalAmountCents,
        serviceFeeCents: bookingPricing.serviceFeeCents,
      })
      .from(bookingPricing)
      .where(inArray(bookingPricing.bookingId, bookingIds));
  }

  /** A new INQUIRY from a public form (no pricing, no calendar hold). */
  async createInquiry(
    values: Omit<NewBooking, "id" | "bookingStatus" | "createdAt" | "updatedAt">
  ): Promise<{ id: string }> {
    const [deal] = await db
      .insert(bookings)
      .values({ ...values, bookingStatus: "INQUIRY" })
      .returning({ id: bookings.id });
    return deal;
  }

  /**
   * Assign admin to booking (or clear assignment when adminId is null).
   */
  async assignAdmin(
    bookingId: string,
    adminId: string | null,
    performedByUserId: string
  ): Promise<void> {
    const [row] = await db
      .select({ assignedAdminId: bookings.assignedAdminId })
      .from(bookings)
      .where(eq(bookings.id, bookingId))
      .limit(1);
    const previous = row?.assignedAdminId ?? null;
    if (previous === adminId) return;
    await db
      .update(bookings)
      .set({
        assignedAdminId: adminId,
        updatedAt: new Date(),
      })
      .where(eq(bookings.id, bookingId));
    await bookingEventsService.logAssignedAdminChanged({
      bookingId,
      actorId: performedByUserId,
      previousAdminId: previous,
      newAdminId: adminId,
    });
  }

  /**
   * Assign captain to booking (`bookings.captain_user_id`), or clear when null.
   */
  async assignCaptain(
    bookingId: string,
    captainUserId: string | null,
    performedByUserId: string
  ): Promise<void> {
    const [row] = await db
      .select({ captainUserId: bookings.captainUserId })
      .from(bookings)
      .where(eq(bookings.id, bookingId))
      .limit(1);
    const previous = row?.captainUserId ?? null;
    if (previous === captainUserId) return;
    await db
      .update(bookings)
      .set({
        captainUserId,
        updatedAt: new Date(),
      })
      .where(eq(bookings.id, bookingId));
    await bookingEventsService.logAssignedCaptainChanged({
      bookingId,
      actorId: performedByUserId,
      previousCaptainUserId: previous,
      newCaptainUserId: captainUserId,
    });
  }

}

// Export singleton instance
export const bookingService = new BookingService();

/**
 * Board column sort. Default stays newest-created-first; clicking Date or
 * GMV sorts by trip start / effective GMV (ops override, else fee-exclusive
 * quote, else the lead's estimate) with NULLs always last so dateless
 * inquiries don't crowd the top.
 */
function resolveBoardOrder(filters?: BookingFilterInput) {
  const dir = filters?.sortOrder === "asc" ? sql`ASC` : sql`DESC`;
  if (filters?.sortBy === "date") {
    return sql`${bookings.startDateTime} ${dir} NULLS LAST`;
  }
  if (filters?.sortBy === "gmv") {
    return sql`COALESCE(${bookingOps.gmvCents}, ${bookingPricing.totalAmountCents} - COALESCE(${bookingPricing.serviceFeeCents}, 0), ${bookings.estimatedValueCents}, ${bookings.budgetCents}) ${dir} NULLS LAST`;
  }
  return desc(bookings.createdAt);
}

/**
 * The board's filters as one WHERE clause (search, status, payment, type,
 * dates, scope, archive, captain, amount). The list and the calendar both
 * use it, so a filter means the same thing in either view. Expects
 * booking_pricing and boat to be joined.
 */
function boardConditions(filters?: BookingFilterInput) {
  const whereConditions = [];

  if (filters?.search) {
    whereConditions.push(
      or(
        ilike(bookings.customerName || "", `%${filters.search}%`),
        ilike(bookings.customerEmail || "", `%${filters.search}%`),
        ilike(bookings.customerPhone || "", `%${filters.search}%`),
        ilike(boats.name || "", `%${filters.search}%`)
      )
    );
  }

  if (filters?.bookingStatus) {
    whereConditions.push(eq(bookings.bookingStatus, filters.bookingStatus));
  }
  if (filters?.paymentStatus) {
    const ps = filters.paymentStatus;
    // Same rules as the status badge (computePaymentDisplayStatus), on net paid.
    const netPaid = netPaidCentsSql(bookings.id);
    if (ps === "UNPAID") {
      whereConditions.push(
        sql`${netPaid} = 0`,
        sql`NOT EXISTS (
          SELECT 1 FROM legacy_payment p
          WHERE p.payable_type = 'BOOKING' AND p.payable_id = ${bookings.id}
            AND (p.status = 'REFUNDED' OR (p.payment_type = 'REFUND' AND p.status = 'SUCCEEDED'))
        )`
      );
    } else if (ps === "PAID") {
      whereConditions.push(sql`${netPaid} >= ${bookingPricing.totalAmountCents}`);
    } else if (ps === "DEPOSIT_PAID") {
      whereConditions.push(sql`${netPaid} > 0`, sql`${netPaid} < ${bookingPricing.totalAmountCents}`);
    } else if (ps === "REFUNDED") {
      whereConditions.push(
        sql`EXISTS (
          SELECT 1 FROM legacy_payment p
          WHERE p.payable_type = 'BOOKING' AND p.payable_id = ${bookings.id}
            AND (p.status = 'REFUNDED' OR (p.payment_type = 'REFUND' AND p.status = 'SUCCEEDED'))
        )`
      );
    } else if (ps === "FAILED") {
      whereConditions.push(
        sql`EXISTS (
          SELECT 1 FROM legacy_payment p
          WHERE p.payable_type = 'BOOKING' AND p.payable_id = ${bookings.id}
            AND p.status = 'FAILED'
        )`,
        sql`NOT EXISTS (
          SELECT 1 FROM legacy_payment p
          WHERE p.payable_type = 'BOOKING' AND p.payable_id = ${bookings.id}
            AND p.status = 'SUCCEEDED'
        )`
      );
    } else if (ps === "PROCESSING") {
      whereConditions.push(
        sql`EXISTS (
          SELECT 1 FROM legacy_payment p
          WHERE p.payable_type = 'BOOKING' AND p.payable_id = ${bookings.id}
            AND p.status = 'PROCESSING'
        )`
      );
    } else if (ps === "CHARGEBACK") {
      whereConditions.push(
        sql`EXISTS (
          SELECT 1 FROM legacy_payment p
          WHERE p.payable_type = 'BOOKING' AND p.payable_id = ${bookings.id}
            AND p.status = 'CHARGEBACK'
        )`
      );
    }
  }
  if (filters?.bookingType) {
    // "INQUIRY"/"BOOKING" are stage-aware pseudo-types over the inquiry
    // family — same rule as getDisplayKind, so the filter always matches
    // what the row labels say. Raw types filter as themselves.
    if (filters.bookingType === "INQUIRY") {
      whereConditions.push(
        and(
          inArray(bookings.bookingType, [...INQUIRY_GROUP_TYPES]),
          sql`NOT ${pricedPastInquirySql()}`
        )
      );
    } else if (filters.bookingType === "BOOKING") {
      whereConditions.push(
        and(
          inArray(bookings.bookingType, [...INQUIRY_GROUP_TYPES]),
          pricedPastInquirySql()
        )
      );
    } else {
      whereConditions.push(eq(bookings.bookingType, filters.bookingType));
    }
  }
  if (filters?.dateFrom) {
    whereConditions.push(gte(bookings.startDateTime, new Date(filters.dateFrom)));
  }
  if (filters?.dateTo) {
    whereConditions.push(lte(bookings.startDateTime, new Date(filters.dateTo)));
  }
  if (filters?.boatId) {
    whereConditions.push(eq(bookings.boatId, filters.boatId));
  }
  if (filters?.bookingGroupId) {
    whereConditions.push(eq(bookings.bookingGroupId, filters.bookingGroupId));
  }
  if (filters?.customerId) {
    whereConditions.push(eq(bookings.userId, filters.customerId));
  }
  if (filters?.assignedAdminId) {
    whereConditions.push(eq(bookings.assignedAdminId, filters.assignedAdminId));
  }
  if (filters?.unassignedOnly) {
    whereConditions.push(isNull(bookings.assignedAdminId));
  }
  if (filters?.archivedView === true) {
    const archived = or(isNotNull(bookings.archivedAt), eq(bookings.bookingStatus, "CANCELLED"));
    if (archived) whereConditions.push(archived);
  } else if (filters?.archivedView === false) {
    const live = and(isNull(bookings.archivedAt), ne(bookings.bookingStatus, "CANCELLED"));
    if (live) whereConditions.push(live);
  }
  if (filters?.needsCaptain !== undefined) {
    whereConditions.push(eq(bookings.needsCaptain, filters.needsCaptain));
  }
  // Filter by amount (in cents now)
  if (filters?.minAmount) {
    const minCents = filters.minAmount * 100; // Convert dollars to cents for filter
    whereConditions.push(sql`${bookingPricing.totalAmountCents} >= ${minCents}`);
  }
  if (filters?.maxAmount) {
    const maxCents = filters.maxAmount * 100; // Convert dollars to cents for filter
    whereConditions.push(sql`${bookingPricing.totalAmountCents} <= ${maxCents}`);
  }

  return whereConditions.length > 0 ? and(...whereConditions) : undefined;
}
