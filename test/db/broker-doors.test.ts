import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/database/client";
import {
  addOns,
  boatRates,
  brokers,
  commissions,
  customers,
  events,
  inquiries,
  tripLines,
  trips,
  users,
} from "@/database/schema";
import { listBrokers } from "@/features/commissions/queries/brokers.reads";
import { ensureBrokerForUser } from "@/features/commissions/use-cases/ensure-broker-for-user";
import { submitInquiry } from "@/features/inquiries/use-cases";
import { alertTeam } from "@/features/messaging/alerts";
import { createTrip as createTripUseCase } from "@/features/trips/use-cases/create-trip";
import { reserveWithoutPayment as reserveUseCase } from "@/features/trips/use-cases/reserve-without-payment";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { systemActor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, RuleError } from "@/shared/lib/errors";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  brokerLogin,
  makeBoat,
  makeBroker,
  makeClient,
  makeGuest,
  makeOwner,
  makeQuotedTrip,
  makeStaff,
  messagesKeyed,
  newPhone,
  RATE,
  sessionOf,
  tripBoatsOf,
  tripRow,
  tripWindow,
  unique,
} from "./setup";

/**
 * An outside broker quotes for their own clients (BUSINESS-RULES 13.3–13.5,
 * permissions.ts, section 9), through the real doors.
 * - They still build and send a quote: a new client, linked to their broker
 *   record, the rate card plus an add-on, the trip assigned to them.
 * - Their own lead becomes a trip of theirs; a marketplace lead of their
 *   client is the team's, and only a super admin gives it to them. They pick
 *   their own client by id, and see a paid trip with their commission and
 *   the client paid on their Clients.
 * - They change their trip only until it's booked, price it at the rate card
 *   or above (a moved trip from the new length's rate; a length with no rate
 *   is the team's), log no marketplace trip or lead, and give no discount.
 * - The team's doors refuse them, and nothing changes: claiming, the owner's
 *   yes, Ask again, captain, crew, payments, lost, no-show, reopen, cancel.
 * - A trip or lead nobody has yet isn't theirs to open: no pool.
 * - The guest box: only their own clients; anyone else's email or phone is
 *   refused, another broker's client's too, and they change their client's
 *   details while the client has no login of their own.
 * - A broker whose record the team retired quotes no more until the role
 *   puts it back.
 * - Team alert emails reach them only about a job they can do; a trip or a
 *   lead they add alerts the team, not them.
 * - A broker record with no login: a super admin deactivates it (off Broker
 *   rates, logged), reactivates it, and deletes it only while it has no
 *   commissions and no clients; a record with a login, an admin and a
 *   broker are refused.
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
const { getMyClients } = await import("@/features/customers/clients.data");
const { addGuest, getAddPersonChoices } = await import("@/features/people/people.data");
const { deleteBrokerRecord, setBrokerRecordActive } = await import(
  "@/features/commissions/brokers.data"
);

const TEAM_ONLY = "Only the KOS team can do that.";
const ALREADY_A_GUEST = "Already a KOS guest. Ask the team.";
const NO_RATE = "has no rate for a trip this long: only the KOS team can price it.";
const ALERTS = "alerts@kos.test";

const savedAlertEmail = process.env.ADMIN_ALERT_EMAIL;
beforeAll(() => {
  process.env.ADMIN_ALERT_EMAIL = ALERTS;
});
afterAll(() => {
  if (savedAlertEmail === undefined) delete process.env.ADMIN_ALERT_EMAIL;
  else process.env.ADMIN_ALERT_EMAIL = savedAlertEmail;
});

/** An outside broker with a broker record (makeBroker), signed in. */
async function signedInBroker(
  o: Parameters<typeof makeBroker>[0] = {}
): Promise<Awaited<ReturnType<typeof makeBroker>>> {
  const broker = await makeBroker(o);
  session.user = sessionOf(broker.userId, ["broker"]);
  return broker;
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
  return { name: `Guest ${n}`, email: `${n}@guests.test`, phone: newPhone(), source: "staff" };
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
  it("builds and sends a quote for a new client of theirs: the rate card plus an add-on", async () => {
    const boat = await makeBoat();
    const addOnId = await makeAddOn();
    const broker = await signedInBroker();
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
      price: { addOns: [addOn] },
      send: { email: true, sms: false },
    });

    // The guest is their client now, and the trip theirs.
    const trip = await tripRow(made.tripId);
    expect(trip).toMatchObject({ stage: "QUOTED", staffUserId: broker.userId });
    const [client] = await db.select().from(customers).where(eq(customers.id, trip!.customerId));
    expect(client).toMatchObject({ email: guest.email, brokerId: broker.brokerId });
    const [linked] = await db
      .select()
      .from(events)
      .where(
        and(eq(events.customerId, client.id), eq(events.type, EVENT_TYPES.CUSTOMER_BROKER_SET))
      );
    expect(linked).toMatchObject({
      summary: `Client of ${broker.name}`,
      before: { brokerId: null },
      after: { brokerId: broker.brokerId },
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
    await signedInBroker();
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
    await signedInBroker();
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
    await signedInBroker();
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

  it("turns their own lead into a trip of theirs; their client's marketplace lead is the team's", async () => {
    const boat = await makeBoat();
    const broker = await signedInBroker();
    const admin = await makeStaff();
    const owner = await makeStaff(["admin", "superadmin"]);

    // Their own lead, for a new client: saved, answered, then built into a trip.
    const guest = newGuest();
    const own = await saveLead({ customer: guest, channel: "PHONE" }, "broker");
    const [lead] = await db.select().from(inquiries).where(eq(inquiries.id, own.inquiryId));
    expect(lead.staffUserId).toBe(broker.userId);
    const [client] = await db.select().from(customers).where(eq(customers.id, lead.customerId));
    expect(client.brokerId).toBe(broker.brokerId);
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
    expect(await tripRow(ownTrip.tripId)).toMatchObject({
      staffUserId: broker.userId,
      customerId: client.id,
    });

    // The same client on Boatsetter: KOS's, so it stays Unassigned, out of their sight.
    const given = await runUseCase(
      submitInquiry,
      {
        contact: { name: guest.name, email: guest.email, source: "inquiry" },
        channel: "BOATSETTER",
      },
      systemActor("marketplace email")
    );
    const [marketplace] = await db
      .select()
      .from(inquiries)
      .where(eq(inquiries.id, given.inquiryId));
    expect(marketplace).toMatchObject({ customerId: client.id, staffUserId: null });
    await expect(getInquiryPage(given.inquiryId)).rejects.toMatchObject({ status: 404 });

    // Giving it to them moves commission: an admin can't, a super admin can.
    session.user = sessionOf(admin.userId, ["admin"]);
    await expect(assignInquiry(given.inquiryId, broker.userId)).rejects.toThrow(
      "Only a super admin can move a trip or lead to or from a broker."
    );
    session.user = sessionOf(owner.userId, ["admin", "superadmin"]);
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
      channel: "BOATSETTER",
    });
  });

  it("picks their own client by id, and sees the trip paid, with their commission and on Clients", async () => {
    const boat = await makeBoat();
    const broker = await signedInBroker();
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

    // Their Clients: the client's next trip, paid, in the Trips list's words; no commission.
    const { clients } = await getMyClients();
    const row = clients.find((c) => c.customerId === customerId);
    expect(row).toMatchObject({ trips: 2, trip: { tripId: first.tripId, paid: "PAID" } });
    expect(JSON.stringify(clients)).not.toMatch(/commission/i);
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
    await signedInBroker();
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

  it("leaves a marketplace channel, which has no service fee, to the team: its trips and leads", async () => {
    const boat = await makeBoat();
    const broker = await signedInBroker();
    const marketplace = "Only the KOS team can log a marketplace trip.";
    await expect(
      tripDoor.createTrip({
        customer: newGuest(),
        boats: [{ boatId: boat.boatId, ...tripWindow(46), guestCount: 6 }],
        channel: "BOATSETTER",
      })
    ).rejects.toThrow(marketplace);
    // Nor a lead on one, even for their own client: it could become a trip without the fee.
    const client = await makeClient(broker.brokerId);
    await expect(
      saveLead({ customer: { customerId: client.customerId }, channel: "BOATSETTER" }, "broker")
    ).rejects.toThrow(marketplace);
    expect(
      await db.select().from(inquiries).where(eq(inquiries.customerId, client.customerId))
    ).toEqual([]);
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
    await signedInBroker();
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
    const broker = await signedInBroker();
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
    await signedInBroker();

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
  it("finds only their own clients, never KOS's guests or another broker's", async () => {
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
    const other = await makeBroker();
    const theirs = await makeClient(other.brokerId);
    await signedInBroker();
    const { guest: mine } = await brokersTrip(boat.boatId, { days: 34 });

    for (const text of [kosGuest.name, kosGuest.email, theirs.name, theirs.email, theirs.phone]) {
      expect(await searchCustomersForComposer(text), text).toEqual([]);
    }
    expect((await searchCustomersForComposer(mine.name)).map((c) => c.email)).toEqual([mine.email]);
    // Another broker's client by id: as if it weren't there.
    await expect(
      tripDoor.createTrip({
        customer: { customerId: theirs.customerId },
        boats: [{ boatId: boat.boatId, ...tripWindow(35), guestCount: 6 }],
        channel: "PHONE",
      })
    ).rejects.toThrow("That customer doesn't exist.");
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
    const broker = await signedInBroker();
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

    // Another broker's client: refused in the same words, naming nobody.
    const other = await makeBroker();
    const theirs = await makeClient(other.brokerId);
    await expect(
      tripDoor.createTrip({
        customer: { name: "Someone", phone: theirs.phone, source: "staff" },
        boats,
        channel: "PHONE",
      })
    ).rejects.toThrow(ALREADY_A_GUEST);

    const [kosRow] = await db.select().from(customers).where(eq(customers.id, kosCustomerId));
    expect(kosRow).toMatchObject({ name: kosGuest.name, company: null, brokerId: null });
    expect(await db.select().from(trips).where(eq(trips.staffUserId, broker.userId))).toEqual([]);
    expect(
      await db.select().from(customers).where(eq(customers.brokerId, broker.brokerId))
    ).toEqual([]);
    expect(
      await db.select().from(customers).where(eq(customers.email, kosGuest.email))
    ).toHaveLength(1);
  });

  it("reuses their own client, and changes their details while the client has no login", async () => {
    const boat = await makeBoat();
    await signedInBroker();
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

    // The team books them too: still their client, and still theirs to change.
    const admin = await makeStaff();
    const booked = await runUseCase(
      createTripUseCase,
      {
        customer: { customerId },
        boats: [{ boatId: boat.boatId, ...tripWindow(39), guestCount: 6 }],
        channel: "PHONE",
      },
      admin.actor
    );
    expect((await tripRow(booked.tripId))?.staffUserId).toBe(
      (await tripRow(first.tripId))?.staffUserId
    );
    await updateCustomer({ customerId, patch: { company: "Acme Two" } });

    // Once the client signs up, their details are theirs and the team's.
    const login = await makeGuest();
    await inTransaction((tx) =>
      tx.update(customers).set({ userId: login.userId }).where(eq(customers.id, customerId))
    );
    await expect(updateCustomer({ customerId, patch: { company: "Other" } })).rejects.toThrow(
      "Only the KOS team can change this guest."
    );
  });
});

describe("A new broker login", () => {
  it("gets an outside broker record; an admin's is a team record, since admins never earn", async () => {
    const admin = await makeStaff(["admin", "superadmin"]);
    const { userId } = await brokerLogin();
    const { brokerId } = await runUseCase(ensureBrokerForUser, { userId }, admin.actor);
    const [record] = await db
      .select()
      .from(brokers)
      .where(and(eq(brokers.id, brokerId), eq(brokers.userId, userId)));
    expect(record.isTeam).toBe(false);

    const staff = await makeStaff(["admin", "broker"]);
    const team = await runUseCase(ensureBrokerForUser, { userId: staff.userId }, admin.actor);
    const [teamRecord] = await db.select().from(brokers).where(eq(brokers.id, team.brokerId));
    expect(teamRecord).toMatchObject({ userId: staff.userId, isTeam: true });
  });

  it("quotes no more once the team retires their record, until the role puts it back", async () => {
    const boat = await makeBoat();
    const broker = await signedInBroker();
    await brokersTrip(boat.boatId, { days: 49 });
    await inTransaction((tx) =>
      tx.update(brokers).set({ isActive: false }).where(eq(brokers.id, broker.brokerId))
    );
    const isActive = async () =>
      (await db.select().from(brokers).where(eq(brokers.id, broker.brokerId)))[0].isActive;

    await expect(brokersTrip(boat.boatId, { days: 50 })).rejects.toThrow(TEAM_ONLY);
    expect(await isActive()).toBe(false);

    const admin = await makeStaff(["admin", "superadmin"]);
    await runUseCase(ensureBrokerForUser, { userId: broker.userId }, admin.actor);
    expect(await isActive()).toBe(true);
    await brokersTrip(boat.boatId, { days: 50 });
  });

  it("can't add a guest from People: Add client is their door", async () => {
    await signedInBroker();
    await expect(getAddPersonChoices()).rejects.toBeInstanceOf(AccessDenied);
    await expect(
      addGuest({ name: "Someone", email: `${unique("g")}@guests.test` })
    ).rejects.toBeInstanceOf(AccessDenied);
  });
});

describe("A broker record with no login", () => {
  /** A record from before every broker signed in. */
  async function loginlessRecord(): Promise<{ id: string; name: string }> {
    const name = `Coastline ${unique("agency")}`;
    const [row] = await inTransaction((tx) =>
      tx.insert(brokers).values({ name }).returning({ id: brokers.id })
    );
    return { id: row.id, name };
  }
  const record = async (id: string) =>
    (await db.select().from(brokers).where(eq(brokers.id, id)))[0] ?? null;
  const onRates = async (id: string) => (await listBrokers(db)).some((b) => b.id === id);
  const deletedLines = (by: string) =>
    db
      .select({ summary: events.summary, data: events.data })
      .from(events)
      .where(and(eq(events.subjectUserId, by), eq(events.type, EVENT_TYPES.PERSON_DELETED)));

  it("is deactivated and reactivated by a super admin, off Broker rates meanwhile, and logged", async () => {
    const founder = await makeStaff(["admin", "superadmin"]);
    const { id, name } = await loginlessRecord();
    session.user = sessionOf(founder.userId, ["admin", "superadmin"]);

    await setBrokerRecordActive(id, false);
    expect(await record(id)).toMatchObject({ isActive: false });
    expect(await onRates(id)).toBe(false);
    await setBrokerRecordActive(id, true);
    expect(await record(id)).toMatchObject({ isActive: true });
    expect(await onRates(id)).toBe(true);

    const logged = await db
      .select({ summary: events.summary, before: events.before, after: events.after })
      .from(events)
      .where(and(eq(events.subjectUserId, founder.userId), eq(events.type, EVENT_TYPES.BROKER_CHANGED)));
    expect(logged.map((e) => e.summary).sort()).toEqual(
      [`Broker changed on ${name}: deactivated`, `Broker changed on ${name}: reactivated`].sort()
    );
  });

  it("is deleted by a super admin only while it has no commissions and no clients", async () => {
    const founder = await makeStaff(["admin", "superadmin"]);
    const empty = await loginlessRecord();
    const withClient = await loginlessRecord();
    await makeClient(withClient.id);
    const withCommission = await loginlessRecord();
    const staff = await makeStaff();
    const trip = (await makeQuotedTrip(staff.actor, (await makeBoat()).boatId)).tripId;
    await inTransaction((tx) =>
      tx.insert(commissions).values({
        tripId: trip,
        brokerId: withCommission.id,
        role: "BROUGHT",
        rateBps: 1000,
        amountCents: 2_000,
        status: "CANCELLED",
      })
    );

    session.user = sessionOf(founder.userId, ["admin", "superadmin"]);
    await expect(deleteBrokerRecord(withClient.id)).rejects.toThrow(
      "They have clients: move or unlink them first."
    );
    await expect(deleteBrokerRecord(withCommission.id)).rejects.toThrow(
      "They have commissions, so their record stays. Deactivate them instead."
    );
    expect(await record(withClient.id)).not.toBeNull();
    expect(await record(withCommission.id)).not.toBeNull();

    await deleteBrokerRecord(empty.id);
    expect(await record(empty.id)).toBeNull();
    expect(await deletedLines(founder.userId)).toEqual([
      { summary: `Deleted ${empty.name}`, data: { kind: "broker", brokerId: empty.id, name: empty.name } },
    ]);
  });

  it("refuses an admin, a broker, and a record with a login", async () => {
    const { id } = await loginlessRecord();
    const admin = await makeStaff(["admin"]);
    session.user = sessionOf(admin.userId, ["admin"]);
    await expect(setBrokerRecordActive(id, false)).rejects.toBeInstanceOf(AccessDenied);
    await expect(deleteBrokerRecord(id)).rejects.toBeInstanceOf(AccessDenied);
    await signedInBroker();
    await expect(deleteBrokerRecord(id)).rejects.toBeInstanceOf(AccessDenied);
    expect(await record(id)).toMatchObject({ isActive: true });

    const broker = await makeBroker();
    const founder = await makeStaff(["admin", "superadmin"]);
    session.user = sessionOf(founder.userId, ["admin", "superadmin"]);
    await expect(setBrokerRecordActive(broker.brokerId, false)).rejects.toThrow(
      "They sign in: deactivate their login instead."
    );
    await expect(deleteBrokerRecord(broker.brokerId)).rejects.toThrow(
      "They sign in: delete their login instead."
    );
    expect(await record(broker.brokerId)).toMatchObject({ isActive: true, userId: broker.userId });
  });
});

describe("Team alert emails", () => {
  it("reach a broker on their own trip only about a job they can do", async () => {
    const boat = await makeBoat();
    const broker = await signedInBroker();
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

  it("tell the team, never the broker, about a trip or a lead the broker adds", async () => {
    const boat = await makeBoat();
    const broker = await signedInBroker();
    const to = async (key: string) =>
      (await messagesKeyed(key)).map((m) => m.toAddress.toLowerCase());

    const { tripId } = await brokersTrip(boat.boatId, { days: 52, send: true });
    const [alert] = await messagesKeyed(`team:broker_trip:${tripId}:`);
    expect(alert).toMatchObject({
      template: "team.alert",
      subject: expect.stringContaining(broker.name),
    });
    expect(await to(`team:broker_trip:${tripId}:`)).toEqual([ALERTS]);

    const lead = await saveLead({ customer: newGuest(), channel: "PHONE" }, "broker");
    expect(await to(`team:new_inquiry:${lead.inquiryId}:`)).toEqual([ALERTS]);

    // A lead an admin logs for their client is the broker's, and they hear about it.
    const admin = await makeStaff();
    session.user = sessionOf(admin.userId, ["admin"]);
    const customerId = (await tripRow(tripId))!.customerId;
    const logged = await saveLead({ customer: { customerId }, channel: "INSTAGRAM" });
    const [given] = await db.select().from(inquiries).where(eq(inquiries.id, logged.inquiryId));
    expect(given.staffUserId).toBe(broker.userId);
    expect((await to(`team:new_inquiry:${logged.inquiryId}:`)).sort()).toEqual(
      [ALERTS, broker.email].sort()
    );
    // An admin's own trip for KOS's guest sends no broker_trip.
    const kos = await runUseCase(
      createTripUseCase,
      {
        customer: newGuest(),
        boats: [{ boatId: boat.boatId, ...tripWindow(53), guestCount: 6 }],
        channel: "PHONE",
      },
      admin.actor
    );
    expect(await messagesKeyed(`team:broker_trip:${kos.tripId}:`)).toEqual([]);
  });
});
