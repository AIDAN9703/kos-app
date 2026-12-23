import { describe, expect, it } from "vitest";
import {
  changeTripCodeSchema,
  createTripSchema,
  guestTripSchema,
  priceTripSchema,
} from "./trip.validation";

/**
 * A guest's booking needs the "I agree to the Terms" tick (rule 8.7): request
 * to book and Instant Book refuse without it, and nothing the browser sends
 * stands in for the record the door builds.
 */

const BOAT = {
  boatId: "5b0f3a2e-8f9c-4d1a-9a57-0c2d3e4f5a6b",
  startsAt: "2026-12-05T15:00:00.000Z",
  endsAt: "2026-12-05T19:00:00.000Z",
  guestCount: 6,
};

describe("a guest's booking (request to book and Instant Book)", () => {
  it("refuses a booking without the tick", () => {
    for (const termsAgreed of [undefined, false, "true", 1]) {
      const result = guestTripSchema.safeParse({ boat: BOAT, expectedTotalCents: 0, termsAgreed });
      expect(result.success).toBe(false);
      expect(result.error?.issues).toEqual([
        expect.objectContaining({
          path: ["termsAgreed"],
          message: "Agree to the Terms of Service to book.",
        }),
      ]);
    }
  });

  it("takes the tick, and drops a terms record the browser sends", () => {
    const result = guestTripSchema.parse({
      boat: BOAT,
      expectedTotalCents: 124_000,
      termsAgreed: true,
      terms: { ip: "1.2.3.4", userAgent: "forged" },
    });
    expect(result.termsAgreed).toBe(true);
    expect(result).not.toHaveProperty("terms");
  });
});

describe("the total and the code a guest's booking carries", () => {
  const booking = { boat: BOAT, termsAgreed: true };

  it("refuses a booking that doesn't say what total the guest saw", () => {
    for (const expectedTotalCents of [undefined, null, "124000", -1, 10.5]) {
      const result = guestTripSchema.safeParse({ ...booking, expectedTotalCents });
      expect(result.error?.issues.map((i) => i.message)).toEqual([
        "Refresh the page to see the price, then try again.",
      ]);
    }
    expect(guestTripSchema.parse({ ...booking, expectedTotalCents: 0 }).expectedTotalCents).toBe(0);
  });

  it("takes a code as typed, and a blank one as none", () => {
    const code = (offerCode?: unknown) =>
      guestTripSchema.parse({ ...booking, expectedTotalCents: 0, offerCode }).offerCode;
    expect(code(" holiday ")).toBe("holiday");
    expect(code("  ")).toBeNull();
    expect(code(null)).toBeNull();
    expect(code()).toBeUndefined();
  });
});

describe("the code in a staff price", () => {
  it("tells keep (left out) from take off (null or blank) from claim (text)", () => {
    const code = (o: object) =>
      priceTripSchema.parse({ tripId: BOAT.boatId, boats: [], ...o }).offerCode;
    expect(code({})).toBeUndefined();
    expect(code({ offerCode: null })).toBeNull();
    expect(code({ offerCode: "" })).toBeNull();
    expect(code({ offerCode: "HOLIDAY" })).toBe("HOLIDAY");
  });

  it("changes by itself only when it's said: null takes it off, and nothing is refused", () => {
    const code = (o: object) => changeTripCodeSchema.parse({ tripId: BOAT.boatId, ...o }).offerCode;
    expect(code({ offerCode: null })).toBeNull();
    expect(code({ offerCode: "HOLIDAY" })).toBe("HOLIDAY");
    expect(() => code({})).toThrow();
  });

  it("comes with a new trip's price", () => {
    const trip = createTripSchema.parse({
      customer: { customerId: BOAT.boatId },
      boats: [BOAT],
      source: "PHONE",
      price: { offerCode: "HOLIDAY" },
    });
    expect(trip.price?.offerCode).toBe("HOLIDAY");
  });
});
