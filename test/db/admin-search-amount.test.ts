import { asc, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { tripLines, trips } from "@/database/schema";
import { fulfillCheckoutFlow } from "@/features/payments/use-cases/fulfill-checkout.flow";
import { recordManualPayment } from "@/features/payments/use-cases/record-manual-payment";
import { loadTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import { depositCents, formatCents, tripTotalCents } from "@/shared/money";
import {
  DEPOSIT_CENTS,
  makeBoat,
  makeGuest,
  makeQuotedTrip,
  makeStaff,
  openCheckout,
  payCheckoutSession,
  refigure,
  TOTAL_CENTS,
  unique,
} from "./setup";

/**
 * Search by amount (PORTALS 3.3, wave 5): an amount typed into the admin
 * search finds the trip it belongs to however old the trip is. It used to
 * read only the 400 trips changed most recently in the last 365 days.
 */

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));

vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  return {
    assertCan: async () => {
      if (!session.user) throw new Error("Not signed in");
      return session.user;
    },
    // The search asks each kind of hit on its own (searchScopesFor).
    can: (user: SessionUser, request: Parameters<typeof rolesCan>[1]) =>
      rolesCan(user.roles, request),
  };
});

const { searchAdmin } = await import("@/features/admin/admin-search.data");

let staff: StaffActor;
beforeAll(async () => {
  const made = await makeStaff();
  staff = made.actor;
  session.user = {
    id: made.userId,
    email: made.email,
    name: "Staff",
    firstName: null,
    lastName: null,
    profileImage: null,
    phoneNumber: null,
    phoneVerified: false,
    emailVerified: true,
    roles: ["admin"],
    isStaff: true,
    isAdmin: true,
    isSuperAdmin: false,
    isBroker: false,
    isOwner: false,
    isCaptain: false,
    isCrew: false,
  };
});

describe("search by amount", () => {
  it("finds a trip last changed three years ago by its deposit and its total", async () => {
    const { boatId } = await makeBoat();
    const { tripId } = await makeQuotedTrip(staff, boatId);
    // A total no other fixture trip has, and a last change long before the old 365-day window.
    const bump = (Date.now() % 90_000) + 1;
    await inTransaction(async (tx) => {
      const [line] = await tx
        .select({ id: tripLines.id, quantity: tripLines.quantity, unitCents: tripLines.unitCents })
        .from(tripLines)
        .where(eq(tripLines.tripId, tripId))
        .orderBy(asc(tripLines.sortOrder))
        .limit(1);
      await tx
        .update(tripLines)
        .set({
          unitCents: line.unitCents + bump,
          amountCents: line.quantity * (line.unitCents + bump),
        })
        .where(eq(tripLines.id, line.id));
      await tx
        .update(trips)
        .set({ updatedAt: sql`now() - interval '3 years'` })
        .where(eq(trips.id, tripId));
    });
    await refigure(tripId);
    const facts = (await loadTripMoneyFacts(db, [tripId])).get(tripId);
    if (!facts) throw new Error("The trip's money facts are missing");
    const total = tripTotalCents(facts.lines);
    const deposit = depositCents(total, facts.schedule.depositBps);

    const byDeposit = await searchAdmin(formatCents(deposit));
    expect(byDeposit.find((h) => h.kind === "trip" && h.id === tripId)).toMatchObject({
      match: "amount",
    });

    const byTotal = await searchAdmin(formatCents(total));
    const hit = byTotal.find((h) => h.kind === "trip" && h.id === tripId);
    expect(hit?.match).toBe("amount");
  });

  it("says a balance is clearing while a bank payment that covers it is on its way", async () => {
    const { boatId } = await makeBoat();
    const { tripId } = await makeQuotedTrip(staff, boatId);
    // Reserved by Zelle on more than the deposit, which leaves a balance no other fixture trip owes.
    const paid = DEPOSIT_CENTS + (Date.now() % 40_000) + 1;
    const balance = TOTAL_CENTS - paid;
    await runUseCase(
      recordManualPayment,
      {
        tripId,
        amountCents: paid,
        method: "ZELLE",
        receivedAt: new Date(),
        idempotencyKey: unique("zelle"),
      },
      staff
    );
    // The hit's first words say which of the trip's amounts was typed.
    const amountWords = async () => {
      const hits = await searchAdmin(formatCents(balance));
      const found = hits.find((h) => h.kind === "trip" && h.id === tripId);
      expect(found).toMatchObject({ match: "amount" });
      return found?.subtitle?.split(" · ")[0];
    };
    expect(await amountWords()).toBe(`Balance ${formatCents(balance)}`);

    // The guest pays the rest by bank debit: submitted, and clearing for a few days.
    const { sessionId } = await openCheckout(tripId, (await makeGuest()).actor, "BALANCE");
    payCheckoutSession(sessionId, { bankDebit: "clearing" });
    expect(await fulfillCheckoutFlow(sessionId, "webhook")).toMatchObject({
      kind: "recorded",
      reserve: "clearing",
    });
    // Still owed, so still found by its balance, but the trip isn't waiting for this money.
    expect(await amountWords()).toBe(`Balance clearing ${formatCents(balance)}`);

    // Staff then take most of it by Zelle (KOS-1054). The amount is no longer what the trip
    // owes, only what the bank payment is for, and that payment hasn't landed: not "Paid".
    await runUseCase(
      recordManualPayment,
      {
        tripId,
        amountCents: balance - 5_000,
        method: "ZELLE",
        receivedAt: new Date(),
        idempotencyKey: unique("zelle"),
        acknowledgeWarnings: true,
      },
      staff
    );
    expect(await amountWords()).toBe(`Payment clearing ${formatCents(balance)}`);
  });
});
