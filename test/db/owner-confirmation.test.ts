/**
 * Owner confirmation, end to end (PORTALS 7, 10.1 rows 6–19), against a real
 * database: the ask and its hold, the quote sent with the ask, paying before
 * the yes, the ask after payment and nothing recorded on its own, the
 * reminder and the deadline in the tick, a late yes, a no with blocks,
 * asking again, an owner's STOP, and the cancel notice.
 * Mail goes to the outbox; texts never leave (ALLOW_REAL_SMS is never set).
 */
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { boatRates, ownerAccountMembers, ownerAccounts, tripBoats, users } from "@/database/schema";
import { recordSmsKeyword } from "@/features/customers/use-cases";
import { ownerAskJobs } from "@/features/jobs/jobs/owner-asks";
import { ownerRecipients } from "@/features/owner-accounts/queries/owner-recipients.reads";
import { recordManualPayment } from "@/features/payments/use-cases/record-manual-payment";
import { sweepExpiredHolds } from "@/features/availability/use-cases/sweep-expired-holds";
import { ownerAnswerUrl, ownerLinkSeed } from "@/features/trips/owner-link";
import {
  answerByLink,
  answerForOwner,
  answerInPortal,
  askOwnerAgain,
} from "@/features/trips/use-cases/answer-owner";
import { createTrip } from "@/features/trips/use-cases/create-trip";
import { cancelTrip } from "@/features/trips/use-cases/cancel-trip";
import { requestToBook } from "@/features/trips/use-cases/request-to-book";
import { updateTripDetails } from "@/features/trips/use-cases/update-trip-details";
import type { OwnerCharterNote } from "@/features/messaging/templates/owner";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { systemActor, type OwnerActor } from "@/shared/lib/auth/actor";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  busyRowsOf,
  DEPOSIT_CENTS,
  eventsOf,
  makeBoat,
  makeGuest,
  makeQuotedTrip,
  makeStaff,
  messagesKeyed,
  openCheckout,
  outside,
  TOTAL_CENTS,
  tripBoatsOf,
  tripRow,
  tripWindow,
  unique,
  TICKED,
} from "./setup";

const HOUR = 3_600_000;
const LINK = systemActor("owner-link");

beforeAll(() => {
  // The link's HMAC needs a secret; off production a development one stands in.
  delete process.env.ALLOW_REAL_SMS;
});

/** 11 AM in Miami today (EST): inside texting hours, so the ask's text goes at once. */
function daytime(): Date {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 16, 0, 0));
}

/** An owner who asks, with a contact email and phone, agreed to texts. */
async function askingOwner(o: { texts?: boolean } = {}) {
  const name = unique("bayview");
  const phone = `+1305${String(Math.floor(1_000_000 + Math.random() * 8_999_999))}`;
  const [row] = await inTransaction((tx) =>
    tx
      .insert(ownerAccounts)
      .values({
        name: `Bayview ${name}`,
        payoutMethod: "ZELLE",
        zelleContact: "owner@owners.test",
        contactEmail: `${name}@owners.test`,
        contactPhone: phone,
        smsConsentAt: o.texts === false ? null : new Date(),
      })
      .returning({ id: ownerAccounts.id })
  );
  const boat = await makeBoat({ ownerAccountId: row.id });
  return { ownerAccountId: row.id, email: `${name}@owners.test`, phone, boat };
}

/** A website request on the owner's boat, made at `now`. */
async function websiteRequest(boatId: string, now: Date, window = tripWindow(30)) {
  const guest = await makeGuest();
  const made = await runUseCase(
    requestToBook,
    {
      boat: { boatId, ...window, guestCount: 6 },
      addOns: [],
      expectedTotalCents: TOTAL_CENTS,
      terms: TICKED,
    },
    guest.actor,
    { now }
  );
  const [tb] = await tripBoatsOf(made.tripId);
  return { ...made, guest, tripBoatId: tb.id, window };
}

/** The token of the trip boat's link as it is now. */
async function tokenOf(tripBoatId: string): Promise<string> {
  const [tb] = await db.select().from(tripBoats).where(eq(tripBoats.id, tripBoatId));
  const seed = ownerLinkSeed(tb);
  if (!seed) throw new Error("No ask went out");
  return ownerAnswerUrl(seed).split("/o/")[1];
}

describe("the ask (7.2–7.5)", () => {
  it("asks the owner of a website request at once, holds the date, and tells the guest when", async () => {
    const owner = await askingOwner();
    const t0 = daytime();
    const req = await websiteRequest(owner.boat.boatId, t0);

    const [tb] = await tripBoatsOf(req.tripId);
    expect(tb.ownerAskedAt?.getTime()).toBe(t0.getTime());
    // 30 days out: the 24-hour setting.
    expect(tb.ownerAnswerDueAt?.getTime()).toBe(t0.getTime() + 24 * HOUR);
    expect((await tripRow(req.tripId))?.stage).toBe("REQUESTED");
    const [hold] = await busyRowsOf(owner.boat.boatId);
    expect(hold).toMatchObject({ kind: "QUOTE_HOLD", tripBoatId: tb.id });
    expect(hold.expiresAt?.getTime()).toBe(t0.getTime() + 26 * HOUR);

    const key = `owner_ask:${tb.id}:${t0.toISOString()}`;
    const rows = await messagesKeyed(key);
    expect(rows.find((r) => r.channel === "EMAIL")).toMatchObject({
      template: "owner.confirm_request",
      toAddress: owner.email,
      status: "SENT",
    });
    // The owner agreed to texts; off production a text is recorded and never sent.
    expect(rows.find((r) => r.channel === "SMS")).toMatchObject({
      toAddress: owner.phone,
      status: "SKIPPED",
      skippedReason: "not_production",
    });
    expect(outside.texts).toEqual([]);
    const [received] = await messagesKeyed(`request_received:${req.tripId}`);
    const hearBy = (received.data as { payload: { hearBy: string } }).payload.hearBy;
    expect(hearBy).toBe(tb.ownerAnswerDueAt?.toISOString());
    expect((await eventsOf(req.tripId, EVENT_TYPES.OWNER_ASKED))[0].summary).toMatch(
      /^Asked Bayview .* by email and text · answer by/
    );
  });

  it("sends the quote on the owner's yes by link, and the guest may pay", async () => {
    const owner = await askingOwner();
    const t0 = daytime();
    const req = await websiteRequest(owner.boat.boatId, t0);
    await expect(openCheckout(req.tripId, req.guest.actor, "DEPOSIT")).rejects.toThrow();

    const token = await tokenOf(req.tripBoatId);
    const yes = await runUseCase(answerByLink, { token, answer: "YES" }, LINK, {
      now: new Date(t0.getTime() + HOUR),
    });
    expect(yes).toMatchObject({ outcome: "YES", quoteSent: true });
    const [tb] = await tripBoatsOf(req.tripId);
    expect(tb).toMatchObject({ ownerAnsweredVia: "LINK", ownerConfirmedByUserId: null });
    expect((await tripRow(req.tripId))?.stage).toBe("QUOTED");
    expect(await messagesKeyed(`trip_link:${req.tripId}:`)).toHaveLength(1);
    // The same answer again reads "already", and writes nothing.
    expect(await runUseCase(answerByLink, { token, answer: "YES" }, LINK)).toMatchObject({
      outcome: "ALREADY",
      answer: "YES",
      via: "LINK",
    });
    const { paymentId } = await openCheckout(req.tripId, req.guest.actor, "DEPOSIT");
    expect(paymentId).toBeTruthy();
  });

  it("asks at once even before the owner's pay is set, with no You'd earn (B33)", async () => {
    const owner = await askingOwner();
    await inTransaction((tx) =>
      tx.update(boatRates).set({ ownerNetCents: null }).where(eq(boatRates.boatId, owner.boat.boatId))
    );
    const req = await websiteRequest(owner.boat.boatId, daytime());
    const [tb] = await tripBoatsOf(req.tripId);
    expect(tb.ownerPayCents).toBeNull();
    expect(tb.ownerAskedAt?.getTime()).toBe(daytime().getTime());
    const rows = await messagesKeyed(`owner_ask:${tb.id}:`);
    expect(rows.map((r) => r.channel).sort()).toEqual(["EMAIL", "SMS"]);
    for (const r of rows) {
      expect((r.data as { payload: { charter: OwnerCharterNote } }).payload.charter.payCents).toBeNull();
    }
  });

  it("asks nobody by link for a KOS fleet boat: staff call its owner", async () => {
    const req = await websiteRequest((await makeBoat()).boatId, daytime());
    const [tb] = await tripBoatsOf(req.tripId);
    expect(tb).toMatchObject({ ownerAskedAt: null, ownerAnswerDueAt: null });
    expect(await messagesKeyed(`owner_ask:${tb.id}:`)).toEqual([]);
    const [received] = await messagesKeyed(`request_received:${req.tripId}`);
    expect((received.data as { payload: { hearBy: string | null } }).payload.hearBy).toBeNull();
  });
});

describe("Ask {owner} and send (7.2.2, B36)", () => {
  it("sends the quote at once and asks the owner with it; the guest may pay before the yes", async () => {
    const staff = await makeStaff();
    const guest = await makeGuest();
    const owner = await askingOwner();
    const window = tripWindow(30);
    const made = await runUseCase(
      createTrip,
      {
        customer: { name: "Test Guest", email: `${unique("customer")}@guests.test`, source: "staff" },
        boats: [{ boatId: owner.boat.boatId, ...window, guestCount: 6 }],
        source: "PHONE",
        send: { email: true, sms: false },
      },
      staff.actor,
      { now: daytime() }
    );
    expect((await tripRow(made.tripId))?.stage).toBe("QUOTED");
    const [tb] = await tripBoatsOf(made.tripId);
    expect(tb.ownerAskedAt?.getTime()).toBe(daytime().getTime());
    expect(tb.ownerAnswerDueAt).toBeInstanceOf(Date);
    expect(tb.ownerConfirmedAt).toBeNull();
    // One hold, the quote's.
    expect(await busyRowsOf(owner.boat.boatId)).toEqual([expect.objectContaining({ kind: "QUOTE_HOLD" })]);
    expect(await messagesKeyed(`trip_link:${made.tripId}:`)).toHaveLength(1);
    const ask = (await messagesKeyed(`owner_ask:${tb.id}:`)).find((m) => m.channel === "EMAIL");
    expect((ask?.data as { payload: { charter: OwnerCharterNote } }).payload.charter.booked).toBe(false);
    expect((await openCheckout(made.tripId, guest.actor, "DEPOSIT")).paymentId).toBeTruthy();

    // A manager in the portal may answer: confirming involves no money (4.3).
    const someone = await makeGuest();
    const manager: OwnerActor = {
      kind: "OWNER",
      userId: someone.userId,
      ownerAccountId: owner.ownerAccountId,
      role: "MANAGER",
    };
    const stranger: OwnerActor = { ...manager, ownerAccountId: (await askingOwner()).ownerAccountId };
    await expect(
      runUseCase(answerInPortal, { tripBoatId: tb.id, answer: "YES" }, stranger)
    ).rejects.toThrow("That charter isn't there.");
    expect(await runUseCase(answerInPortal, { tripBoatId: tb.id, answer: "YES" }, manager)).toMatchObject({
      outcome: "YES",
      quoteSent: false,
    });
    expect((await tripRow(made.tripId))?.stage).toBe("QUOTED");
    const [after] = await tripBoatsOf(made.tripId);
    expect(after).toMatchObject({ ownerAnsweredVia: "PORTAL", ownerConfirmedByUserId: someone.userId });
    expect(await messagesKeyed(`trip_link:${made.tripId}:`)).toHaveLength(1);
  });

  it("never asks a KOS fleet boat by link; staff's OK on the send covers it", async () => {
    const staff = await makeStaff();
    const fleet = await makeBoat();
    const send = async (ownerOk?: { via: "PHONE" }) =>
      runUseCase(
        createTrip,
        {
          customer: { name: "Test Guest", email: `${unique("customer")}@guests.test`, source: "staff" },
          boats: [{ boatId: fleet.boatId, ...tripWindow(30 + (ownerOk ? 1 : 0)), guestCount: 6 }],
          source: "PHONE",
          send: { email: false, sms: false },
          ownerOk,
        },
        staff.actor,
        { now: daytime() }
      );
    const [unasked] = await tripBoatsOf((await send()).tripId);
    expect(unasked).toMatchObject({ ownerAskedAt: null, ownerConfirmedAt: null });
    expect(await messagesKeyed(`owner_ask:${unasked.id}:`)).toEqual([]);
    const [recorded] = await tripBoatsOf((await send({ via: "PHONE" })).tripId);
    expect(recorded).toMatchObject({ ownerAnsweredVia: "PHONE", ownerAskedAt: null });
    expect(recorded.ownerConfirmedAt).toBeInstanceOf(Date);
  });
});

describe("paying before the owner answers (B36)", () => {
  it("takes the deposit while the owner is asked again, and holds it once the owner says no", async () => {
    const staff = await makeStaff();
    const guest = await makeGuest();
    const owner = await askingOwner();
    const trip = await makeQuotedTrip(staff.actor, owner.boat.boatId);
    // A new time clears the OK and asks again (7.2.3): the trip stays Quoted.
    const later = tripWindow(31);
    await runUseCase(
      updateTripDetails,
      { tripId: trip.tripId, boats: [{ tripBoatId: trip.tripBoatId, ...later }] },
      staff.actor,
      { now: daytime() }
    );
    const [tb] = await tripBoatsOf(trip.tripId);
    expect(tb.ownerConfirmedAt).toBeNull();
    expect(tb.ownerAskedAt?.getTime()).toBe(daytime().getTime());
    const asked = (await eventsOf(trip.tripId, EVENT_TYPES.OWNER_ASKED))[0];
    expect((asked.data as { changed: string }).changed).toMatch(/^was .*, now /);
    expect((await openCheckout(trip.tripId, guest.actor, "DEPOSIT")).paymentId).toBeTruthy();

    // A no before anything is paid: the guest can't pay for a boat that can't go.
    await runUseCase(
      answerByLink,
      { token: await tokenOf(tb.id), answer: "NO", reason: "OWNER_USE", blockDates: false },
      LINK
    );
    await expect(openCheckout(trip.tripId, guest.actor, "DEPOSIT")).rejects.toThrow(
      "The boat can't make this date. We're finding you options."
    );
  });
});

describe("after payment (7.11, B33): nothing is recorded on its own", () => {
  const pay = (staff: Awaited<ReturnType<typeof makeStaff>>, tripId: string, now?: Date) =>
    runUseCase(
      recordManualPayment,
      {
        tripId,
        amountCents: DEPOSIT_CENTS,
        method: "ZELLE",
        receivedAt: new Date(),
        reference: "zelle-ref",
        idempotencyKey: unique("zelle"),
      },
      staff.actor,
      now ? { now } : undefined
    );

  it("asks an owner who hasn't answered once the guest pays, and a no keeps the trip booked", async () => {
    const staff = await makeStaff();
    const owner = await askingOwner();
    const made = await runUseCase(
      createTrip,
      {
        customer: { name: "Test Guest", email: `${unique("customer")}@guests.test`, source: "staff" },
        boats: [{ boatId: owner.boat.boatId, ...tripWindow(30), guestCount: 6 }],
        source: "PHONE",
        send: { email: false, sms: false },
      },
      staff.actor,
      { now: daytime() }
    );
    const [first] = await tripBoatsOf(made.tripId);
    // The ask ran out with no answer.
    await inTransaction((tx) =>
      tx
        .update(tripBoats)
        .set({ ownerAnswerDueAt: new Date(daytime().getTime() + 30 * 60_000) })
        .where(eq(tripBoats.id, first.id))
    );
    const paidAt = new Date(daytime().getTime() + HOUR);
    await pay(staff, made.tripId, paidAt);
    expect((await tripRow(made.tripId))?.stage).toBe("RESERVED");
    const [tb] = await tripBoatsOf(made.tripId);
    expect(tb).toMatchObject({ ownerConfirmedAt: null, ownerAnsweredVia: null });
    expect(tb.ownerAskedAt?.getTime()).toBe(paidAt.getTime());
    const ask = (await messagesKeyed(`owner_ask:${tb.id}:${paidAt.toISOString()}`)).find(
      (m) => m.channel === "EMAIL"
    );
    expect(ask).toMatchObject({ template: "owner.confirm_request", toAddress: owner.email });
    expect((ask?.data as { payload: { charter: OwnerCharterNote } }).payload.charter.booked).toBe(true);
    expect(await messagesKeyed(`owner_new_booking:${tb.id}:`)).toEqual([]);

    // Can't do it after payment: recorded, the trip stays booked, nothing blocked (7.11).
    const no = await runUseCase(
      answerByLink,
      { token: await tokenOf(tb.id), answer: "NO", reason: "BOOKED_ELSEWHERE" },
      LINK,
      { now: new Date(paidAt.getTime() + HOUR) }
    );
    expect(no).toEqual({ outcome: "NO", blocked: false });
    expect((await tripRow(made.tripId))?.stage).toBe("RESERVED");
    expect((await busyRowsOf(owner.boat.boatId)).filter((b) => b.tripBoatId === null)).toEqual([]);
    expect((await eventsOf(made.tripId, EVENT_TYPES.OWNER_DECLINED))[0].summary).toMatch(
      /can't do it: Booked elsewhere \(by link\)$/
    );
  });

  it("tells an owner whose ask is still running that the guest paid, keeps their link, and takes their yes", async () => {
    const staff = await makeStaff();
    const owner = await askingOwner();
    const made = await runUseCase(
      createTrip,
      {
        customer: { name: "Test Guest", email: `${unique("customer")}@guests.test`, source: "staff" },
        boats: [{ boatId: owner.boat.boatId, ...tripWindow(30), guestCount: 6 }],
        source: "PHONE",
        send: { email: false, sms: false },
      },
      staff.actor,
      { now: daytime() }
    );
    const [asked] = await tripBoatsOf(made.tripId);
    const token = await tokenOf(asked.id);
    const paidAt = new Date(daytime().getTime() + HOUR);
    await pay(staff, made.tripId, paidAt);
    expect((await tripRow(made.tripId))?.stage).toBe("RESERVED");
    const [tb] = await tripBoatsOf(made.tripId);
    // Not asked again: the first ask and its link stand.
    expect(tb.ownerAskedAt?.getTime()).toBe(daytime().getTime());
    const asks = await messagesKeyed(`owner_ask:${tb.id}:`);
    expect(asks.length).toBeGreaterThan(0);
    for (const m of asks) {
      expect(m.dedupeKey.startsWith(`owner_ask:${tb.id}:${daytime().toISOString()}:to:`)).toBe(true);
    }
    const told = await messagesKeyed(`owner_new_booking:${tb.id}:`);
    expect(told).toEqual([
      expect.objectContaining({ template: "owner.new_booking", channel: "EMAIL", toAddress: owner.email }),
    ]);
    const payload = (told[0].data as { payload: { charter: OwnerCharterNote; answerBy: string | null } })
      .payload;
    expect(payload.charter.booked).toBe(true);
    expect(payload.answerBy).toBeTruthy();
    expect(payload.charter.url).toContain(`/o/${token}`);

    expect(
      await runUseCase(answerByLink, { token, answer: "YES" }, LINK, {
        now: new Date(paidAt.getTime() + HOUR),
      })
    ).toMatchObject({ outcome: "YES" });
    expect((await tripBoatsOf(made.tripId))[0].ownerAnsweredVia).toBe("LINK");
    expect(await messagesKeyed(`owner_new_booking:${tb.id}:`)).toHaveLength(1);
  });

  it("leaves a KOS fleet boat's OK to staff, and tells an owner who said yes it's booked", async () => {
    const staff = await makeStaff();
    const fleetTrip = await runUseCase(
      createTrip,
      {
        customer: { name: "Test Guest", email: `${unique("customer")}@guests.test`, source: "staff" },
        boats: [{ boatId: (await makeBoat()).boatId, ...tripWindow(30), guestCount: 6 }],
        source: "PHONE",
        send: { email: false, sms: false },
      },
      staff.actor
    );
    await pay(staff, fleetTrip.tripId);
    expect((await tripRow(fleetTrip.tripId))?.stage).toBe("RESERVED");
    const [fleet] = await tripBoatsOf(fleetTrip.tripId);
    expect(fleet).toMatchObject({ ownerConfirmedAt: null, ownerAnsweredVia: null, ownerAskedAt: null });
    expect(await messagesKeyed(`owner_ask:${fleet.id}:`)).toEqual([]);
    // Staff call the real owner and record it.
    expect(
      await runUseCase(
        answerForOwner,
        { tripBoatId: fleet.id, via: "PHONE", answer: "YES" },
        staff.actor
      )
    ).toMatchObject({ outcome: "YES" });
    expect((await tripBoatsOf(fleetTrip.tripId))[0].ownerAnsweredVia).toBe("PHONE");

    const owner = await askingOwner();
    const said = await makeQuotedTrip(staff.actor, owner.boat.boatId);
    await pay(staff, said.tripId);
    const [tb] = await tripBoatsOf(said.tripId);
    expect(tb.ownerAnsweredVia).toBe("PHONE");
    expect(await messagesKeyed(`owner_new_booking:${tb.id}:`)).toEqual([
      expect.objectContaining({ template: "owner.new_booking", toAddress: owner.email }),
    ]);
    expect(await messagesKeyed(`owner_ask:${tb.id}:`)).toEqual([]);
  });
});

describe("who is asked (7.3)", () => {
  it("leaves a deactivated member out; the contact email and text get the pay only when no one is left", async () => {
    const owner = await askingOwner();
    const active = await makeGuest();
    const gone = await makeGuest();
    await inTransaction(async (tx) => {
      await tx.insert(ownerAccountMembers).values([
        { ownerAccountId: owner.ownerAccountId, userId: active.userId, role: "MANAGER" },
        { ownerAccountId: owner.ownerAccountId, userId: gone.userId, role: "OWNER" },
      ]);
      await tx.update(users).set({ banned: true }).where(eq(users.id, gone.userId));
    });
    const both = await ownerRecipients(db, owner.ownerAccountId);
    expect(both.emails).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ address: active.email, role: "MANAGER", seesPay: false }),
        expect.objectContaining({ address: owner.email, role: "CONTACT", seesPay: false }),
      ])
    );
    expect(both.emails).toHaveLength(2);
    expect(both.textSeesPay).toBe(false);

    await inTransaction((tx) => tx.update(users).set({ banned: true }).where(eq(users.id, active.userId)));
    const none = await ownerRecipients(db, owner.ownerAccountId);
    expect(none.emails).toEqual([expect.objectContaining({ address: owner.email, role: "CONTACT", seesPay: true })]);
    expect(none.textSeesPay).toBe(true);
  });
});

describe("the contact email after someone joins (A11)", () => {
  it("still gets the ask, without the pay; the Owner who joined sees it; both name the guest and the price (A2)", async () => {
    const owner = await askingOwner({ texts: false });
    const joined = await makeGuest();
    await inTransaction((tx) =>
      tx
        .insert(ownerAccountMembers)
        .values({ ownerAccountId: owner.ownerAccountId, userId: joined.userId, role: "OWNER" })
    );
    const req = await websiteRequest(owner.boat.boatId, daytime());
    const asks = await messagesKeyed(`owner_ask:${req.tripBoatId}:`);
    const payTo = (address: string) => {
      const row = asks.find((m) => m.toAddress === address);
      return (row?.data as { payload: { charter: { payCents: number | null } } } | undefined)?.payload
        .charter.payCents;
    };
    expect(asks.map((m) => m.toAddress).sort()).toEqual([joined.email, owner.email].sort());
    expect(payTo(owner.email)).toBeNull();
    expect(payTo(joined.email)).toEqual(expect.any(Number));
    for (const row of asks) {
      const { charter } = (row.data as { payload: { charter: OwnerCharterNote } }).payload;
      expect(charter.guest).toMatchObject({ name: expect.any(String), email: req.guest.email });
      expect(charter.guestPriceCents).toBeGreaterThan(0);
    }
  });
});

describe("the tick: the reminder and the deadline (7.4, 7.8)", () => {
  it("reminds once at halfway, logs no answer once at the deadline, then the sweeper releases the date", async () => {
    const owner = await askingOwner({ texts: false });
    const t0 = daytime();
    const req = await websiteRequest(owner.boat.boatId, t0);
    const reminderKey = `owner_reminder:${req.tripBoatId}:${t0.toISOString()}`;

    await ownerAskJobs(new Date(t0.getTime() + 11 * HOUR));
    expect(await messagesKeyed(reminderKey)).toEqual([]);
    const run = await ownerAskJobs(new Date(t0.getTime() + 12 * HOUR + 60_000));
    expect(run.ok).toBe(true);
    await ownerAskJobs(new Date(t0.getTime() + 13 * HOUR));
    expect(await messagesKeyed(reminderKey)).toEqual([
      expect.objectContaining({ template: "owner.confirm_reminder", channel: "EMAIL", toAddress: owner.email }),
    ]);

    const late = new Date(t0.getTime() + 24 * HOUR + 60_000);
    await ownerAskJobs(late);
    await ownerAskJobs(new Date(late.getTime() + 15 * 60_000));
    const none = await eventsOf(req.tripId, EVENT_TYPES.OWNER_NO_ANSWER);
    expect(none).toHaveLength(1);
    expect(none[0].summary).toMatch(/^No answer from Bayview/);
    // The hold stays 2 hours past the deadline, then the sweeper releases it with the owner's words.
    expect(await busyRowsOf(owner.boat.boatId)).toHaveLength(1);
    await runUseCase(sweepExpiredHolds, {}, systemActor("test"), {
      now: new Date(t0.getTime() + 26 * HOUR + 60_000),
    });
    expect(await busyRowsOf(owner.boat.boatId)).toEqual([]);
    const released = await eventsOf(req.tripId, EVENT_TYPES.HOLD_EXPIRED);
    expect(released.at(-1)?.summary).toMatch(/^No answer from Bayview .*; date released$/);
  });

  it("lets a late yes through while the date is free, and refuses it once another trip took it", async () => {
    const staff = await makeStaff();
    const t0 = daytime();
    const free = await askingOwner();
    const reqFree = await websiteRequest(free.boat.boatId, t0);
    const taken = await askingOwner();
    const reqTaken = await websiteRequest(taken.boat.boatId, t0);
    const afterHold = new Date(t0.getTime() + 27 * HOUR);
    await runUseCase(sweepExpiredHolds, {}, systemActor("test"), { now: afterHold });

    // Another trip takes the second boat's date in the meantime.
    await makeQuotedTrip(staff.actor, taken.boat.boatId, { window: reqTaken.window, now: afterHold });

    const yes = await runUseCase(
      answerByLink,
      { token: await tokenOf(reqFree.tripBoatId), answer: "YES" },
      LINK,
      { now: afterHold }
    );
    expect(yes).toMatchObject({ outcome: "YES", quoteSent: true });
    expect((await tripRow(reqFree.tripId))?.stage).toBe("QUOTED");

    const tooLate = await runUseCase(
      answerByLink,
      { token: await tokenOf(reqTaken.tripBoatId), answer: "YES" },
      LINK,
      { now: afterHold }
    );
    expect(tooLate).toEqual({ outcome: "DATE_TAKEN" });
    const [tb] = await tripBoatsOf(reqTaken.tripId);
    expect(tb.ownerConfirmedAt).toBeNull();
    expect(await eventsOf(reqTaken.tripId, EVENT_TYPES.OWNER_DATE_TAKEN)).toHaveLength(1);
    expect((await tripRow(reqTaken.tripId))?.stage).toBe("REQUESTED");
  });
});

describe("a no (7.7)", () => {
  it("releases the hold, blocks the slot, alerts staff and tells a website guest", async () => {
    const owner = await askingOwner();
    const req = await websiteRequest(owner.boat.boatId, daytime());
    const no = await runUseCase(
      answerByLink,
      { token: await tokenOf(req.tripBoatId), answer: "NO", reason: "BOOKED_ELSEWHERE" },
      LINK
    );
    expect(no).toEqual({ outcome: "NO", blocked: true });
    const [tb] = await tripBoatsOf(req.tripId);
    expect(tb).toMatchObject({
      ownerDeclineReason: "BOOKED_ELSEWHERE",
      ownerAnsweredVia: "LINK",
      ownerConfirmedAt: null,
    });
    const rows = await busyRowsOf(owner.boat.boatId);
    expect(rows).toEqual([expect.objectContaining({ kind: "BLOCK", tripBoatId: null })]);
    expect(rows[0].startsAt.getTime()).toBe(req.window.startsAt.getTime());
    expect(await messagesKeyed(`request_declined:${tb.id}:`)).toHaveLength(1);
    // Staff's row reads the no; the team alert has no one to go to here (no assignee, no ADMIN_ALERT_EMAIL).
    expect((await eventsOf(req.tripId, EVENT_TYPES.OWNER_DECLINED))[0].summary).toMatch(
      /can't do it: Booked elsewhere \(by link\) · dates blocked on their calendar$/
    );
  });

  it("blocks nothing when the owner unticks it, or for Not at this price", async () => {
    for (const answer of [
      { answer: "NO" as const, reason: "MAINTENANCE" as const, blockDates: false },
      { answer: "NO" as const, reason: "PRICE" as const },
    ]) {
      const owner = await askingOwner();
      const req = await websiteRequest(owner.boat.boatId, daytime());
      const no = await runUseCase(answerByLink, { token: await tokenOf(req.tripBoatId), ...answer }, LINK);
      expect(no).toEqual({ outcome: "NO", blocked: false });
      expect(await busyRowsOf(owner.boat.boatId)).toEqual([]);
    }
  });
});

describe("ask again (7.2.4)", () => {
  it("sends a fresh link and kills the old one", async () => {
    const staff = await makeStaff();
    const owner = await askingOwner();
    const t0 = daytime();
    const req = await websiteRequest(owner.boat.boatId, t0);
    const old = await tokenOf(req.tripBoatId);
    const again = await runUseCase(askOwnerAgain, { tripBoatId: req.tripBoatId }, staff.actor, {
      now: new Date(t0.getTime() + HOUR),
    });
    expect(again.asked).toBe(true);
    await expect(runUseCase(answerByLink, { token: old, answer: "YES" }, LINK)).rejects.toThrow(
      "That link doesn't work any more."
    );
    expect(
      await runUseCase(answerByLink, { token: await tokenOf(req.tripBoatId), answer: "YES" }, LINK)
    ).toMatchObject({ outcome: "YES" });
    expect(await messagesKeyed(`owner_ask:${req.tripBoatId}:`)).toHaveLength(4);
  });
});

describe("an owner's STOP (10.1 row 40)", () => {
  it("stops the ask's texts until START", async () => {
    const owner = await askingOwner();
    const stop = await runUseCase(
      recordSmsKeyword,
      { phone: owner.phone, keyword: "STOP" },
      systemActor("twilio-inbound")
    );
    expect(stop.owners).toBe(1);
    const req = await websiteRequest(owner.boat.boatId, daytime());
    const texts = (await messagesKeyed(`owner_ask:${req.tripBoatId}:`)).filter((r) => r.channel === "SMS");
    expect(texts).toEqual([]);

    const start = await runUseCase(
      recordSmsKeyword,
      { phone: owner.phone, keyword: "START" },
      systemActor("twilio-inbound")
    );
    expect(start.owners).toBe(1);
    const [account] = await db.select().from(ownerAccounts).where(eq(ownerAccounts.id, owner.ownerAccountId));
    expect(account.smsOptedOutAt).toBeNull();
  });
});

describe("the cancel notice (10.1 row 17)", () => {
  it("tells an owner who said yes that the booked trip is off", async () => {
    const staff = await makeStaff();
    const owner = await askingOwner();
    const trip = await makeQuotedTrip(staff.actor, owner.boat.boatId);
    await runUseCase(
      recordManualPayment,
      {
        tripId: trip.tripId,
        amountCents: DEPOSIT_CENTS,
        method: "ZELLE",
        receivedAt: new Date(),
        reference: "zelle-ref",
        idempotencyKey: unique("zelle"),
      },
      staff.actor
    );
    await runUseCase(
      cancelTrip,
      { tripId: trip.tripId, reason: "GUEST", notifyGuest: false },
      staff.actor
    );
    expect(await messagesKeyed(`owner_trip_cancelled:${trip.tripBoatId}:`)).toEqual([
      expect.objectContaining({ template: "owner.trip_cancelled", toAddress: owner.email, status: "SENT" }),
    ]);
    expect(await eventsOf(trip.tripId, EVENT_TYPES.OWNER_TOLD)).toHaveLength(1);
  });
});
