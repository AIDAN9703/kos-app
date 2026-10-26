import { describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { captainProfiles, users } from "@/database/schema";
import { captainChoices, nearWindow } from "@/features/crew/domain/captain-fit";
import {
  listAssignableCaptains,
  listCaptainTripsBetween,
} from "@/features/crew/queries/captains.reads";
import { captainTomorrowNotices } from "@/features/jobs/jobs/captain-tomorrow";
import { recordManualPayment } from "@/features/payments/use-cases/record-manual-payment";
import { assignCaptain } from "@/features/trips/use-cases/assign-captain";
import { localDate } from "@/shared/domain/local-time";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { RuleError } from "@/shared/lib/errors";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  makeBoat,
  makeOwner,
  makeQuotedTrip,
  makeStaff,
  messagesKeyed,
  outside,
  TOTAL_CENTS,
  tripRow,
  tripWindow,
  unique,
} from "./setup";

/**
 * PORTALS 13 wave 2, the crew item: the captain picker's reads against the
 * rule assignCaptain enforces, and the captain notices (10.1 row 25) through
 * the real message path: their rows, keys and the calendar invite.
 */

const YEAR_MS = 365 * 86_400_000;
const MIAMI = "America/New_York";

/** An active captain, licensed for two more years, with a phone. */
async function makeCaptain(): Promise<{ userId: string; email: string; phone: string }> {
  const name = unique("captain");
  const email = `${name}@kos.test`;
  const phone = `+1305555${String(Math.floor(Math.random() * 10_000)).padStart(4, "0")}`;
  const userId = await inTransaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({
        email,
        username: name,
        name: `Captain ${name}`,
        role: "captain",
        emailVerified: true,
        phoneNumber: phone,
      })
      .returning({ id: users.id });
    await tx.insert(captainProfiles).values({
      userId: user.id,
      status: "ACTIVE",
      uscgLicensed: true,
      licenseExpiry: new Date(Date.now() + 2 * YEAR_MS),
      defaultTripCostCents: 25_000,
    });
    return user.id;
  });
  return { userId, email, phone };
}

async function quotedTrip(staff: Awaited<ReturnType<typeof makeStaff>>, window = tripWindow(30)) {
  const { ownerAccountId } = await makeOwner();
  const boat = await makeBoat({ ownerAccountId });
  return makeQuotedTrip(staff.actor, boat.boatId, { window });
}

/** The emails handed to the transport for these message rows. */
const emailsOf = (rows: { id: string }[]) => {
  const ids = new Set(rows.map((r) => r.id));
  return outside.emails.filter((e) => ids.has(e.idempotencyKey));
};

describe("captain.trip_assigned", () => {
  it("sends a new captain the trip sheet and its invite, once per assignment", async () => {
    const staff = await makeStaff();
    const trip = await quotedTrip(staff);
    const dan = await makeCaptain();
    const amy = await makeCaptain();
    const ref = formatTripRef(trip.number);

    await runUseCase(
      assignCaptain,
      { tripBoatId: trip.tripBoatId, captainUserId: dan.userId },
      staff.actor
    );
    const danRows = await messagesKeyed(`captain_assigned:${trip.tripBoatId}:${dan.userId}:`);
    const danEmail = danRows.filter((r) => r.channel === "EMAIL");
    expect(danEmail).toHaveLength(1);
    expect(danEmail[0]).toMatchObject({
      template: "captain.trip_assigned",
      toAddress: dan.email,
      status: "SENT",
      tripId: trip.tripId,
      subject: expect.stringContaining(`Trip sheet — ${ref}`),
    });
    // Off production the email goes to the test inbox, and the text is held.
    expect(danEmail[0]!.redirectedTo).toBe("delivered@resend.dev");
    expect(emailsOf(danEmail)).toEqual([
      expect.objectContaining({
        to: "delivered@resend.dev",
        attachments: [`${ref}.ics`],
        text: expect.stringContaining("Not booked yet"),
      }),
    ]);
    const danText = danRows.filter((r) => r.channel === "SMS");
    expect(danText).toEqual([
      expect.objectContaining({
        toAddress: dan.phone,
        status: "SKIPPED",
        skippedReason: "not_production",
        dedupeKey: `${danEmail[0]!.dedupeKey}:to:${dan.phone}`,
      }),
    ]);
    expect(outside.texts).toEqual([]);

    // The same captain again, with a new cost: no second sheet.
    await runUseCase(
      assignCaptain,
      { tripBoatId: trip.tripBoatId, captainUserId: dan.userId, costCents: 30_000 },
      staff.actor
    );
    expect(await messagesKeyed(`captain_assigned:${trip.tripBoatId}:${dan.userId}:`)).toHaveLength(
      2
    );

    // A new captain gets their own.
    await runUseCase(
      assignCaptain,
      { tripBoatId: trip.tripBoatId, captainUserId: amy.userId },
      staff.actor
    );
    const amyEmail = (
      await messagesKeyed(`captain_assigned:${trip.tripBoatId}:${amy.userId}:`)
    ).filter((r) => r.channel === "EMAIL");
    expect(amyEmail).toHaveLength(1);
    expect(amyEmail[0]).toMatchObject({ toAddress: amy.email, status: "SENT" });
  });
});

describe("the captain picker and the server agree (rule 12.2)", () => {
  it("shows a captain on another trip at that time as busy, and assigning them is refused", async () => {
    const staff = await makeStaff();
    const window = tripWindow(40);
    const first = await quotedTrip(staff, window);
    const second = await quotedTrip(staff, window);
    const dan = await makeCaptain();
    await runUseCase(
      assignCaptain,
      { tripBoatId: first.tripBoatId, captainUserId: dan.userId },
      staff.actor
    );

    const refused = await runUseCase(
      assignCaptain,
      { tripBoatId: second.tripBoatId, captainUserId: dan.userId },
      staff.actor
    ).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(RuleError);
    expect((refused as RuleError).violations.map((v) => v.code)).toContain("CAPTAIN_BUSY");

    const slot = {
      tripBoatId: second.tripBoatId,
      ...window,
      guestCount: 6,
      timezone: MIAMI,
      today: localDate(new Date(), MIAMI),
    };
    const near = nearWindow(window);
    const captains = await listAssignableCaptains(db);
    const trips = await listCaptainTripsBetween(db, near.from, near.to);
    const choice = captainChoices(captains, slot, trips).find((c) => c.userId === dan.userId);
    expect(choice?.fit).toMatchObject({
      status: "busy",
      reason: expect.stringContaining(`On ${formatTripRef(first.number)} · `),
    });

    // On the first trip's own boat they're free (the boat they're on doesn't count).
    const own = captainChoices(captains, { ...slot, tripBoatId: first.tripBoatId }, trips).find(
      (c) => c.userId === dan.userId
    );
    expect(own?.fit.status).toBe("free");
  });
});

describe("captain.trip_tomorrow (the daily job)", () => {
  it("reminds the captain of a booked trip the day before, once", async () => {
    const staff = await makeStaff();
    const window = tripWindow(2);
    const trip = await quotedTrip(staff, window);
    await runUseCase(
      recordManualPayment,
      {
        tripId: trip.tripId,
        // Two days out, the balance is due already: the whole price reserves it.
        amountCents: TOTAL_CENTS,
        method: "ZELLE",
        receivedAt: new Date(),
        reference: "zelle-ref",
        idempotencyKey: unique("zelle"),
      },
      staff.actor
    );
    expect((await tripRow(trip.tripId))?.stage).toBe("RESERVED");
    const dan = await makeCaptain();
    await runUseCase(
      assignCaptain,
      { tripBoatId: trip.tripBoatId, captainUserId: dan.userId },
      staff.actor
    );

    // The daily run on the local day before: 20 hours before a 14:00 UTC start is mid-afternoon in Miami.
    const dayBefore = new Date(window.startsAt.getTime() - 20 * 3_600_000);
    const twoDaysBefore = new Date(dayBefore.getTime() - 24 * 3_600_000);
    const key = `captain_tomorrow:${trip.tripBoatId}:${dan.userId}:`;

    await captainTomorrowNotices(twoDaysBefore);
    expect(await messagesKeyed(key)).toEqual([]);

    const run = await captainTomorrowNotices(dayBefore);
    expect(run.ok).toBe(true);
    const rows = await messagesKeyed(key);
    const email = rows.filter((r) => r.channel === "EMAIL");
    expect(email).toEqual([
      expect.objectContaining({
        template: "captain.trip_tomorrow",
        toAddress: dan.email,
        status: "SENT",
        tripId: trip.tripId,
        dedupeKey: `${key}${window.startsAt.toISOString()}`,
      }),
    ]);
    expect(emailsOf(email)).toEqual([expect.objectContaining({ attachments: [] })]);
    expect(rows.filter((r) => r.channel === "SMS")).toHaveLength(1);

    // The job runs again (a retry, a second run): nothing more goes out.
    const again = await captainTomorrowNotices(dayBefore);
    expect(again.ok).toBe(true);
    expect(await messagesKeyed(key)).toHaveLength(2);
    expect(emailsOf(email)).toHaveLength(1);
  });
});
