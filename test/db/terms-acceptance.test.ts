import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "@/database/client";
import { startCheckoutFlow } from "@/features/payments/use-cases/start-checkout.flow";
import { startInstantBookFlow } from "@/features/payments/use-cases/start-instant-book.flow";
import { requestToBook } from "@/features/trips/use-cases/request-to-book";
import { TERMS_VERSION } from "@/shared/domain/terms";
import { RuleError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import {
  makeBoat,
  makeGuest,
  makeQuotedTrip,
  makeStaff,
  openCheckout,
  paymentsOf,
  TICKED,
  TOTAL_CENTS,
  tripRow,
  tripWindow,
} from "./setup";

/**
 * The guest's "I agree to the Terms" is recorded on the trip when they first
 * commit (SCHEMA-REVIEW 4.9): a request to book, Instant Book, or the first
 * payment on a trip staff made. When, by which login, which terms, and the
 * request's address and browser; never twice.
 */
describe("agreeing to the terms", () => {
  it("is recorded when a guest sends a request to book", async () => {
    const guest = await makeGuest();
    const { boatId } = await makeBoat();
    const now = new Date();
    const made = await runUseCase(
      requestToBook,
      {
        boat: { boatId, ...tripWindow(30), guestCount: 6 },
        addOns: [],
        expectedTotalCents: TOTAL_CENTS,
        terms: TICKED,
      },
      guest.actor,
      { now }
    );
    expect(await tripRow(made.tripId)).toMatchObject({
      termsAcceptedAt: now,
      termsVersion: TERMS_VERSION,
      termsAcceptedByUserId: guest.userId,
      termsAcceptedIp: TICKED.ip,
      termsAcceptedUserAgent: TICKED.userAgent,
    });
  });

  it("is recorded when a guest starts Instant Book", async () => {
    const guest = await makeGuest();
    const { boatId } = await makeBoat({ instantBook: true });
    const started = await startInstantBookFlow(
      {
        boat: { boatId, ...tripWindow(31), guestCount: 4 },
        addOns: [],
        expectedTotalCents: TOTAL_CENTS,
        option: "FULL",
        terms: { ip: null, userAgent: null },
      },
      guest.actor
    );
    expect(await tripRow(started.tripId)).toMatchObject({
      termsVersion: TERMS_VERSION,
      termsAcceptedByUserId: guest.userId,
      termsAcceptedIp: null,
      termsAcceptedUserAgent: null,
    });
    expect((await tripRow(started.tripId))?.termsAcceptedAt).toBeInstanceOf(Date);
  });

  it("is asked for at a staff trip's first payment, recorded once, then not asked again", async () => {
    const staff = await makeStaff();
    const guest = await makeGuest();
    const { boatId } = await makeBoat();
    const trip = await makeQuotedTrip(staff.actor, boatId);
    expect((await tripRow(trip.tripId))?.termsAcceptedAt).toBeNull();

    // No tick: refused, and nothing is held or opened.
    const refused = startCheckoutFlow(
      { tripId: trip.tripId, option: "DEPOSIT", terms: null },
      guest.actor
    );
    await expect(refused).rejects.toBeInstanceOf(RuleError);
    await expect(refused).rejects.toMatchObject({
      violations: [expect.objectContaining({ code: "TERMS_NOT_AGREED" })],
    });
    expect(await paymentsOf(trip.tripId)).toEqual([]);
    expect((await tripRow(trip.tripId))?.termsAcceptedAt).toBeNull();

    // Ticked: recorded with the checkout.
    await openCheckout(trip.tripId, guest.actor, "DEPOSIT");
    const agreed = await tripRow(trip.tripId);
    expect(agreed).toMatchObject({
      termsVersion: TERMS_VERSION,
      termsAcceptedByUserId: guest.userId,
      termsAcceptedIp: TICKED.ip,
    });

    // Afterwards the page doesn't ask, and a later tick doesn't move the record.
    await startCheckoutFlow({ tripId: trip.tripId, option: "FULL", terms: null }, guest.actor);
    await startCheckoutFlow(
      { tripId: trip.tripId, option: "DEPOSIT", terms: { ip: "198.51.100.1", userAgent: "Other" } },
      guest.actor
    );
    expect(await tripRow(trip.tripId)).toMatchObject({
      termsAcceptedAt: agreed?.termsAcceptedAt,
      termsAcceptedIp: TICKED.ip,
      termsAcceptedUserAgent: TICKED.userAgent,
    });
  });

  it("is never a time without the terms version", async () => {
    const staff = await makeStaff();
    const { boatId } = await makeBoat();
    const trip = await makeQuotedTrip(staff.actor, boatId);
    const refused = await db
      .execute(sql`UPDATE trip SET terms_accepted_at = now() WHERE id = ${trip.tripId}`)
      .then(
        () => null,
        (e: { constraint?: string; cause?: { constraint?: string } }) => e
      );
    expect(refused?.constraint ?? refused?.cause?.constraint).toBe("trip_terms_pair");
  });
});
