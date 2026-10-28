import { asc, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { tripLines, trips } from "@/database/schema";
import { tripsThatCanOwe } from "@/features/admin/queries/admin-search.reads";
import { loadTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { inTransaction } from "@/shared/lib/use-case";
import { depositCents, formatCents, tripTotalCents } from "@/shared/money";
import { makeBoat, makeQuotedTrip, makeStaff } from "./setup";

/**
 * Search by amount (PORTALS 3.3, wave 5): an amount typed into the admin
 * search finds the trip it belongs to however old the trip is. It used to
 * read only the 400 trips changed most recently in the last 365 days.
 */

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));

vi.mock("@/shared/lib/utils/auth-utils", () => ({
  assertCan: async () => {
    if (!session.user) throw new Error("Not signed in");
    return session.user;
  },
}));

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
    twoFactorEnabled: false,
    roles: ["admin"],
    isAdmin: true,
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
        .set({ unitCents: line.unitCents + bump, amountCents: line.quantity * (line.unitCents + bump) })
        .where(eq(tripLines.id, line.id));
      await tx
        .update(trips)
        .set({ updatedAt: sql`now() - interval '3 years'` })
        .where(eq(trips.id, tripId));
    });
    const facts = (await loadTripMoneyFacts(db, [tripId])).get(tripId);
    if (!facts) throw new Error("The trip's money facts are missing");
    const total = tripTotalCents(facts.lines);
    const deposit = depositCents(total, facts.schedule.depositBps);

    const byDeposit = await searchAdmin(formatCents(deposit));
    expect(byDeposit.find((h) => h.kind === "trip" && h.id === tripId)).toMatchObject({ match: "amount" });

    const byTotal = await searchAdmin(formatCents(total));
    const hit = byTotal.find((h) => h.kind === "trip" && h.id === tripId);
    expect(hit?.match).toBe("amount");
  });

  it("pages through the trips that can owe without skipping or repeating one", async () => {
    const first = await tripsThatCanOwe(db, 3);
    expect(first.ids.length).toBeGreaterThan(0);
    if (!first.next) return;
    const second = await tripsThatCanOwe(db, 3, first.next);
    expect(second.ids.some((id) => first.ids.includes(id))).toBe(false);
  });
});
