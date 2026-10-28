import { describe, expect, it } from "vitest";
import { ownerLinkMatches, ownerLinkToken, tripBoatIdOfToken, type OwnerLinkSeed } from "./owner-link";

const SECRET = "test-secret";
const seed: OwnerLinkSeed = {
  tripBoatId: "0b9e4f2c-5d1a-4c3e-9f7b-1a2b3c4d5e6f",
  boatId: "aa000000-0000-4000-8000-000000000001",
  ownerAccountId: "bb000000-0000-4000-8000-000000000002",
  askedAt: new Date("2026-11-02T19:00:00.000Z"),
};

describe("the answer link token (PORTALS 7.3)", () => {
  it("is short, URL-safe, names its trip boat and matches its own ask", () => {
    const token = ownerLinkToken(SECRET, seed);
    expect(token).toMatch(/^[A-Za-z0-9_-]{44}$/);
    expect(tripBoatIdOfToken(token)).toBe(seed.tripBoatId);
    expect(ownerLinkMatches(SECRET, token, seed)).toBe(true);
  });

  it("stops working when the owner is asked again, the boat is swapped or the owner changes", () => {
    const token = ownerLinkToken(SECRET, seed);
    expect(ownerLinkMatches(SECRET, token, { ...seed, askedAt: new Date("2026-11-02T20:00:00Z") })).toBe(false);
    expect(ownerLinkMatches(SECRET, token, { ...seed, boatId: "aa000000-0000-4000-8000-000000000009" })).toBe(false);
    expect(
      ownerLinkMatches(SECRET, token, { ...seed, ownerAccountId: "bb000000-0000-4000-8000-000000000009" })
    ).toBe(false);
    expect(ownerLinkMatches(SECRET, token, null)).toBe(false);
  });

  it("can't be forged: another secret, a changed signature, or junk", () => {
    const token = ownerLinkToken(SECRET, seed);
    expect(ownerLinkMatches("another-secret", token, seed)).toBe(false);
    const flipped = token.slice(0, 43) + (token[43] === "A" ? "B" : "A");
    expect(ownerLinkMatches(SECRET, flipped, seed)).toBe(false);
    expect(tripBoatIdOfToken("not-a-token")).toBeNull();
    expect(ownerLinkMatches(SECRET, "x".repeat(44), seed)).toBe(false);
  });
});
