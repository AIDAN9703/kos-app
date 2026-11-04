import { describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/database/client";
import { addOns, boatRates, brokers, customers, tripLines, trips, users } from "@/database/schema";
import { ensureBrokerForUser } from "@/features/commissions/use-cases/ensure-broker-for-user";
import { submitInquiry } from "@/features/inquiries/use-cases";
import { alertTeam } from "@/features/messaging/alerts";
import { createTrip as createTripUseCase } from "@/features/trips/use-cases/create-trip";
import { reserveWithoutPayment as reserveUseCase } from "@/features/trips/use-cases/reserve-without-payment";
import { systemActor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, RuleError } from "@/shared/lib/errors";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  makeBoat,
  makeOwner,
  makeStaff,
  messagesKeyed,
  RATE,
  tripBoatsOf,
  tripRow,
  tripWindow,
  unique,
} from "./setup";

/**
 * An outside broker quotes for their own clients (BUSINESS-RULES 13.3–13.5,
 * permissions.ts, section 9), through the real doors.
 * - They still build and send a quote: a new client, the rate card plus an
 *   add-on, brought in by them (their broker record, made as an outside one).
 * - Their own lead becomes a trip brought by them; a lead the team gave them
 *   stays KOS's. They pick their own client by id, and see a paid trip with
 *   their commission.
 * - They change their trip only until it's booked, price it at the rate card
 *   or above (a moved trip from the new length's rate; a length with no rate
 *   is the team's), log no marketplace trip, and give no discount.
 * - The team's doors refuse them, and nothing changes: claiming, the owner's
 *   yes, Ask again, captain, crew, payments, Brought by, lost, no-show,
 *   reopen, cancel.
 * - A trip or lead nobody has yet isn't theirs to open: no pool.
 * - The guest box: only their own clients; anyone else's email or phone is
 *   refused, and a guest record is theirs to change only when it's theirs alone.
 * - Team alert emails reach them only about a job they can do.
 */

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

const tripDoor = await import("@/features/trips/trip.data");
const { claimTripFromBoard } = await import("@/features/trips/trips-board.data");
const { recordManualPayment } = await import("@/features/payments/staff-payments.data");
const { replyToTripGuest } = await import("@/features/pipeline/reply.data");
const { getCaptainChoices } = await import("@/features/crew/crew.data");
const { getCrewOptions } = await import("@/features/profiles/profiles.data");
const { assignInquiry, claimInquiry, convertInquiry, getInquiryPage, replyToLead, saveLead } =
  await import("@/features/inquiries/inquiries.data");
const { searchCustomersForComposer, updateCustomer } = await import(
  "@/features/customers/customers.data"
);
const { addGuest, getAddPersonChoices } = await import("@/features/people/people.data");

const TEAM_ONLY = "Only the KOS team can do that.";
const ALREADY_A_GUEST = "Already a KOS guest. Ask the team to add this trip for you.";
const NO_RATE = "has no rate for a trip this long: only the KOS team can price it.";

function sessionOf(id: string, roles: SessionUser["roles"]): SessionUser {
  return {
    id,
    email: `${id}@kos.test`,
    name: "Someone",
    firstName: null,
    lastName: null,
    profileImage: null,
    phoneNumber: null,
    phoneVerified: false,
    emailVerified: true,
    roles,
    isAdmin: roles.includes("admin"),
    isSuperAdmin: roles.includes("superadmin"),
    isBroker: roles.includes("broker"),
    isOwner: false,
    isCaptain: false,
    isCrew: false,
  };
}

/** A broker login with no broker record yet, signed in. */
async function brokerLogin(): Promise<{ userId: string }> {
  const name = unique("broker");
  const [user] = await inTransaction((tx) =>
    tx
      .insert(users)
      .values({
        email: `${name}@kos.test`,
        username: name,
        name: `Broker ${name}`,
        role: "broker",
        emailVerified: true,
      })
      .returning({ id: users.id })
  );
  session.user = sessionOf(user.id, ["broker"]);
  return { userId: user.id };
}

/** A catalog add-on at $150 (KOS pays $90). */
async function makeAddOn(): Promise<string> {
  const [row] = await inTransaction((tx) =>
    tx
      .insert(addOns)
      .values({
        name: `Champagne ${unique("addon")}`,
        defaultPriceCents: 15_000,
        defaultCostCents: 9_000,
      })
      .returning({ id: addOns.id })
  );
  return row.id;
}

/** A new guest's contact, as the composer sends it. */
function newGuest(): { name: string; email: string; phone: string; source: string } {
  const n = unique("guest");
  const digits = String(Date.now() + Math.floor(Math.random() * 1e6)).slice(-6);
  return {
    name: `Guest ${n}`,
    email: `${n}@guests.test`,
    phone: `+17865${digits}`,
    source: "staff",
  };
}

/** The broker's own trip on the boat, through the composer's door, quoted or not. */
async function brokersTrip(boatId: string, o: { days?: number; send?: boolean } = {}) {
  const guest = newGuest();
  const made = await tripDoor.createTrip({
    customer: guest,
    boats: [{ boatId, ...tripWindow(o.days ?? 30), guestCount: 6 }],
    channel: "PHONE",
    send: o.send ? { email: true, sms: false } : null,
  });
  const [tripBoat] = await tripBoatsOf(made.tripId);
  return { tripId: made.tripId, tripBoatId: tripBoat.id, guest };
}

/** The trip's lines as [kind, amount], in a fixed order. */
async function linesOf(tripId: string): Promise<[string, number][]> {
  const rows = await db
    .select({ kind: tripLines.kind, amountCents: tripLines.amountCents })
    .from(tripLines)
    .where(eq(tripLines.tripId, tripId));
  return rows.map((l): [string, number] => [l.kind, l.amountCents]).sort();
}

const amountOf = (lines: [string, number][], kind: string) => lines.find(([k]) => k === kind)?.[1];

describe("A broker's quote", () => {
  it("builds and sends a quote for a new client: the rate card plus an add-on, brought in by them", async () => {
    const boat = await makeBoat();
    const addOnId = await makeAddOn();
    const broker = await brokerLogin();
    const window = tripWindow(30);
    const boats = [{ boatId: boat.boatId, ...window, guestCount: 6 }];
    const addOn = { boatIndex: 0, addOnId, quantity: 1 };

    const preview = await tripDoor.previewPrice({ boats, addOns: [addOn] }, "broker");
    expect(preview.warnings.filter((w) => w.hard)).toEqual([]);
    expect(preview.boats[0].charter).toMatchObject({
      unitCents: RATE.guestPriceCents,
      fromRate: true,
    });

    const guest = newGuest();
    const made = await tripDoor.createTrip({
      customer: guest,
      boats,
      channel: "PHONE",
      // Whoever a broker names, the trip is brought in by them.
      broughtByBrokerId: null,
      price: { addOns: [addOn] },
      send: { email: true, sms: false },
    });

    const trip = await tripRow(made.tripId);
    const [record] = await db.select().from(brokers).where(eq(brokers.userId, broker.userId));
    expect(record).toMatchObject({ isTeam: false, isActive: true });
    expect(trip).toMatchObject({
      stage: "QUOTED",
      staffUserId: broker.userId,
      broughtByBrokerId: record.id,
    });
    expect(await linesOf(made.tripId)).toEqual(
      [
        ["CHARTER", RATE.guestPriceCents],
        ["ADD_ON", 15_000],
        ["SERVICE_FEE", 4_589], // 3.99% of $1,150
      ].sort()
    );
    const sent = await messagesKeyed(`trip_link:${made.tripId}:`);
    expect(sent.map((m) => m.toAddress)).toContain(guest.email);

    // Theirs to change while it's Quoted, priced above the rate, and sent again.
    await tripDoor.updateTripDetails({ tripId: made.tripId, staffNotes: "Wants the sandbar" });
    const [tripBoat] = await tripBoatsOf(made.tripId);
    await tripDoor.priceTrip({
      tripId: made.tripId,
      boats: [{ tripBoatId: tripBoat.id, charterUnitCents: 120_000 }],
      addOns: [{ tripBoatId: tripBoat.id, addOnId, quantity: 1 }],
    });
    await tripDoor.sendQuote({ tripId: made.tripId, email: true, sms: false });
    expect(amountOf(await linesOf(made.tripId), "CHARTER")).toBe(120_000);
    expect((await tripRow(made.tripId))?.staffNotes).toBe("Wants the sandbar");
  });

  it("sends the quote on an owner's boat by asking the owner first, naming no one", async () => {
    const { ownerAccountId } = await makeOwner();
    const boat = await makeBoat({ ownerAccountId });
    await brokerLogin();
    const { tripId } = await brokersTrip(boat.boatId);
    await expect(
      tripDoor.sendQuote({ tripId, email: true, sms: false, ownerOk: { via: "PHONE" } })
    ).rejects.toThrow("Only the KOS team can record the owner's OK.");
    const sent = await tripDoor.sendQuote({ tripId, email: true, sms: false });
    expect(sent.askedOwners).toEqual(["the owner"]);
    expect((await tripBoatsOf(tripId))[0].ownerAskedAt).not.toBeNull();
  });

  it("prices at the rate card or above, never under it, and gives no discount", async () => {
    const boat = await makeBoat();
    const addOnId = await makeAddOn();
    await brokerLogin();
    const { tripId, tripBoatId } = await brokersTrip(boat.boatId);
    const before = await linesOf(tripId);

    await expect(
      tripDoor.priceTrip({ tripId, boats: [{ tripBoatId, charterUnitCents: 90_000 }], addOns: [] })
    ).rejects.toThrow(/can't go under \$1,000\.00: only the KOS team can price it lower/);
    await expect(
      tripDoor.priceTrip({
        tripId,
        boats: [],
        addOns: [{ tripBoatId, addOnId, quantity: 1, unitCents: 1 }],
      })
    ).rejects.toBeInstanceOf(RuleError);
    await expect(
      tripDoor.priceTrip({ tripId, boats: [], addOns: [], discountCents: 5_000 })
    ).rejects.toThrow("Only the KOS team can give a discount.");
    expect(await linesOf(tripId)).toEqual(before);

    const preview = await tripDoor.previewPrice(
      {
        boats: [
          { boatId: boat.boatId, ...tripWindow(30), guestCount: 6, charterUnitCents: 90_000 },
        ],
        discountCents: 5_000,
      },
      "broker"
    );
    expect(
      preview.warnings
        .filter((w) => w.hard)
        .map((w) => w.code)
        .sort()
    ).toEqual(["DISCOUNT", "UNDER_LIST_PRICE"]);

    // The team may.
    const admin = await makeStaff();
    session.user = sessionOf(admin.userId, ["admin"]);
    await tripDoor.priceTrip({
      tripId,
      boats: [{ tripBoatId, charterUnitCents: 90_000 }],
      addOns: [],
      discountCents: 5_000,
    });
    expect(amountOf(await linesOf(tripId), "DISCOUNT")).toBe(-5_000);
  });

  it("changes their trip only until it's booked, and still sends the guest their link", async () => {
    const boat = await makeBoat();
    await brokerLogin();
    const { tripId } = await brokersTrip(boat.boatId, { send: true });
    const admin = await makeStaff();
    await runUseCase(reserveUseCase, { tripId, reason: "Pays on the day" }, admin.actor);

    const booked = "Only the KOS team can change a trip once it's booked.";
    await expect(tripDoor.updateTripDetails({ tripId, staffNotes: "Late" })).rejects.toThrow(
      booked
    );
    await expect(tripDoor.addTripNote({ tripId, content: "Late" })).rejects.toThrow(booked);
    await expect(tripDoor.priceTrip({ tripId, boats: [], addOns: [] })).rejects.toThrow(booked);
    expect((await tripRow(tripId))?.staffNotes).toBeNull();

    await replyToTripGuest({ tripId, channel: "EMAIL", text: "See you Saturday" });
    expect(
      (await tripDoor.sendBalanceLink({ tripId, email: true, sms: false })).balanceCents
    ).toBeGreaterThan(0);
  });

  it("turns their own lead into a trip brought by them; a lead the team gave them stays KOS's", async () => {
    const boat = await makeBoat();
    const broker = await brokerLogin();
    const admin = await makeStaff();

    // Their own lead: saved, answered, then built into a trip.
    const own = await saveLead({ customer: newGuest(), channel: "PHONE" }, "broker");
    await replyToLead({ inquiryId: own.inquiryId, how: "CALL", text: "Called back" });
    expect(
      (await tripDoor.getComposerData({ inquiryId: own.inquiryId }, "broker")).inquiry?.id
    ).toBe(own.inquiryId);
    const ownTrip = await convertInquiry({
      inquiryId: own.inquiryId,
      trip: {
        boats: [{ boatId: boat.boatId, ...tripWindow(40), guestCount: 6 }],
        channel: "PHONE",
      },
    });
    const [record] = await db.select().from(brokers).where(eq(brokers.userId, broker.userId));
    expect(await tripRow(ownTrip.tripId)).toMatchObject({
      staffUserId: broker.userId,
      broughtByBrokerId: record.id,
    });
    // The team building from a lead the broker logged starts Brought by at them.
    session.user = sessionOf(admin.userId, ["admin"]);
    expect(
      (await tripDoor.getComposerData({ inquiryId: own.inquiryId })).prefill.broughtByBrokerId
    ).toBe(record.id);

    // A Boatsetter lead the team gave them: KOS brought it, and its own channel is fine.
    const given = await runUseCase(
      submitInquiry,
      { contact: { ...newGuest(), source: "inquiry" }, channel: "BOATSETTER" },
      systemActor("marketplace email")
    );
    await assignInquiry(given.inquiryId, broker.userId);
    session.user = sessionOf(broker.userId, ["broker"]);
    const givenTrip = await convertInquiry({
      inquiryId: given.inquiryId,
      trip: {
        boats: [{ boatId: boat.boatId, ...tripWindow(41), guestCount: 6 }],
        channel: "BOATSETTER",
      },
    });
    expect(await tripRow(givenTrip.tripId)).toMatchObject({
      staffUserId: broker.userId,
      broughtByBrokerId: null,
      channel: "BOATSETTER",
    });
  });

  it("picks their own client by id, and sees the trip paid, with their commission", async () => {
    const boat = await makeBoat();
    const broker = await brokerLogin();
    const first = await brokersTrip(boat.boatId, { days: 42, send: true });
    const customerId = (await tripRow(first.tripId))!.customerId;
    const again = await tripDoor.createTrip({
      customer: { customerId },
      boats: [{ boatId: boat.boatId, ...tripWindow(43), guestCount: 6 }],
      channel: "PHONE",
    });
    expect((await tripRow(again.tripId))?.customerId).toBe(customerId);

    // The team sets their rate and records the guest's payment in full.
    await inTransaction((tx) =>
      tx
        .update(brokers)
        .set({ defaultCommissionBps: 1_000 })
        .where(eq(brokers.userId, broker.userId))
    );
    const admin = await makeStaff();
    session.user = sessionOf(admin.userId, ["admin"]);
    const { totalCents } = (await tripDoor.getTripPage(first.tripId)).money;
    await recordManualPayment({
      tripId: first.tripId,
      amountCents: totalCents,
      method: "ZELLE",
      receivedAt: new Date(),
      idempotencyKey: `key-${unique("k")}`,
    });

    session.user = sessionOf(broker.userId, ["broker"]);
    const page = await tripDoor.getTripPage(first.tripId, "broker");
    expect(page.money).toMatchObject({ status: "PAID", balanceCents: 0 });
    expect(page.card.forBroker).toMatchObject({ label: "Your commission" });
    expect(page.economics).toBeNull();
  });

  it("prices a moved trip from the rate for its new length, and leaves a length with no rate to the team", async () => {
    const boat = await makeBoat();
    await inTransaction((tx) =>
      tx.insert(boatRates).values({
        boatId: boat.boatId,
        unit: "HOUR",
        quantity: 8,
        guestPriceCents: 180_000,
        ownerNetCents: null,
      })
    );
    await brokerLogin();
    const { tripId, tripBoatId } = await brokersTrip(boat.boatId, { days: 44, send: true });
    await tripDoor.priceTrip({
      tripId,
      boats: [{ tripBoatId, charterUnitCents: 120_000 }],
      addOns: [],
    });

    // Four hours at $1,200 by hand, moved to eight: the 8-hour rate, never the old price.
    const eight = tripWindow(44, 8);
    await tripDoor.updateTripDetails({ tripId, boats: [{ tripBoatId, ...eight }] });
    expect(amountOf(await linesOf(tripId), "CHARTER")).toBe(180_000);
    expect((await tripRow(tripId))?.stage).toBe("QUOTED");

    // Five hours has no rate: the move is refused, and nothing changes.
    const before = await linesOf(tripId);
    await expect(
      tripDoor.updateTripDetails({ tripId, boats: [{ tripBoatId, ...tripWindow(44, 5) }] })
    ).rejects.toThrow(NO_RATE);
    expect(await linesOf(tripId)).toEqual(before);
    expect((await tripBoatsOf(tripId))[0].endsAt).toEqual(eight.endsAt);

    // Nor a hand price for five hours, in the composer or on save.
    const five = [{ boatId: boat.boatId, ...tripWindow(45, 5), guestCount: 6 }];
    const preview = await tripDoor.previewPrice(
      { boats: [{ ...five[0], charterUnitCents: 1_000_000 }] },
      "broker"
    );
    expect(preview.warnings.filter((w) => w.hard).map((w) => w.message)).toEqual([
      `${boat.name} ${NO_RATE}`,
    ]);
    await expect(
      tripDoor.createTrip({
        customer: newGuest(),
        boats: five,
        channel: "PHONE",
        price: { boats: [{ boatIndex: 0, charterUnitCents: 1_000_000 }], addOns: [] },
      })
    ).rejects.toThrow(NO_RATE);
  });

  it("leaves a marketplace channel, which has no service fee, to the team", async () => {
    const boat = await makeBoat();
    await brokerLogin();
    const marketplace = "Only the KOS team can log a marketplace trip.";
    await expect(
      tripDoor.createTrip({
        customer: newGuest(),
        boats: [{ boatId: boat.boatId, ...tripWindow(46), guestCount: 6 }],
        channel: "BOATSETTER",
      })
    ).rejects.toThrow(marketplace);
    const { tripId } = await brokersTrip(boat.boatId, { days: 47 });
    const before = await linesOf(tripId);
    await expect(tripDoor.updateTripDetails({ tripId, channel: "GETMYBOAT" })).rejects.toThrow(
      marketplace
    );
    expect((await tripRow(tripId))?.channel).toBe("PHONE");
    expect(await linesOf(tripId)).toEqual(before);
  });

  it("says a boat is busy without naming a trip that isn't theirs", async () => {
    const boat = await makeBoat();
    const admin = await makeStaff();
    const window = tripWindow(48);
    await runUseCase(
      createTripUseCase,
      {
        customer: newGuest(),
        boats: [{ boatId: boat.boatId, ...window, guestCount: 6 }],
        channel: "PHONE",
        send: { email: false, sms: false },
      },
      admin.actor
    );
    const boats = [{ boatId: boat.boatId, ...window, guestCount: 6 }];
    await brokerLogin();
    const busy = async (portal: "admin" | "broker") =>
      (await tripDoor.previewPrice({ boats }, portal)).warnings.find((w) => w.code === "BUSY")
        ?.message;
    expect(await busy("broker")).toBe(`${boat.name} is already busy then.`);
    session.user = sessionOf(admin.userId, ["admin"]);
    expect(await busy("admin")).toMatch(/is already busy then \(KOS-\d+\)\.$/);
  });
});

describe("The team's doors", () => {
  it("refuse a broker on their own trip, and change nothing", async () => {
    const boat = await makeBoat();
    const broker = await brokerLogin();
    const { tripId, tripBoatId } = await brokersTrip(boat.boatId, { send: true });
    const before = await tripRow(tripId);
    const key = `key-${unique("k")}`;

    const refusals: [string, () => Promise<unknown>][] = [
      ["claim", () => claimTripFromBoard(tripId)],
      ["owner's yes", () => tripDoor.answerForOwner({ tripBoatId, via: "PHONE", answer: "YES" })],
      ["Ask again", () => tripDoor.askOwnerAgain({ tripBoatId })],
      ["captain", () => tripDoor.assignCaptain({ tripBoatId, captainUserId: null })],
      ["crew", () => tripDoor.setCrew({ tripBoatId, crew: [] })],
      [
        "record a payment",
        () =>
          recordManualPayment({
            tripId,
            amountCents: 10_000,
            method: "ZELLE",
            receivedAt: new Date(),
            idempotencyKey: key,
          }),
      ],
      ["pay later", () => tripDoor.reserveWithoutPayment({ tripId, reason: "Pays on the day" })],
      ["Brought by", () => tripDoor.setBroughtBy({ tripId, brokerId: null })],
      ["lost", () => tripDoor.markTripLost({ tripId, reason: "PRICE" })],
      ["no-show", () => tripDoor.markNoShow(tripId)],
      ["reopen", () => tripDoor.reopenTrip(tripId)],
      [
        "cancel",
        () =>
          tripDoor.cancelAndRefund({
            tripId,
            reason: "GUEST",
            refundCents: 0,
            idempotencyKey: key,
          }),
      ],
      ["payment schedule", () => tripDoor.setPaymentSchedule({ tripId, depositBps: 2_500 })],
      ["costs", () => tripDoor.setTripCosts({ tripId, costs: [] })],
      ["owner pay", () => tripDoor.setOwnerPay({ tripBoatId, ownerPayCents: 1 })],
    ];
    for (const [what, door] of refusals) {
      await expect(door(), what).rejects.toThrow(TEAM_ONLY);
    }
    // The captain and crew pickers are the team's too.
    await expect(getCaptainChoices({ tripBoatId })).rejects.toBeInstanceOf(AccessDenied);
    await expect(getCrewOptions()).rejects.toBeInstanceOf(AccessDenied);
    // Their own trip page doesn't ask for them.
    expect((await tripDoor.getTripPage(tripId, "broker")).viewer).toMatchObject({
      canEdit: false,
      canConfirm: false,
      canMarkLost: false,
      canDiscount: false,
      canRecordPayments: false,
    });

    expect(await tripRow(tripId)).toEqual(before);
    expect(before).toMatchObject({ stage: "QUOTED", staffUserId: broker.userId });
  });
});

describe("The broker's scope", () => {
  it("never opens a trip or lead nobody has yet", async () => {
    const boat = await makeBoat();
    const admin = await makeStaff();
    const free = await runUseCase(
      createTripUseCase,
      {
        customer: newGuest(),
        boats: [{ boatId: boat.boatId, ...tripWindow(31), guestCount: 6 }],
        channel: "PHONE",
      },
      admin.actor
    );
    await inTransaction((tx) =>
      tx.update(trips).set({ staffUserId: null }).where(eq(trips.id, free.tripId))
    );
    const lead = await runUseCase(
      submitInquiry,
      { contact: { ...newGuest(), source: "inquiry" }, channel: "WEBSITE", websiteForm: "CONTACT" },
      systemActor("public form")
    );
    await brokerLogin();

    await expect(tripDoor.getTripPage(free.tripId, "broker")).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      tripDoor.addTripNote({ tripId: free.tripId, content: "Mine now" })
    ).rejects.toMatchObject({
      status: 404,
    });
    await expect(claimTripFromBoard(free.tripId)).rejects.toThrow(TEAM_ONLY);
    await expect(getInquiryPage(lead.inquiryId)).rejects.toMatchObject({ status: 404 });
    await expect(
      replyToLead({ inquiryId: lead.inquiryId, how: "CALL", text: "Called" })
    ).rejects.toMatchObject({
      status: 404,
    });
    await expect(claimInquiry(lead.inquiryId)).rejects.toThrow(TEAM_ONLY);
    expect((await tripRow(free.tripId))?.staffUserId).toBeNull();
  });
});

describe("The guest box", () => {
  it("finds only their own clients", async () => {
    const boat = await makeBoat();
    const admin = await makeStaff();
    const kosGuest = newGuest();
    await runUseCase(
      createTripUseCase,
      {
        customer: kosGuest,
        boats: [{ boatId: boat.boatId, ...tripWindow(33), guestCount: 6 }],
        channel: "PHONE",
      },
      admin.actor
    );
    await brokerLogin();
    const { guest: mine } = await brokersTrip(boat.boatId, { days: 34 });

    expect(await searchCustomersForComposer(kosGuest.name)).toEqual([]);
    expect(await searchCustomersForComposer(kosGuest.email)).toEqual([]);
    expect((await searchCustomersForComposer(mine.name)).map((c) => c.email)).toEqual([mine.email]);
  });

  it("refuses a known guest's email or phone, and makes, fills in or shows nothing", async () => {
    const boat = await makeBoat();
    const admin = await makeStaff();
    const kosGuest = newGuest();
    const kos = await runUseCase(
      createTripUseCase,
      {
        customer: kosGuest,
        boats: [{ boatId: boat.boatId, ...tripWindow(35), guestCount: 6 }],
        channel: "PHONE",
      },
      admin.actor
    );
    const kosCustomerId = (await tripRow(kos.tripId))!.customerId;
    const broker = await brokerLogin();
    const boats = [{ boatId: boat.boatId, ...tripWindow(36), guestCount: 6 }];

    // Their email, with a company the broker adds: refused, and the company isn't filled in.
    await expect(
      tripDoor.createTrip({
        customer: { name: "Someone", email: kosGuest.email, company: "Acme", source: "staff" },
        boats,
        channel: "PHONE",
      })
    ).rejects.toThrow(ALREADY_A_GUEST);
    // Their phone, with a new email: refused too.
    await expect(
      saveLead(
        {
          customer: {
            name: "Someone",
            email: `${unique("other")}@guests.test`,
            phone: kosGuest.phone,
            source: "staff",
          },
          channel: "PHONE",
        },
        "broker"
      )
    ).rejects.toThrow(ALREADY_A_GUEST);
    // Picked by id: as if it weren't there.
    await expect(
      tripDoor.createTrip({ customer: { customerId: kosCustomerId }, boats, channel: "PHONE" })
    ).rejects.toThrow("That customer doesn't exist.");
    const composer = await tripDoor.getComposerData({ customerId: kosCustomerId }, "broker");
    expect(composer.customer).toBeNull();

    const [kosRow] = await db.select().from(customers).where(eq(customers.id, kosCustomerId));
    expect(kosRow).toMatchObject({ name: kosGuest.name, company: null });
    expect(await db.select().from(trips).where(eq(trips.staffUserId, broker.userId))).toEqual([]);
    expect(
      await db.select().from(customers).where(eq(customers.email, kosGuest.email))
    ).toHaveLength(1);
  });

  it("reuses their own client, and changes a client only while they're theirs alone", async () => {
    const boat = await makeBoat();
    await brokerLogin();
    const first = await brokersTrip(boat.boatId, { days: 37 });
    const again = await tripDoor.createTrip({
      customer: first.guest,
      boats: [{ boatId: boat.boatId, ...tripWindow(38), guestCount: 6 }],
      channel: "PHONE",
    });
    const customerId = (await tripRow(first.tripId))!.customerId;
    expect((await tripRow(again.tripId))?.customerId).toBe(customerId);

    await updateCustomer({ customerId, patch: { company: "Acme" } });
    expect((await db.select().from(customers).where(eq(customers.id, customerId)))[0].company).toBe(
      "Acme"
    );

    // The team books them too: no longer theirs alone.
    const admin = await makeStaff();
    await runUseCase(
      createTripUseCase,
      {
        customer: { customerId },
        boats: [{ boatId: boat.boatId, ...tripWindow(39), guestCount: 6 }],
        channel: "PHONE",
      },
      admin.actor
    );
    await expect(updateCustomer({ customerId, patch: { company: "Other" } })).rejects.toThrow(
      "Only the KOS team can change this guest."
    );
  });
});

describe("A new broker login", () => {
  it("gets an outside broker record", async () => {
    const admin = await makeStaff(["admin", "superadmin"]);
    const { userId } = await brokerLogin();
    const { brokerId } = await runUseCase(ensureBrokerForUser, { userId }, admin.actor);
    const [record] = await db
      .select()
      .from(brokers)
      .where(and(eq(brokers.id, brokerId), eq(brokers.userId, userId)));
    expect(record.isTeam).toBe(false);
  });

  it("keeps a record the team took out of the pickers out when they quote; the role puts it back", async () => {
    const boat = await makeBoat();
    const broker = await brokerLogin();
    await brokersTrip(boat.boatId, { days: 49 });
    const [record] = await db.select().from(brokers).where(eq(brokers.userId, broker.userId));
    await inTransaction((tx) =>
      tx.update(brokers).set({ isActive: false }).where(eq(brokers.id, record.id))
    );
    const isActive = async () =>
      (await db.select().from(brokers).where(eq(brokers.id, record.id)))[0].isActive;

    const { tripId } = await brokersTrip(boat.boatId, { days: 50 });
    expect((await tripRow(tripId))?.broughtByBrokerId).toBe(record.id);
    expect(await isActive()).toBe(false);

    const admin = await makeStaff(["admin", "superadmin"]);
    await runUseCase(ensureBrokerForUser, { userId: broker.userId }, admin.actor);
    expect(await isActive()).toBe(true);
  });

  it("can't add a guest from People: their clients come with a trip or a lead", async () => {
    await brokerLogin();
    await expect(getAddPersonChoices()).rejects.toBeInstanceOf(AccessDenied);
    await expect(
      addGuest({ name: "Someone", email: `${unique("g")}@guests.test` })
    ).rejects.toBeInstanceOf(AccessDenied);
  });
});

describe("Team alert emails", () => {
  it("reach a broker on their own trip only about a job they can do", async () => {
    const boat = await makeBoat();
    const broker = await brokerLogin();
    const { tripId } = await brokersTrip(boat.boatId, { days: 51 });
    const [{ email }] = await db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, broker.userId));
    const key = `team:${unique("alert")}`;
    const to = async (kind: string) => {
      await alertTeam({
        kind,
        subject: kind,
        heading: kind,
        lines: [{ label: "Phone", value: "+1 305 555 0100" }],
        tripId,
        dedupeKey: `${key}:${kind}`,
      });
      return (await messagesKeyed(`${key}:${kind}:`)).map((m) => m.toAddress.toLowerCase());
    };

    // The owner's answer, owner pay, payments and refunds are the team's.
    for (const kind of ["owner_no_answer", "owner_call", "payout_overpaid", "payment_received"]) {
      expect(await to(kind), kind).not.toContain(email.toLowerCase());
    }
    // A request waiting on their reply, or a late balance, is theirs.
    expect(await to("reply_due")).toContain(email.toLowerCase());
    expect(await to("overdue")).toContain(email.toLowerCase());
  });
});
