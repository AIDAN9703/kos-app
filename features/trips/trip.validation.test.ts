import { describe, expect, it } from "vitest";
import { guestTripSchema, instantBookSchema } from "./trip.validation";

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

const schemas = [
  ["request to book", guestTripSchema, {}],
  ["Instant Book", instantBookSchema, { option: "DEPOSIT" }],
] as const;

describe.each(schemas)("%s", (_, schema, extra) => {
  it("refuses a booking without the tick", () => {
    for (const termsAgreed of [undefined, false, "true", 1]) {
      const result = schema.safeParse({ boat: BOAT, ...extra, termsAgreed });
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
    const result = schema.parse({
      boat: BOAT,
      ...extra,
      termsAgreed: true,
      terms: { ip: "1.2.3.4", userAgent: "forged" },
    });
    expect(result.termsAgreed).toBe(true);
    expect(result).not.toHaveProperty("terms");
  });
});
