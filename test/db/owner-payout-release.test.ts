import { afterEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/database/client";
import { events, ownerAccounts, ownerPayouts, tripBoats } from "@/database/schema";
import type { ReleaseRow } from "@/features/money/money.types";
import { payoutLines } from "@/features/owner-payouts/queries/payouts.reads";
import {
  choosePayoutMethod,
  runDailyPayoutsFlow,
  saveZelle,
} from "@/features/owner-payouts/use-cases";
import { fulfillCheckoutFlow } from "@/features/payments/use-cases/fulfill-checkout.flow";
import { setOwnerPay } from "@/features/trips/use-cases/set-owner-pay";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, ConflictError, UserFacingError } from "@/shared/lib/errors";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  makeBoat,
  makeGuest,
  makeOwner,
  makeQuotedTrip,
  makeStaff,
  openCheckout,
  outside,
  payCheckoutSession,
  payInFull,
  RATE,
  sessionOf,
  tripBoatsOf,
  tripWindow,
  unique,
} from "./setup";

/**
 * Money out waits for a super admin (Luke's B37, B39) against a real
 * database: the daily run sends an owner's direct deposit only once a super
 * admin has pressed Release on that trip boat, and only to a bank a super
 * admin approved; a new or changed Zelle or bank (the first included) waits
 * for Approve, and Mark sent can't record a Zelle to one that isn't. Admins
 * and owners can enter payout details, never approve them or release pay.
 * Stripe Connect is setup.ts's fake: transfers and bank deposits always go.
 */

const HOUR_MS = 3_600_000;

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));

vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  const { AccessDenied } = await import("@/shared/lib/errors");
  return {
    assertCan: async (request: Parameters<typeof rolesCan>[1]) => {
      if (!session.user) throw new AccessDenied("Not signed in", 401);
      if (!rolesCan(session.user.roles, request)) throw new AccessDenied();
      return session.user;
    },
    can: (user: SessionUser, request: Parameters<typeof rolesCan>[1]) =>
      rolesCan(user.roles, request),
  };
});

const { approveOwnerPayoutDetails, getOwnerPayouts, recordOwnerZellePayout, releaseOwnerPay } =
  await import("@/features/owner-payouts/owner-payouts.data");
const { getMoneyToPay } = await import("@/features/money/money.data");

afterEach(() => {
  session.user = null;
  vi.useRealTimers();
});

/** Moves the app's clock (Date only: the database and timers keep real time). */
function clockAt(at: Date) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(at);
}

async function as(roles: SessionUser["roles"]) {
  const staff = await makeStaff(roles);
  session.user = sessionOf(staff.userId, roles);
  return staff;
}

/** An owner paid by direct deposit, ready on Stripe since yesterday, bank •••4421, nothing approved. */
async function directDepositOwner(): Promise<{ ownerAccountId: string; stripeAccountId: string }> {
  const { ownerAccountId } = await makeOwner();
  const stripeAccountId = `acct_${unique("dd").replaceAll("-", "")}`;
  await inTransaction((tx) =>
    tx
      .update(ownerAccounts)
      .set({
        payoutMethod: "STRIPE",
        zelleContact: null,
        stripeAccountId,
        stripePayoutsEnabled: true,
        stripeBankLast4: "4421",
        directDepositSince: new Date(Date.now() - 24 * HOUR_MS),
      })
      .where(eq(ownerAccounts.id, ownerAccountId))
  );
  return { ownerAccountId, stripeAccountId };
}

/** Their boat, booked and paid in full (by Zelle to KOS) for a trip in two days; and the day after it, mid-morning. */
async function bookedTrip(ownerAccountId: string) {
  const staff = await makeStaff(["admin"]);
  const boat = await makeBoat({ ownerAccountId });
  const trip = await makeQuotedTrip(staff.actor, boat.boatId, { window: tripWindow(2) });
  await payInFull(staff.actor, trip.tripId);
  const [tb] = await tripBoatsOf(trip.tripId);
  // The payout day has begun where the boat is, and the morning run has passed.
  const dayAfter = new Date(tb.endsAt.getTime() + 20 * HOUR_MS);
  return { ...trip, tripBoatId: tb.id, dayAfter };
}

async function lineOf(tripBoatId: string, now: Date) {
  const [line] = await payoutLines(db, { tripBoatIds: [tripBoatId] }, now);
  return line;
}

const paidOn = async (tripBoatId: string) =>
  db.select().from(ownerPayouts).where(eq(ownerPayouts.tripBoatId, tripBoatId));

describe("Release (B37)", () => {
  it("sends nothing until a super admin releases it, then the next run pays it to the approved bank", async () => {
    const owner = await directDepositOwner();
    const trip = await bookedTrip(owner.ownerAccountId);

    // The first bank waits for Approve too.
    const superAdmin = await as(["admin", "superadmin"]);
    await approveOwnerPayoutDetails(owner.ownerAccountId, {
      seen: { zelleContact: null, bankLast4: "4421" },
    });

    // The day after the trip: nothing goes out on its own.
    await runDailyPayoutsFlow(trip.dayAfter);
    expect(outside.deposits.filter((d) => d.stripeAccount === owner.stripeAccountId)).toEqual([]);
    expect(await paidOn(trip.tripBoatId)).toEqual([]);
    clockAt(trip.dayAfter);
    const toRelease = (await getMoneyToPay({ checkStripe: false })).groups
      .find((g) => g.key === "RELEASE")
      ?.rows.find((r) => r.kind === "RELEASE" && r.tripBoatId === trip.tripBoatId) as
      | ReleaseRow
      | undefined;
    expect(toRelease).toMatchObject({
      amountCents: RATE.ownerNetCents,
      bankLast4: "4421",
      approved: true,
    });

    // An admin can't release it; a super admin can, once.
    await as(["admin"]);
    await expect(releaseOwnerPay({ tripBoatId: trip.tripBoatId })).rejects.toBeInstanceOf(
      AccessDenied
    );
    session.user = sessionOf(superAdmin.userId, ["admin", "superadmin"]);
    await releaseOwnerPay({ tripBoatId: trip.tripBoatId });
    await releaseOwnerPay({ tripBoatId: trip.tripBoatId }); // a double click: one release
    const [row] = await db.select().from(tripBoats).where(eq(tripBoats.id, trip.tripBoatId));
    expect(row.ownerPayReleasedByUserId).toBe(superAdmin.userId);
    const logged = await db.select().from(events).where(eq(events.tripBoatId, trip.tripBoatId));
    expect(logged.filter((e) => e.type === EVENT_TYPES.PAY_RELEASED)).toEqual([
      expect.objectContaining({
        actorUserId: superAdmin.userId,
        summary: expect.stringContaining("Owner pay released: $700.00 to Owner"),
      }),
    ]);

    // The next run makes it up from KOS's balance and deposits it.
    const run = await runDailyPayoutsFlow(new Date(trip.dayAfter.getTime() + 24 * HOUR_MS));
    expect(run.released).toBeGreaterThanOrEqual(1);
    expect(outside.deposits.filter((d) => d.stripeAccount === owner.stripeAccountId)).toEqual([
      { stripeAccount: owner.stripeAccountId, amountCents: RATE.ownerNetCents },
    ]);
    expect((await paidOn(trip.tripBoatId)).map((p) => [p.status, p.amountCents])).toEqual([
      ["PAID", RATE.ownerNetCents],
    ]);
  });

  it("refuses before the trip is over, and to a bank nobody approved", async () => {
    const owner = await directDepositOwner();
    const trip = await bookedTrip(owner.ownerAccountId);
    await as(["admin", "superadmin"]);
    await expect(releaseOwnerPay({ tripBoatId: trip.tripBoatId })).rejects.toThrow(
      "Owner pay is released once the trip is over."
    );
    clockAt(trip.dayAfter);
    await expect(releaseOwnerPay({ tripBoatId: trip.tripBoatId })).rejects.toThrow(
      "bank first: it's new or changed since it was approved."
    );
    const row = (await getMoneyToPay({ checkStripe: false })).groups
      .flatMap((g) => g.rows)
      .find((r) => r.kind === "RELEASE" && r.tripBoatId === trip.tripBoatId) as
      | ReleaseRow
      | undefined;
    expect(row?.approved).toBe(false);
    // Nor can it go by a Zelle they don't have.
    await expect(
      recordOwnerZellePayout(owner.ownerAccountId, {
        tripBoatId: trip.tripBoatId,
        amountDollars: (RATE.ownerNetCents / 100).toFixed(2),
        method: "ZELLE",
        paidOn: trip.dayAfter.toISOString().slice(0, 10),
        reference: null,
        notifyOwner: false,
      })
    ).rejects.toThrow("has no Zelle on file");
  });

  it("holds released pay when the bank changes, and sends it once a super admin approves the new one", async () => {
    const owner = await directDepositOwner();
    const trip = await bookedTrip(owner.ownerAccountId);
    await as(["admin", "superadmin"]);
    await approveOwnerPayoutDetails(owner.ownerAccountId, {
      seen: { zelleContact: null, bankLast4: "4421" },
    });
    clockAt(trip.dayAfter);
    await releaseOwnerPay({ tripBoatId: trip.tripBoatId });

    // Stripe now pays a different bank: what was released waits.
    await inTransaction((tx) =>
      tx
        .update(ownerAccounts)
        .set({ stripeBankLast4: "9876" })
        .where(eq(ownerAccounts.id, owner.ownerAccountId))
    );
    vi.useRealTimers();
    const morning = new Date(trip.dayAfter.getTime() + 24 * HOUR_MS);
    await runDailyPayoutsFlow(morning);
    expect(outside.deposits.filter((d) => d.stripeAccount === owner.stripeAccountId)).toEqual([]);
    expect((await lineOf(trip.tripBoatId, morning)).payeeApproved).toBe(false);

    // What the super admin saw must be what's there.
    await expect(
      approveOwnerPayoutDetails(owner.ownerAccountId, {
        seen: { zelleContact: null, bankLast4: "4421" },
      })
    ).rejects.toBeInstanceOf(ConflictError);
    await approveOwnerPayoutDetails(owner.ownerAccountId, {
      seen: { zelleContact: null, bankLast4: "9876" },
    });
    await runDailyPayoutsFlow(morning);
    expect(outside.deposits.filter((d) => d.stripeAccount === owner.stripeAccountId)).toEqual([
      { stripeAccount: owner.stripeAccountId, amountCents: RATE.ownerNetCents },
    ]);
  });

  it("needs releasing again once the owner pay is decided again", async () => {
    const owner = await directDepositOwner();
    const trip = await bookedTrip(owner.ownerAccountId);
    const superAdmin = await as(["admin", "superadmin"]);
    await approveOwnerPayoutDetails(owner.ownerAccountId, {
      seen: { zelleContact: null, bankLast4: "4421" },
    });
    clockAt(trip.dayAfter);
    await releaseOwnerPay({ tripBoatId: trip.tripBoatId });
    expect((await lineOf(trip.tripBoatId, trip.dayAfter)).releasedAt).not.toBeNull();

    await runUseCase(
      setOwnerPay,
      { tripBoatId: trip.tripBoatId, ownerPayCents: 80_000 },
      superAdmin.actor,
      { now: new Date(trip.dayAfter.getTime() + 60_000) }
    );
    expect((await lineOf(trip.tripBoatId, trip.dayAfter)).releasedAt).toBeNull();
  });

  it("releases what a card payment put in their Stripe balance after they switched to Zelle", async () => {
    const owner = await directDepositOwner();
    await inTransaction((tx) =>
      tx
        .update(ownerAccounts)
        .set({ zelleContact: "switched@owners.test" })
        .where(eq(ownerAccounts.id, owner.ownerAccountId))
    );
    const staff = await makeStaff(["admin"]);
    const boat = await makeBoat({ ownerAccountId: owner.ownerAccountId });
    const trip = await makeQuotedTrip(staff.actor, boat.boatId, { window: tripWindow(2) });

    // The guest pays by card: the owner's share moves into their Stripe balance.
    const guest = await makeGuest();
    const { sessionId } = await openCheckout(trip.tripId, guest.actor, "FULL");
    payCheckoutSession(sessionId);
    await fulfillCheckoutFlow(sessionId, "webhook");
    const [tb] = await tripBoatsOf(trip.tripId);
    const dayAfter = new Date(tb.endsAt.getTime() + 20 * HOUR_MS);
    expect((await lineOf(trip.tripBoatId, new Date())).position.heldCents).toBe(RATE.ownerNetCents);

    // Then they choose Zelle: the run doesn't pay this trip any more, but what's held still goes to their bank.
    const ownerLogin = await makeStaff(["customer"]);
    await runUseCase(
      choosePayoutMethod,
      { ownerAccountId: owner.ownerAccountId, method: "ZELLE" },
      {
        kind: "OWNER",
        userId: ownerLogin.userId,
        ownerAccountId: owner.ownerAccountId,
        role: "OWNER",
      }
    );
    const superAdmin = await as(["admin", "superadmin"]);
    clockAt(dayAfter);
    const line = await lineOf(trip.tripBoatId, dayAfter);
    expect(line).toMatchObject({ autoPaid: false, releasedAt: null, bankApproved: false });
    const rows = (await getMoneyToPay({ checkStripe: false })).groups.flatMap((g) => g.rows);
    expect(rows.filter((r) => "tripBoatId" in r && r.tripBoatId === trip.tripBoatId)).toEqual([
      expect.objectContaining({
        kind: "RELEASE",
        amountCents: RATE.ownerNetCents,
        approved: false,
      }),
    ]);
    await expect(releaseOwnerPay({ tripBoatId: trip.tripBoatId })).rejects.toThrow(
      "bank first: it's new or changed since it was approved."
    );

    await approveOwnerPayoutDetails(owner.ownerAccountId, {
      seen: { zelleContact: "switched@owners.test", bankLast4: "4421" },
    });
    await releaseOwnerPay({ tripBoatId: trip.tripBoatId });
    const [released] = await db.select().from(tripBoats).where(eq(tripBoats.id, trip.tripBoatId));
    expect(released.ownerPayReleasedByUserId).toBe(superAdmin.userId);

    vi.useRealTimers();
    await runDailyPayoutsFlow(new Date(dayAfter.getTime() + 24 * HOUR_MS));
    expect(outside.deposits.filter((d) => d.stripeAccount === owner.stripeAccountId)).toEqual([
      { stripeAccount: owner.stripeAccountId, amountCents: RATE.ownerNetCents },
    ]);
  });
});

describe("Approve (B39)", () => {
  it("makes an owner's new Zelle wait for a super admin, and only a super admin approves it", async () => {
    const { ownerAccountId } = await makeOwner();
    const trip = await bookedTrip(ownerAccountId);

    // The owner changes their Zelle in the portal: it saves, and waits.
    const ownerLogin = await makeStaff(["customer"]);
    await runUseCase(
      saveZelle,
      { ownerAccountId, zelleContact: "new-zelle@owners.test" },
      { kind: "OWNER", userId: ownerLogin.userId, ownerAccountId, role: "OWNER" }
    );
    await as(["admin"]);
    const payouts = await getOwnerPayouts(ownerAccountId);
    expect(payouts.canManage).toBe(false);
    await expect(
      approveOwnerPayoutDetails(ownerAccountId, {
        seen: { zelleContact: "new-zelle@owners.test", bankLast4: null },
      })
    ).rejects.toBeInstanceOf(AccessDenied);

    const superAdmin = await as(["admin", "superadmin"]);
    clockAt(trip.dayAfter);
    const zelle = {
      tripBoatId: trip.tripBoatId,
      amountDollars: (RATE.ownerNetCents / 100).toFixed(2),
      method: "ZELLE",
      paidOn: trip.dayAfter.toISOString().slice(0, 10),
      reference: null,
      notifyOwner: false,
    };
    await expect(recordOwnerZellePayout(ownerAccountId, zelle)).rejects.toBeInstanceOf(
      UserFacingError
    );
    await approveOwnerPayoutDetails(ownerAccountId, {
      seen: { zelleContact: "new-zelle@owners.test", bankLast4: null },
    });
    await recordOwnerZellePayout(ownerAccountId, zelle);
    expect((await paidOn(trip.tripBoatId)).map((p) => [p.method, p.status])).toEqual([
      ["ZELLE", "PAID"],
    ]);

    const [account] = await db
      .select()
      .from(ownerAccounts)
      .where(eq(ownerAccounts.id, ownerAccountId));
    expect(account).toMatchObject({
      approvedZelleContact: "new-zelle@owners.test",
      payoutApprovedByUserId: superAdmin.userId,
    });
    const timeline = await db
      .select()
      .from(events)
      .where(eq(events.ownerAccountId, ownerAccountId));
    expect(timeline.filter((e) => e.type === EVENT_TYPES.PAYOUT_ACCOUNT_APPROVED)).toEqual([
      expect.objectContaining({ summary: "Payout details approved: Zelle new-zelle@owners.test" }),
    ]);
    // Approving again finds nothing new.
    await expect(
      approveOwnerPayoutDetails(ownerAccountId, {
        seen: { zelleContact: "new-zelle@owners.test", bankLast4: null },
      })
    ).rejects.toThrow("Nothing new to approve.");
  });
});
