import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import {
  addOns,
  boatAddOns,
  boatRates,
  boats,
  events,
  ownerAccounts,
  tripBoats,
  trips,
  users,
} from "@/database/schema";
import { alertTeam } from "@/features/messaging/alerts";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { addDays } from "@/shared/domain/local-time";
import { parseRoles, type Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied } from "@/shared/lib/errors";
import { inTransaction } from "@/shared/lib/use-case";
import {
  makeBoat,
  makeLogin,
  makeOwner,
  makeQuotedTrip,
  makeStaff,
  messagesKeyed,
  payInFull,
  paymentsOf,
  RATE,
  refigure,
  sessionOf,
  signInForReal,
  TERMS,
  TOTAL_CENTS,
  tripBoatsOf,
  tripRow,
  tripWindow,
  unique,
} from "./setup";

/**
 * The department roles (staff roles spec, "The roles"), signed in as each,
 * through the doors. Only the session the doors read is a stand-in; Add
 * person's own login is made by the app's real Better Auth, which checks
 * the Operations login's real session cookie.
 * - Operations are given and claim trips (Finance and Marketing aren't), and
 *   hear the alerts of a trip they're given, but never one about an owner's
 *   payouts on it (ADMIN_ALERT_EMAIL hears those; an admin given it hears both).
 * - Operations see a trip's guest price and payments, never KOS's money
 *   (economics, owner pay, captain cost, payouts, commissions, the
 *   company's money); can't record or correct a payment, refund, lower a
 *   trip's deposit or make its balance due after it starts, change
 *   rates or the margin, move boats, invite anyone to an owner, change a
 *   login's email or roles, or delete a guest. They add a captain (a login
 *   with no role, then Make a captain) and change names and phones. They
 *   read Settings > Workspace members but can't invite anyone or change anyone's access.
 * - Finance read all the money and record and correct a Zelle, cash or
 *   check payment, opening the trip to look at it; they can't change a
 *   trip, its price, a boat or an owner, or refund.
 * - Marketing open Campaigns, the Mailing list and the Blog, and nothing
 *   else: not a contact's person page, so the Mailing list's rows don't open
 *   for them. Operations and Finance don't open the Mailing list.
 * Written against the fixtures in ./setup and not yet run (npm run test:db).
 */

const request = vi.hoisted(() => ({
  user: null as SessionUser | null,
  headers: new Headers(),
}));

vi.mock("@vercel/functions", () => ({ waitUntil: (work: Promise<unknown>) => work }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({
  headers: async () => request.headers,
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
}));
// Each read here is its own request: React's per-request cache would hand back the first one.
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T>(fn: T) => fn,
}));
vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  const { AccessDenied: Denied } = await import("@/shared/lib/errors");
  const me = () => {
    if (!request.user) throw new Denied("Not authenticated", 401);
    return request.user;
  };
  return {
    assertSignedIn: async () => me(),
    assertCan: async (asked: Parameters<typeof rolesCan>[1]) => {
      const user = me();
      if (!rolesCan(user.roles, asked)) throw new Denied();
      return user;
    },
    can: (user: SessionUser, asked: Parameters<typeof rolesCan>[1]) => rolesCan(user.roles, asked),
    hasRole: (user: SessionUser, role: Role) => user.roles.includes(role),
    authRequestHeaders: async () => request.headers,
  };
});

const tripDoor = await import("@/features/trips/trip.data");
const payments = await import("@/features/payments/staff-payments.data");
const ratesDoor = await import("@/features/boats/boat-rates.data");
const boatDoor = await import("@/features/boats/boat.data");
const addOnDoor = await import("@/features/add-ons/add-on.data");
const ownersDoor = await import("@/features/owner-accounts/owner-accounts.data");
const { getOwnerPayouts } = await import("@/features/owner-payouts/owner-payouts.data");
const money = await import("@/features/money/money.data");
const { getCommissionsBoard } = await import("@/features/commissions/commissions.data");
const userDoors = await import("@/features/users/user.data");
const { deleteGuest } = await import("@/features/customers/customers.data");
const profiles = await import("@/features/profiles/profiles.data");
const { getAddPersonChoices, getPersonPage, listPeoplePage } = await import(
  "@/features/people/people.data"
);
const { getContactSummary, listMarketingContacts, updateMailingAddress } = await import(
  "@/features/marketing/marketing.data"
);
const { listPosts } = await import("@/features/blog/blog.data");
const board = await import("@/features/trips/trips-board.data");
const { userService } = await import("@/features/users/user.service");

const denied = (work: Promise<unknown>) => expect(work).rejects.toBeInstanceOf(AccessDenied);
/** What a refused door says to staff (AccessDenied's own words), the payment doors too. */
const NOT_YOUR_ROLE = "You don't have access to that.";

/** A login with this one role, signed in as the doors see it. */
async function signInAs(roles: Role[]): Promise<{ userId: string }> {
  const staff = await makeStaff(roles);
  request.user = sessionOf(staff.userId, roles);
  return { userId: staff.userId };
}

async function rolesOf(userId: string): Promise<Role[]> {
  const [row] = await db.select({ role: users.role }).from(users).where(eq(users.id, userId));
  return parseRoles(row.role);
}

/** An owner's boat with a trip on it paid in full by Zelle, as an admin records it. */
async function paidTrip() {
  const admin = await makeStaff();
  const { ownerAccountId } = await makeOwner();
  const { boatId } = await makeBoat({ ownerAccountId });
  const trip = await makeQuotedTrip(admin.actor, boatId);
  const { paymentId } = await payInFull(admin.actor, trip.tripId);
  return { ...trip, boatId, ownerAccountId, paymentId, admin };
}

beforeEach(() => {
  request.user = null;
  request.headers = new Headers();
});

describe("Operations", () => {
  it("sees a trip's guest price and payments, and none of KOS's money", async () => {
    const trip = await paidTrip();
    await signInAs(["ops"]);
    const page = await tripDoor.getTripPage(trip.tripId);

    // The guest's side of the money.
    expect(page.money).toMatchObject({ totalCents: TOTAL_CENTS, balanceCents: 0 });
    expect(page.payments.map((p) => p.amountCents)).toEqual([TOTAL_CENTS]);
    expect(page.card.guest.length).toBeGreaterThan(0);

    // None of KOS's: what it keeps, owner pay, captain cost, costs, where the money goes.
    expect(page.economics).toBeNull();
    expect(page.costs).toBeNull();
    expect(page.totalBeforeCreditsCents).toBeNull();
    expect(page.card.whereItGoes).toEqual([]);
    expect(page.card.forBroker).toBeNull();
    expect(page.boats[0]).toMatchObject({
      ownerPayCents: null,
      captainCostCents: null,
      rateOwnerPayCents: null,
      suggestedOwnerPayCents: null,
    });
    expect(page.viewer).toMatchObject({
      canEdit: true,
      canConfirm: true,
      canMarkLost: true,
      canSeeEconomics: false,
      canRecordPayments: false,
      canCorrectPayments: false,
      canRefund: false,
      canDiscount: false,
      canPayLater: false,
      canCancelPaid: false,
      canSetOwnerPay: false,
    });
  });

  it("get no owner pay from the owner's words, the person page's flags or People's owners", async () => {
    const admin = await makeStaff();
    const { ownerAccountId } = await makeOwner();
    const { boatId } = await makeBoat({ ownerAccountId });
    const trip = await makeQuotedTrip(admin.actor, boatId);
    // No owner pay yet (an owner-pay flag), and the owner's yes noted with their price.
    const setBoat = (values: Partial<typeof tripBoats.$inferInsert>) =>
      inTransaction((tx) =>
        tx.update(tripBoats).set(values).where(eq(tripBoats.id, trip.tripBoatId))
      );
    await setBoat({
      ownerPayCents: null,
      ownerPaySetAt: null,
      ownerConfirmationNote: "Yes if it's $1,500 net",
    });
    // Owner pay was written straight to the table: work the trip's figures out again.
    await refigure(trip.tripId);
    const customerId = (await tripRow(trip.tripId))!.customerId;
    const personTrip = async () => {
      const result = await getPersonPage(customerId);
      if (!("page" in result)) throw new Error("redirected");
      return result.page.trips.find((t) => t.tripId === trip.tripId)!;
    };

    await signInAs(["ops"]);
    const opsPage = await tripDoor.getTripPage(trip.tripId);
    expect(opsPage.boats[0].ownerConfirmationNote).toBe("Yes if it's an amount net");
    expect(opsPage.attention).not.toContain("OWNER_PAY_MISSING");
    expect((await personTrip()).attention).not.toContain("OWNER_PAY_MISSING");

    // An admin reads them as before.
    request.user = sessionOf(admin.userId, ["admin"]);
    const adminPage = await tripDoor.getTripPage(trip.tripId);
    expect(adminPage.boats[0].ownerConfirmationNote).toBe("Yes if it's $1,500 net");
    expect(adminPage.attention).toContain("OWNER_PAY_MISSING");
    expect((await personTrip()).attention).toContain("OWNER_PAY_MISSING");

    // A no for the price: what they want paid is owner pay, so Operations get no note at all.
    await setBoat({
      ownerConfirmedAt: null,
      ownerDeclinedAt: new Date(),
      ownerDeclineReason: "PRICE",
      ownerAnsweredVia: "PHONE",
      ownerConfirmationNote: "Needs $2,400 net for a Saturday",
    });
    await refigure(trip.tripId);
    expect((await tripDoor.getTripPage(trip.tripId)).boats[0].ownerConfirmationNote).toBe(
      "Needs $2,400 net for a Saturday"
    );
    await signInAs(["ops"]);
    expect((await tripDoor.getTripPage(trip.tripId)).boats[0].ownerConfirmationNote).toBeNull();

    // People's owners: how each is paid is payout:view's.
    const [owner] = await db
      .select({ name: ownerAccounts.name })
      .from(ownerAccounts)
      .where(eq(ownerAccounts.id, ownerAccountId));
    const ownerRow = async () =>
      (await listPeoplePage({ pill: "owner", text: owner.name })).rows.find(
        (r) => r.id === ownerAccountId
      )!;
    expect((await ownerRow()).ownerInfo?.paidBy).toBeNull();
    expect((await listPeoplePage({ pill: "owner", text: owner.name })).money.payouts).toBe(false);
    request.user = sessionOf(admin.userId, ["admin"]);
    expect((await ownerRow()).ownerInfo?.paidBy).toBe("ZELLE");
  });

  it("are given and claim trips like an admin; Finance and Marketing aren't", async () => {
    const trip = await paidTrip();
    const ops = await makeStaff(["ops"]);
    const finance = await makeStaff(["finance"]);
    const marketing = await makeStaff(["marketing"]);
    const takers = (await userService.getTripTakers()).map((u) => u.id);
    expect(takers).toContain(ops.userId);
    expect(takers).not.toContain(finance.userId);
    expect(takers).not.toContain(marketing.userId);

    request.user = sessionOf(trip.admin.userId, ["admin"]);
    expect((await board.getAssignChoices()).admins.map((a) => a.userId)).toContain(ops.userId);
    await board.assignTripFromBoard(trip.tripId, ops.userId);
    expect((await tripRow(trip.tripId))?.staffUserId).toBe(ops.userId);
    await expect(board.assignTripFromBoard(trip.tripId, finance.userId)).rejects.toThrow(
      "Pick someone on the KOS team, or the guest's own broker."
    );

    // Unassigned, Operations take it themselves.
    await board.assignTripFromBoard(trip.tripId, null);
    request.user = sessionOf(ops.userId, ["ops"]);
    await board.claimTripFromBoard(trip.tripId);
    expect((await tripRow(trip.tripId))?.staffUserId).toBe(ops.userId);
  });

  it("hears about a trip they're given, but never an owner's payouts on it; an admin hears both", async () => {
    const trip = await paidTrip();
    const ops = await makeStaff(["ops"]);
    const admin = await makeStaff(["admin"]);
    const ALERTS = "alerts@kos.test";
    const saved = process.env.ADMIN_ALERT_EMAIL;
    process.env.ADMIN_ALERT_EMAIL = ALERTS;
    /** Who each kind of alert about the trip reaches while it's given to `staffUserId`. */
    const reached = async (staffUserId: string) => {
      await inTransaction((tx) =>
        tx.update(trips).set({ staffUserId }).where(eq(trips.id, trip.tripId))
      );
      const to: Record<string, string[]> = {};
      for (const kind of ["not_confirmed", "payout_reverse", "payout_overpaid"]) {
        const key = `team:${unique("ops-alert")}:${kind}`;
        await alertTeam({
          kind,
          subject: `${kind} on the trip`,
          heading: kind,
          lines: [],
          tripId: trip.tripId,
          dedupeKey: key,
        });
        to[kind] = (await messagesKeyed(key)).map((m) => m.toAddress.toLowerCase()).sort();
      }
      return to;
    };
    try {
      const opsEmail = ops.email.toLowerCase();
      expect(await reached(ops.userId)).toEqual({
        not_confirmed: [ALERTS, opsEmail].sort(),
        payout_reverse: [ALERTS],
        payout_overpaid: [ALERTS],
      });
      const adminEmail = admin.email.toLowerCase();
      expect(await reached(admin.userId)).toEqual({
        not_confirmed: [ALERTS, adminEmail].sort(),
        payout_reverse: [ALERTS, adminEmail].sort(),
        payout_overpaid: [ALERTS, adminEmail].sort(),
      });
    } finally {
      if (saved === undefined) delete process.env.ADMIN_ALERT_EMAIL;
      else process.env.ADMIN_ALERT_EMAIL = saved;
    }
  });

  it("opens To collect, and none of Money's KOS side, payouts or commissions", async () => {
    const { ownerAccountId } = await makeOwner();
    await signInAs(["ops"]);
    await expect(money.getMoneyToCollect()).resolves.toBeTruthy();
    await denied(money.getMoneyToPay({ checkStripe: false }));
    await denied(money.getFinancials({}));
    await denied(money.getKeptByKosThisMonth());
    await denied(getCommissionsBoard({}));
    await denied(getOwnerPayouts(ownerAccountId));
  });

  it("can't record, correct or refund a payment, and nothing is written", async () => {
    const trip = await paidTrip();
    const before = await paymentsOf(trip.tripId);
    await signInAs(["ops"]);

    await expect(
      payments.recordManualPayment({
        tripId: trip.tripId,
        amountCents: 10_000,
        method: "CASH",
        receivedAt: new Date(),
        idempotencyKey: unique("ops-pay"),
      })
    ).rejects.toThrow(NOT_YOUR_ROLE);
    await expect(
      payments.correctPayment({
        paymentId: trip.paymentId,
        reason: "Entered twice",
        idempotencyKey: unique("ops-fix"),
      })
    ).rejects.toThrow(NOT_YOUR_ROLE);
    await denied(
      payments.refundPayment({
        paymentId: trip.paymentId,
        amountCents: 10_000,
        reason: "GOODWILL",
        idempotencyKey: unique("ops-refund"),
      })
    );
    expect(await paymentsOf(trip.tripId)).toEqual(before);
  });

  it("set the payment schedule, but can't go under the usual deposit or put the balance after the trip starts", async () => {
    const admin = await makeStaff();
    const { boatId } = await makeBoat();
    const { tripId } = await makeQuotedTrip(admin.actor, boatId);
    await signInAs(["ops"]);
    const { terms } = await tripDoor.getTripPage(tripId);
    expect(terms.depositBps).toBe(TERMS.depositBps);
    const firstDay = terms.firstDay!;
    const LOWER = "Only an admin can set a deposit that low.";
    const AFTER = "The balance can't be due after the trip starts.";
    const MOVED = "The balance would be due after the trip starts.";

    // A token deposit, or a balance due once the boat has sailed: pay later by another road.
    const before = await tripRow(tripId);
    await expect(tripDoor.setPaymentSchedule({ tripId, depositBps: 100 })).rejects.toThrow(LOWER);
    await expect(
      tripDoor.setPaymentSchedule({ tripId, balanceDueOn: addDays(firstDay, 1) })
    ).rejects.toThrow(AFTER);
    expect(await tripRow(tripId)).toEqual(before);

    // Raising the deposit, and a due date up to and including the first day, are theirs.
    await tripDoor.setPaymentSchedule({ tripId, depositBps: 6_000, balanceDueOn: firstDay });
    expect(await tripRow(tripId)).toMatchObject({ depositBps: 6_000, balanceDueOn: firstDay });
    // A raise can be put back to the usual deposit (Settings), not under it.
    await expect(
      tripDoor.setPaymentSchedule({ tripId, depositBps: TERMS.depositBps - 1 })
    ).rejects.toThrow(LOWER);
    await tripDoor.setPaymentSchedule({ tripId, depositBps: TERMS.depositBps });
    await tripDoor.setPaymentSchedule({ tripId, depositBps: 6_000 });
    expect((await tripRow(tripId))?.depositBps).toBe(6_000);
    await tripDoor.setPaymentSchedule({ tripId, balanceDueOn: addDays(firstDay, -10) });
    expect((await tripRow(tripId))?.balanceDueOn).toBe(addDays(firstDay, -10));

    // An admin may do both (pay later is theirs).
    request.user = sessionOf(admin.userId, ["admin"]);
    await tripDoor.setPaymentSchedule({
      tripId,
      depositBps: 100,
      balanceDueOn: addDays(firstDay, 3),
    });
    expect(await tripRow(tripId)).toMatchObject({
      depositBps: 100,
      balanceDueOn: addDays(firstDay, 3),
    });

    // Operations then keep the admin's terms or move the date earlier, never later or lower.
    await signInAs(["ops"]);
    await tripDoor.setPaymentSchedule({
      tripId,
      depositBps: 100,
      balanceDueOn: addDays(firstDay, 2),
    });
    expect((await tripRow(tripId))?.balanceDueOn).toBe(addDays(firstDay, 2));
    await expect(
      tripDoor.setPaymentSchedule({ tripId, balanceDueOn: addDays(firstDay, 4) })
    ).rejects.toThrow(AFTER);
    await expect(tripDoor.setPaymentSchedule({ tripId, depositBps: 50 })).rejects.toThrow(LOWER);
    expect(await tripRow(tripId)).toMatchObject({
      depositBps: 100,
      balanceDueOn: addDays(firstDay, 2),
    });

    // Clearing the admin's date goes back to the default, which is never after the trip.
    await tripDoor.setPaymentSchedule({ tripId, balanceDueOn: null });
    expect((await tripRow(tripId))?.balanceDueOn).toBeNull();
    expect((await tripDoor.getTripPage(tripId)).money.dueDate).toBe(
      addDays(firstDay, -TERMS.balanceDueDays)
    );

    // Due on the first day, then the trip moved a day earlier, or given an earlier boat:
    // the same pay later by another road, refused, and nothing changes.
    await tripDoor.setPaymentSchedule({ tripId, balanceDueOn: firstDay });
    const [boat] = await tripBoatsOf(tripId);
    const dayEarlier = tripWindow(29);
    const unmoved = { row: await tripRow(tripId), boats: await tripBoatsOf(tripId) };
    await expect(
      tripDoor.updateTripDetails({
        tripId,
        boats: [{ tripBoatId: boat.id, ...dayEarlier }],
        acknowledgeWarnings: true,
      })
    ).rejects.toThrow(MOVED);
    const other = await makeBoat();
    await expect(
      tripDoor.addTripBoat({
        tripId,
        boat: { boatId: other.boatId, ...dayEarlier, guestCount: 2 },
        acknowledgeWarnings: true,
      })
    ).rejects.toThrow(MOVED);
    expect({ row: await tripRow(tripId), boats: await tripBoatsOf(tripId) }).toEqual(unmoved);

    // An admin may (pay later is theirs): the date stays, now after the first day.
    request.user = sessionOf(admin.userId, ["admin"]);
    await tripDoor.updateTripDetails({
      tripId,
      boats: [{ tripBoatId: boat.id, ...dayEarlier }],
      acknowledgeWarnings: true,
    });
    expect((await tripBoatsOf(tripId))[0].startsAt).toEqual(dayEarlier.startsAt);
    expect((await tripRow(tripId))?.balanceDueOn).toBe(firstDay);
  });

  it("can't change the rates, the markup or the cleaning fee, and changes the rest of the boat", async () => {
    const { ownerAccountId } = await makeOwner();
    const { boatId } = await makeBoat({ ownerAccountId });
    const [rate] = await db.select().from(boatRates).where(eq(boatRates.boatId, boatId));
    const [boatBefore] = await db.select().from(boats).where(eq(boats.id, boatId));
    await signInAs(["ops"]);

    await denied(
      ratesDoor.saveBoatRates({
        boatId,
        rates: [
          {
            id: rate.id,
            unit: rate.unit,
            quantity: rate.quantity,
            ownerNetCents: 1_000,
            guestPriceCents: null,
            isActive: true,
          },
        ],
      })
    );
    for (const patch of [{ markupPercent: 40 }, { cleaningFeeCents: 9_900 }]) {
      await denied(ratesDoor.saveBoatBookingSettings({ boatId, patch }));
    }
    const [rateAfter] = await db.select().from(boatRates).where(eq(boatRates.id, rate.id));
    expect(rateAfter.ownerNetCents).toBe(RATE.ownerNetCents);

    // The boat's other settings are theirs, and its detail carries no margin.
    await ratesDoor.saveBoatBookingSettings({ boatId, patch: { turnaroundMinutes: 45 } });
    const [boatAfter] = await db.select().from(boats).where(eq(boats.id, boatId));
    expect(boatAfter).toMatchObject({
      turnaroundMinutes: 45,
      markupPercent: boatBefore.markupPercent,
      cleaningFeeCents: boatBefore.cleaningFeeCents,
    });
    const detail = (await boatDoor.getBoatDetail(boatId))!;
    expect(detail.markupPercent).toBeNull();
    expect(detail.rates[0]).toMatchObject({ ownerNetCents: null, hasOwnerNet: true });
  });

  it("can't lower an add-on's guest price or make it free, the floor they quote from", async () => {
    const { boatId } = await makeBoat();
    const { addOnId, boatAddOnId } = await inTransaction(async (tx) => {
      const [addOn] = await tx
        .insert(addOns)
        .values({ name: unique("Seabob"), defaultPriceCents: 50_000, defaultCostCents: 30_000 })
        .returning({ id: addOns.id });
      const [offer] = await tx
        .insert(boatAddOns)
        .values({ boatId, addOnId: addOn.id, priceCents: 80_000 })
        .returning({ id: boatAddOns.id });
      return { addOnId: addOn.id, boatAddOnId: offer.id };
    });
    await signInAs(["ops"]);

    // The catalog: the rest of it saves, the price stays, and the answer has no cost.
    const answer = await addOnDoor.updateAddOn(addOnId, {
      name: "Seabob (two)",
      defaultPriceCents: 0,
    });
    expect(answer).toMatchObject({
      name: "Seabob (two)",
      defaultPriceCents: 50_000,
      defaultCostCents: null,
    });
    expect((await addOnDoor.listAddOns()).canEditPrices).toBe(false);

    // The boat's own price and Included at no charge stay as they are.
    await boatDoor.updateBoat(boatId, {
      boatAddOns: [
        {
          id: boatAddOnId,
          addOnId,
          priceCents: 0,
          costCents: null,
          isComplimentary: true,
          isActive: true,
        },
      ],
    });
    const [offer] = await db.select().from(boatAddOns).where(eq(boatAddOns.id, boatAddOnId));
    expect(offer).toMatchObject({ priceCents: 80_000, isComplimentary: false });
  });

  it("can't move boats or touch who is on an owner's team, and changes an owner's contact once it has an Owner", async () => {
    const { ownerAccountId: from } = await makeOwner();
    const { ownerAccountId: to } = await makeOwner();
    const { boatId } = await makeBoat({ ownerAccountId: from });
    await signInAs(["ops"]);

    await denied(ownersDoor.moveBoatsToOwner(to, { boatIds: [boatId], mode: "sale" }));
    await denied(ownersDoor.moveBoatsToOwner(to, { boatIds: [boatId], mode: "correction" }));
    // Nor from the boat page's Set owner, even a sale with no trips and no owner pay.
    await denied(ownersDoor.setBoatOwner({ boatId, ownerAccountId: to, mode: "sale", nets: [] }));
    await denied(
      ownersDoor.setBoatOwner({
        boatId,
        ownerAccountId: null,
        name: `Owner ${unique("ops-new-owner")}`,
        kind: "INDIVIDUAL",
        mode: "sale",
        nets: [],
      })
    );
    for (const role of ["OWNER", "MANAGER"] as const) {
      await denied(
        ownersDoor.inviteToOwner(from, { email: `${unique("invite")}@owners.test`, role })
      );
    }
    await denied(ownersDoor.deleteOwnerAccount(to));
    const [boat] = await db.select().from(boats).where(eq(boats.id, boatId));
    expect(boat.ownerAccountId).toBe(from);

    // Nobody is in the owner's Owner role, so its contact gets the owner's pay: not theirs to set.
    const details = { name: "Bayview Charters", kind: "BUSINESS" as const, zelleContact: "" };
    await denied(
      ownersDoor.updateOwnerAccount(from, { ...details, contactEmail: "office@owners.test" })
    );
    const [owner] = await db.select().from(ownerAccounts).where(eq(ownerAccounts.id, from));
    expect(owner.contactEmail).toBeNull();
    // The owner's other details are, and the stored Zelle stays (they don't see it).
    await ownersDoor.updateOwnerAccount(from, details);
    const [renamed] = await db.select().from(ownerAccounts).where(eq(ownerAccounts.id, from));
    expect(renamed).toMatchObject({ name: "Bayview Charters", zelleContact: owner.zelleContact });
  });

  it("adds a captain and changes names and phones, but never a login's email, roles or a guest's deletion", async () => {
    const ops = await makeLogin({ roles: ["ops"], password: true });
    request.headers = await signInForReal(ops.email);
    request.user = sessionOf(ops.id, ["ops"]);

    // Add person > Captain: a login with no role (Better Auth checks user:create only)…
    const email = `${unique("new-captain")}@kos.test`;
    const made = await userDoors.createUser({
      firstName: "Sam",
      lastName: "Ortiz",
      email,
      phoneNumber: null,
    });
    expect(await rolesOf(made.id)).toEqual(["customer"]);
    // …then Make a captain, written by the app (CREW_JOBS), and logged as theirs.
    await profiles.promoteToCaptain(made.id, { adminNotes: "Knows the Keys" });
    expect(await rolesOf(made.id)).toEqual(["captain"]);
    const [logged] = await db
      .select({ summary: events.summary, actorUserId: events.actorUserId })
      .from(events)
      .where(and(eq(events.subjectUserId, made.id), eq(events.type, EVENT_TYPES.ROLES_CHANGED)));
    expect(logged).toEqual({ summary: "Roles changed: added Captain", actorUserId: ops.id });

    // Names and phones are theirs; the email someone signs in with isn't.
    const phone = "+13055550142";
    await userDoors.updateUserDetails(made.id, { firstName: "Samuel" });
    await userDoors.updateUserDetails(made.id, { phoneNumber: phone });
    const [row] = await db.select().from(users).where(eq(users.id, made.id));
    expect(row).toMatchObject({ firstName: "Samuel", phoneNumber: phone, email });
    await denied(
      userDoors.updateUserDetails(made.id, { email: `${unique("taken-over")}@kos.test` })
    );

    // Add person never gives a role: one sent with it is dropped.
    const plain = await userDoors.createUser({
      firstName: "Robin",
      lastName: "Lee",
      email: `${unique("new-captain")}@kos.test`,
      phoneNumber: null,
      ...({ roles: ["admin", "superadmin"] } as object),
    });
    expect(await rolesOf(plain.id)).toEqual(["customer"]);
    // Staff logins and Access are a super admin's: Settings > Workspace members reads for them,
    // and its doors are a super admin's.
    await expect(
      userDoors.inviteToTeam({
        firstName: "Robin",
        lastName: "Lee",
        email: `${unique("new-staff")}@kos.test`,
        phoneNumber: null,
        access: "ops",
      })
    ).rejects.toBeInstanceOf(AccessDenied);
    await denied(userDoors.setTeamAccess(made.id, "admin"));
    await denied(userDoors.setBrokerAccess(made.id, true));
    await denied(userDoors.setUserDeactivated(made.id, true));
    expect(await rolesOf(made.id)).toEqual(["captain"]);

    // Deleting a guest is an admin's.
    await expect(deleteGuest({ customerId: randomUUID() })).rejects.toThrow(
      "Only an admin can delete a guest."
    );
  });
});

describe("Finance", () => {
  it("reads all the money: Money's tabs, owner payouts, commissions and the company's own", async () => {
    const trip = await paidTrip();
    await signInAs(["finance"]);
    const page = await tripDoor.getTripPage(trip.tripId);
    expect(page.economics).not.toBeNull();
    // The owner's pay the boat's net gives: KOS's economics, which Finance sees.
    expect(page.boats[0].rateOwnerPayCents).not.toBeNull();
    expect(page.viewer).toMatchObject({
      canSeeEconomics: true,
      canRecordPayments: true,
      canCorrectPayments: true,
      canEdit: false,
      canRefund: false,
    });

    await expect(money.getMoneyToCollect()).resolves.toBeTruthy();
    await expect(money.getMoneyToPay({ checkStripe: false })).resolves.toBeTruthy();
    const financials = await money.getFinancials({});
    expect(financials.company).not.toBeNull();
    expect(financials.company?.canManage).toBe(false);
    await expect(money.getKeptByKosThisMonth()).resolves.toBeTruthy();
    await expect(getCommissionsBoard({})).resolves.toBeTruthy();
    await expect(getOwnerPayouts(trip.ownerAccountId)).resolves.toBeTruthy();
  });

  it("records and corrects a Zelle payment, opening the trip only to look at it", async () => {
    const admin = await makeStaff();
    const { boatId } = await makeBoat();
    const trip = await makeQuotedTrip(admin.actor, boatId);
    const finance = await signInAs(["finance"]);

    const { paymentId } = await payments.recordManualPayment({
      tripId: trip.tripId,
      amountCents: TOTAL_CENTS,
      method: "ZELLE",
      receivedAt: new Date(),
      reference: unique("zelle"),
      idempotencyKey: unique("finance-pay"),
    });
    const [recorded] = await paymentsOf(trip.tripId);
    expect(recorded).toMatchObject({ id: paymentId, amountCents: TOTAL_CENTS, state: "SUCCEEDED" });

    const { refundId } = await payments.correctPayment({
      paymentId,
      reason: "It was the other guest's Zelle",
      idempotencyKey: unique("finance-fix"),
    });
    expect(refundId).toBeTruthy();
    const [corrected] = await db
      .select({ actorUserId: events.actorUserId })
      .from(events)
      .where(and(eq(events.tripId, trip.tripId), eq(events.type, EVENT_TYPES.PAYMENT_CORRECTED)));
    expect(corrected.actorUserId).toBe(finance.userId);
  });

  it("can't change a trip, its price, a boat or an owner, or refund", async () => {
    const trip = await paidTrip();
    const before = await tripRow(trip.tripId);
    await signInAs(["finance"]);

    await denied(tripDoor.markTripLost({ tripId: trip.tripId, reason: "PRICE" }));
    await denied(tripDoor.setPaymentSchedule({ tripId: trip.tripId, depositBps: 2_500 }));
    await denied(tripDoor.setTripCosts({ tripId: trip.tripId, costs: [] }));
    await denied(tripDoor.setOwnerPay({ tripBoatId: trip.tripBoatId, ownerPayCents: 1 }));
    await denied(
      payments.refundPayment({
        paymentId: trip.paymentId,
        amountCents: 10_000,
        reason: "GOODWILL",
        idempotencyKey: unique("finance-refund"),
      })
    );
    await denied(
      ratesDoor.saveBoatBookingSettings({ boatId: trip.boatId, patch: { turnaroundMinutes: 45 } })
    );
    await denied(boatDoor.listBoats());
    await denied(
      ownersDoor.updateOwnerAccount(trip.ownerAccountId, {
        name: "Renamed Owner",
        kind: "INDIVIDUAL",
      })
    );
    expect(await tripRow(trip.tripId)).toEqual(before);

    // People to read, nobody to add.
    await expect(listPeoplePage({})).resolves.toBeTruthy();
    await expect(getAddPersonChoices()).resolves.toBeNull();
  });

  it("can't open the Mailing list, and nor can Operations", async () => {
    for (const role of ["finance", "ops"] as Role[]) {
      await signInAs([role]);
      await denied(getContactSummary());
      await denied(listMarketingContacts({ page: 1, limit: 10 }));
    }
  });
});

describe("Marketing", () => {
  it("opens Campaigns, the Mailing list and the Blog, and nothing else", async () => {
    const trip = await paidTrip();
    const customerId = (await tripRow(trip.tripId))!.customerId;
    await signInAs(["marketing"]);

    await expect(getContactSummary()).resolves.toBeTruthy();
    // Marketing > Mailing list's rows.
    await expect(listMarketingContacts({ page: 1, limit: 10 })).resolves.toMatchObject({
      totalCount: expect.any(Number),
    });
    await expect(listPosts()).resolves.toBeTruthy();
    // A contact's person page isn't theirs, so the Mailing list's rows don't open for them.
    await denied(getPersonPage(customerId));

    // The campaigns' mailing address stays a super admin's.
    await denied(updateMailingAddress({ mailingAddress: "1 Ocean Dr, Miami, FL 33139" }));
    await denied(tripDoor.getTripPage(trip.tripId));
    await denied(money.getMoneyToCollect());
    await denied(listPeoplePage({}));
    await denied(boatDoor.listBoats());
    await denied(getCommissionsBoard({}));
    await denied(getOwnerPayouts(trip.ownerAccountId));
    await expect(getAddPersonChoices()).resolves.toBeNull();
  });
});
