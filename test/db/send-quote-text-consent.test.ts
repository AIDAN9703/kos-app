import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { customers, tripBoats } from "@/database/schema";
import { recordConsent } from "@/features/customers/use-cases/record-consent";
import { createTrip } from "@/features/trips/use-cases/create-trip";
import { sendQuote } from "@/features/trips/use-cases/send-quote";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { RuleError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import {
  busyRowsOf,
  eventsOf,
  makeBoat,
  makeStaff,
  messagesKeyed,
  newPhone,
  tripRow,
  tripWindow,
  unique,
} from "./setup";

beforeAll(() => {
  // Texts never leave the test run: the row is written and skipped ("not_production").
  delete process.env.ALLOW_REAL_SMS;
});

/** A priced, Requested trip for a guest staff typed in: a phone, and no consent to texts. */
async function requestedTrip(staff: StaffActor, o: { email: boolean }) {
  const boat = await makeBoat();
  const made = await runUseCase(
    createTrip,
    {
      customer: {
        name: "Maya Lopez",
        email: o.email ? `${unique("customer")}@guests.test` : null,
        phone: newPhone(),
        source: "staff",
      },
      boats: [{ boatId: boat.boatId, ...tripWindow(30), guestCount: 6 }],
      source: "PHONE",
    },
    staff
  );
  const trip = await tripRow(made.tripId);
  return { tripId: made.tripId, customerId: trip!.customerId };
}

/**
 * Rule 14.1: a text goes only to a guest who agreed to texts. Send the quote
 * refuses a text that can't arrive before the trip changes, instead of
 * moving it to Quoted with "sent by text" on the timeline and nothing sent.
 */
describe("Send the quote by text", () => {
  it("refuses a text to a guest who hasn't agreed, and changes nothing", async () => {
    const staff = await makeStaff();
    const trip = await requestedTrip(staff.actor, { email: false });

    const refused = runUseCase(
      sendQuote,
      { tripId: trip.tripId, email: false, sms: true, ownerOk: { via: "PHONE" } },
      staff.actor
    );
    await expect(refused).rejects.toThrow(RuleError);
    await expect(refused).rejects.toThrow(
      "Maya hasn't agreed to texts, so a text won't reach them."
    );

    expect((await tripRow(trip.tripId))?.stage).toBe("REQUESTED");
    expect(await eventsOf(trip.tripId, EVENT_TYPES.QUOTE_SENT)).toEqual([]);
    expect(await messagesKeyed(`trip_link:${trip.tripId}:`)).toEqual([]);
  });

  it("refuses email and text together, pointing to email, and email alone still goes", async () => {
    const staff = await makeStaff();
    const trip = await requestedTrip(staff.actor, { email: true });

    await expect(
      runUseCase(
        sendQuote,
        { tripId: trip.tripId, email: true, sms: true, ownerOk: { via: "PHONE" } },
        staff.actor
      )
    ).rejects.toThrow("Send it by email instead.");
    expect((await tripRow(trip.tripId))?.stage).toBe("REQUESTED");

    await runUseCase(
      sendQuote,
      { tripId: trip.tripId, email: true, sms: false, ownerOk: { via: "PHONE" } },
      staff.actor
    );
    expect((await tripRow(trip.tripId))?.stage).toBe("QUOTED");
    const [sent] = await eventsOf(trip.tripId, EVENT_TYPES.QUOTE_SENT);
    expect(sent.summary).toMatch(/^Quote sent by email: \$/);
    expect((await messagesKeyed(`trip_link:${trip.tripId}:`)).map((m) => m.channel)).toEqual([
      "EMAIL",
    ]);
  });

  it("sends by email and text once the guest has agreed to texts", async () => {
    const staff = await makeStaff();
    const trip = await requestedTrip(staff.actor, { email: true });
    await runUseCase(
      recordConsent,
      { customerId: trip.customerId, kind: "SMS", given: true, source: "request_to_book" },
      staff.actor
    );

    await runUseCase(
      sendQuote,
      { tripId: trip.tripId, email: true, sms: true, ownerOk: { via: "PHONE" } },
      staff.actor
    );
    expect((await tripRow(trip.tripId))?.stage).toBe("QUOTED");
    const [sent] = await eventsOf(trip.tripId, EVENT_TYPES.QUOTE_SENT);
    expect(sent.summary).toMatch(/^Quote sent by email and text: \$/);
    const rows = await messagesKeyed(`trip_link:${trip.tripId}:`);
    expect(rows.map((m) => m.channel).sort()).toEqual(["EMAIL", "SMS"]);
    // Consent let the text through: off production it's skipped for that reason alone.
    expect(rows.find((m) => m.channel === "SMS")?.skippedReason).not.toBe("no_sms_consent");
  });

  it("refuses the trip made and sent in one go, so no trip is left behind", async () => {
    const staff = await makeStaff();
    const boat = await makeBoat();
    const email = `${unique("customer")}@guests.test`;
    await expect(
      runUseCase(
        createTrip,
        {
          customer: { name: "Maya Lopez", email, phone: newPhone(), source: "staff" },
          boats: [{ boatId: boat.boatId, ...tripWindow(30), guestCount: 6 }],
          source: "PHONE",
          send: { email: false, sms: true },
          ownerOk: { via: "PHONE" },
        },
        staff.actor
      )
    ).rejects.toThrow("Maya hasn't agreed to texts");

    // The send runs inside the trip's own transaction, so the refusal undoes all of it:
    // no customer was kept for the address, and the boat is on no trip.
    expect(await db.select().from(customers).where(eq(customers.email, email))).toEqual([]);
    expect(await db.select().from(tripBoats).where(eq(tripBoats.boatId, boat.boatId))).toEqual([]);
    expect(await busyRowsOf(boat.boatId)).toEqual([]);
  });
});
