import "server-only";

/**
 * Booking Expense Line Service
 * Manages typed expense breakdown per booking; aggregates ALL lines (owner
 * payout + fuel/crew/dockage/…) into booking_ops.expense_cents, so ops
 * revenue = GMV − every cost, not just the owner's cut.
 */

import { db, withSavepoint, withTransaction } from "@/database/db";
import {
  bookingExpenseLines,
  bookings,
  boatPricingTiers,
  bookingOps,
} from "@/database/schema";
import { and, asc, eq } from "drizzle-orm";
import { bookingOpsService } from "@/features/bookings/services/booking-ops.service";
import type {
  BookingExpenseLine,
  BookingExpenseLineInput,
} from "@/features/bookings/booking-expense.types";

function mapRow(row: typeof bookingExpenseLines.$inferSelect): BookingExpenseLine {
  return {
    id: row.id,
    bookingId: row.bookingId,
    category: row.category,
    amountCents: row.amountCents,
    label: row.label,
    sortOrder: row.sortOrder,
    source: row.source,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export const bookingExpenseLineService = {
  async getLines(bookingId: string): Promise<BookingExpenseLine[]> {
    const rows = await db
      .select()
      .from(bookingExpenseLines)
      .where(eq(bookingExpenseLines.bookingId, bookingId))
      .orderBy(asc(bookingExpenseLines.sortOrder), asc(bookingExpenseLines.createdAt));

    if (rows.length > 0) {
      return rows.map(mapRow);
    }

    const [opsRow] = await db
      .select({ expenseCents: bookingOps.expenseCents })
      .from(bookingOps)
      .where(eq(bookingOps.bookingId, bookingId))
      .limit(1);

    // Legacy seed: bookings from before line tracking carry only the manual
    // ops figure, which historically meant the owner payout.
    if (opsRow?.expenseCents != null) {
      return [
        {
          id: null,
          bookingId,
          category: "OWNER_PAYOUT",
          amountCents: opsRow.expenseCents,
          label: null,
          sortOrder: 0,
          source: "MANUAL",
          isSynthetic: true,
        },
      ];
    }

    return [];
  },

  async getDefaultsForBooking(bookingId: string): Promise<BookingExpenseLineInput[]> {
    const [booking] = await db
      .select({ pricingTierId: bookings.pricingTierId })
      .from(bookings)
      .where(eq(bookings.id, bookingId))
      .limit(1);

    if (!booking?.pricingTierId) {
      return [];
    }

    const [tier] = await db
      .select({ ownerPayoutCents: boatPricingTiers.ownerPayoutCents })
      .from(boatPricingTiers)
      .where(eq(boatPricingTiers.id, booking.pricingTierId))
      .limit(1);

    if (tier?.ownerPayoutCents == null) {
      return [];
    }

    return [
      {
        category: "OWNER_PAYOUT",
        amountCents: tier.ownerPayoutCents,
        label: null,
        sortOrder: 0,
        source: "BOAT_DEFAULT",
      },
    ];
  },

  /**
   * Locks the owner's rate onto a charter as it's booked: with no owner
   * payout yet, its trip length's rate (boat_pricing_tier.owner_payout_cents)
   * becomes the OWNER_PAYOUT line, so a later rate change doesn't touch it.
   * Skipped when the trip isn't that length (a custom or multi-day quote);
   * the team enters those by hand. Never throws: the booking comes first
   * (inside a transaction, a failure undoes only this step).
   */
  async lockOwnerPayout(bookingId: string): Promise<void> {
    try {
      await withSavepoint(() => this.lockOwnerPayoutNow(bookingId));
    } catch (error) {
      console.error(`[Expenses] Couldn't lock the owner payout on ${bookingId}:`, error);
    }
  },

  /** lockOwnerPayout's work, which may throw. */
  async lockOwnerPayoutNow(bookingId: string): Promise<void> {
    const [booking] = await db
      .select({
        startsAt: bookings.startDateTime,
        endsAt: bookings.endDateTime,
        tierHours: boatPricingTiers.hours,
        ownerRateCents: boatPricingTiers.ownerPayoutCents,
      })
      .from(bookings)
      .innerJoin(boatPricingTiers, eq(boatPricingTiers.id, bookings.pricingTierId))
      .where(eq(bookings.id, bookingId))
      .limit(1);
    if (!booking?.startsAt || !booking.endsAt || booking.ownerRateCents == null) return;
    const hours = (booking.endsAt.getTime() - booking.startsAt.getTime()) / 36e5;
    if (Math.abs(hours - booking.tierHours) > 0.25) return;

    const rows = await db
      .select()
      .from(bookingExpenseLines)
      .where(eq(bookingExpenseLines.bookingId, bookingId))
      .orderBy(asc(bookingExpenseLines.sortOrder), asc(bookingExpenseLines.createdAt));
    if (rows.some((r) => r.category === "OWNER_PAYOUT")) return;
    await this.saveLines(bookingId, [
      {
        category: "OWNER_PAYOUT",
        amountCents: Number(booking.ownerRateCents),
        label: null,
        sortOrder: 0,
        source: "BOAT_DEFAULT",
      },
      ...rows.map((r, i) => ({
        category: r.category,
        amountCents: r.amountCents,
        label: r.label,
        sortOrder: i + 1,
        source: r.source,
      })),
    ]);
  },

  /**
   * The charter moved to another boat: an owner payout that came from the
   * old boat's rate (BOAT_DEFAULT) goes, and the new boat's rate is locked
   * in its place when it has one for this trip length. One the team typed
   * stays as they set it.
   */
  async relockOwnerPayoutForNewBoat(bookingId: string): Promise<void> {
    await withTransaction(async () => {
      const rows = await db
        .select()
        .from(bookingExpenseLines)
        .where(eq(bookingExpenseLines.bookingId, bookingId))
        .orderBy(asc(bookingExpenseLines.sortOrder), asc(bookingExpenseLines.createdAt));
      const stale = (r: (typeof rows)[number]) =>
        r.category === "OWNER_PAYOUT" && r.source === "BOAT_DEFAULT";
      if (!rows.some(stale)) return;
      await this.saveLines(
        bookingId,
        rows
          .filter((r) => !stale(r))
          .map((r, i) => ({
            category: r.category,
            amountCents: r.amountCents,
            label: r.label,
            sortOrder: i,
            source: r.source,
          }))
      );
      await this.lockOwnerPayout(bookingId);
    });
  },

  /** Replaces the booking's lines, and its expense total with them (one transaction). */
  async saveLines(
    bookingId: string,
    lines: BookingExpenseLineInput[]
  ): Promise<BookingExpenseLine[]> {
    const now = new Date();
    // Every category counts against revenue — owner payout, fuel, crew,
    // dockage alike. REV on the board means "GMV minus all costs".
    const expenseTotal = lines.reduce((sum, line) => sum + line.amountCents, 0);

    return withTransaction(async () => {
      // Owner-payout lines keep their updated_at unless the owner's pay
      // changes, so it says when the pay was last set; editing fuel or crew
      // doesn't count (the payout run reads it).
      const ownerBefore = await db
        .select({ amountCents: bookingExpenseLines.amountCents, updatedAt: bookingExpenseLines.updatedAt })
        .from(bookingExpenseLines)
        .where(and(eq(bookingExpenseLines.bookingId, bookingId), eq(bookingExpenseLines.category, "OWNER_PAYOUT")));
      const ownerTotal = (rows: { amountCents: number }[]) => rows.reduce((sum, r) => sum + Number(r.amountCents), 0);
      const ownerUnchanged =
        ownerBefore.length > 0 &&
        ownerTotal(ownerBefore) === ownerTotal(lines.filter((l) => l.category === "OWNER_PAYOUT"));
      const ownerStamp = ownerUnchanged
        ? new Date(Math.max(...ownerBefore.map((r) => r.updatedAt.getTime())))
        : now;

      await db
        .delete(bookingExpenseLines)
        .where(eq(bookingExpenseLines.bookingId, bookingId));

      let savedLines: BookingExpenseLine[] = [];
      if (lines.length > 0) {
        const inserted = await db
          .insert(bookingExpenseLines)
          .values(
            lines.map((line, index) => ({
              bookingId,
              category: line.category,
              amountCents: line.amountCents,
              label: line.label ?? null,
              sortOrder: line.sortOrder ?? index,
              source: line.source ?? "MANUAL",
              createdAt: now,
              updatedAt: line.category === "OWNER_PAYOUT" ? ownerStamp : now,
            }))
          )
          .returning();
        savedLines = inserted.map(mapRow);
      }

      await bookingOpsService.upsert(bookingId, {
        expenseCents: expenseTotal > 0 ? expenseTotal : null,
      });

      return savedLines;
    });
  },
};
