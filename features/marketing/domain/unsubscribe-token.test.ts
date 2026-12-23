import { describe, expect, it } from "vitest";
import { customerIdOfToken, unsubscribeToken } from "./unsubscribe-token";

const SECRET = "test-secret";
const ROBIN = "0b9e4f2c-5d1a-4c3e-9f7b-1a2b3c4d5e6f";
const DANA = "0b9e4f2c-5d1a-4c3e-9f7b-1a2b3c4d5e70";

describe("the unsubscribe link's token (rule 14.2)", () => {
  it("is short, safe in an address, always the same, and names its customer", () => {
    const token = unsubscribeToken(SECRET, ROBIN);
    expect(token).toMatch(/^[A-Za-z0-9_-]{44}$/);
    expect(unsubscribeToken(SECRET, ROBIN.toUpperCase())).toBe(token);
    expect(customerIdOfToken(SECRET, token)).toBe(ROBIN);
  });

  it("can't be made up: another secret, someone else's id, a changed or cut token, junk", () => {
    const token = unsubscribeToken(SECRET, ROBIN);
    expect(customerIdOfToken("another-secret", token)).toBeNull();
    const danas = unsubscribeToken(SECRET, DANA).slice(0, 22) + token.slice(22);
    expect(customerIdOfToken(SECRET, danas)).toBeNull();
    expect(
      customerIdOfToken(SECRET, token.slice(0, 43) + (token[43] === "A" ? "B" : "A"))
    ).toBeNull();
    expect(customerIdOfToken(SECRET, token.slice(0, 43))).toBeNull();
    for (const junk of ["", "not-a-token", "x".repeat(44), ROBIN]) {
      expect(customerIdOfToken(SECRET, junk), junk).toBeNull();
    }
  });

  it("is only ever made for a customer id", () => {
    expect(() => unsubscribeToken(SECRET, "robin@example.com")).toThrow(RangeError);
  });
});
