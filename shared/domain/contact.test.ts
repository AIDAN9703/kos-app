import { describe, expect, it } from "vitest";
import {
  RELAY_ADDRESS_PATTERN,
  greetingName,
  isFollowableAddress,
  isRelayAddress,
  isStandInName,
  loginEmailToFollow,
  normalizeEmail,
  normalizePhone,
  phoneDigits,
} from "./contact";

describe("normalizeEmail", () => {
  it("trims and lowercases", () => {
    expect(normalizeEmail("  Maria.Lopez@Example.COM ")).toBe("maria.lopez@example.com");
  });

  it("is null when there's nothing", () => {
    expect(normalizeEmail("")).toBeNull();
    expect(normalizeEmail("   ")).toBeNull();
    expect(normalizeEmail(null)).toBeNull();
    expect(normalizeEmail(undefined)).toBeNull();
  });

  it("keeps a relay address (isRelayAddress decides)", () => {
    expect(normalizeEmail("Guest@Relay.Boatsetter.com")).toBe("guest@relay.boatsetter.com");
  });
});

describe("isRelayAddress", () => {
  it.each([
    "guest-8812@relay.boatsetter.com",
    "x@boatsetter.com",
    "abc123@messages.getmyboat.com",
    "lead@reply.getmyboat.co",
    "someone@reply.example.com",
    "someone@relay-mail.example.org",
    "someone@inquiry.example.net",
    "  Guest@RELAY.BOATSETTER.COM ",
  ])("knows %s is a relay", (email) => {
    expect(isRelayAddress(email)).toBe(true);
  });

  it.each([
    "maria@example.com",
    "boatsetter@gmail.com",
    "me@myboatsetter.com",
    "relay@example.com",
    "team@kosyachts.com",
  ])("knows %s is a real address", (email) => {
    expect(isRelayAddress(email)).toBe(false);
  });

  it("is the SQL regex from SCHEMA §8.3", () => {
    expect(RELAY_ADDRESS_PATTERN.source).toBe(
      "@((reply|relay|inquiry)[a-z0-9.-]*|([a-z0-9-]+\\.)*(boatsetter|getmyboat))\\.[a-z]{2,}$"
    );
    expect(RELAY_ADDRESS_PATTERN.flags).toBe("");
  });
});

describe("normalizePhone", () => {
  it("makes a 10-digit number a US E.164 number", () => {
    expect(normalizePhone("(305) 555-1234")).toBe("+13055551234");
    expect(normalizePhone("305.555.1234")).toBe("+13055551234");
  });

  it("keeps the country code after a +", () => {
    expect(normalizePhone("+44 20 7946 0958")).toBe("+442079460958");
    expect(normalizePhone(" +1 (305) 555-1234 ")).toBe("+13055551234");
  });

  it("reads 11 digits starting with 1 as a US number with its country code", () => {
    expect(normalizePhone("1-305-555-1234")).toBe("+13055551234");
  });

  it("keeps other numbers as typed", () => {
    expect(normalizePhone(" 555 1234 ")).toBe("555 1234");
    expect(normalizePhone("30 6912345678")).toBe("30 6912345678");
    expect(normalizePhone("23055512345")).toBe("23055512345");
  });

  it("is null under 7 digits", () => {
    expect(normalizePhone("555-123")).toBeNull();
    expect(normalizePhone("call me")).toBeNull();
    expect(normalizePhone("")).toBeNull();
    expect(normalizePhone(null)).toBeNull();
    expect(normalizePhone(undefined)).toBeNull();
  });
});

describe("phoneDigits", () => {
  it("is every digit, like digits(p) in SQL", () => {
    expect(phoneDigits("+1 (305) 555-1234")).toBe("13055551234");
    expect(phoneDigits("555-1234")).toBe("5551234");
  });

  it("is null under 7 digits", () => {
    expect(phoneDigits("555-123")).toBeNull();
    expect(phoneDigits(null)).toBeNull();
    expect(phoneDigits(undefined)).toBeNull();
  });
});

describe("greetingName", () => {
  it("is the first word", () => {
    expect(greetingName("Maria Lopez")).toBe("Maria");
    expect(greetingName("  Jean-Luc   Picard ")).toBe("Jean-Luc");
    expect(greetingName("Cher")).toBe("Cher");
  });

  it("greets a blank name as there", () => {
    expect(greetingName("")).toBe("there");
    expect(greetingName("   ")).toBe("there");
  });
});

describe("loginEmailToFollow", () => {
  it("is the login's email, normalized, once it's confirmed", () => {
    expect(loginEmailToFollow({ email: " New@Example.COM ", emailVerified: true })).toBe(
      "new@example.com"
    );
    expect(loginEmailToFollow({ email: "new@example.com", emailVerified: false })).toBeNull();
    expect(loginEmailToFollow({ email: "", emailVerified: true })).toBeNull();
    expect(loginEmailToFollow(null)).toBeNull();
  });

  it("never follows a relay or stand-in address", () => {
    expect(isFollowableAddress("guest@example.com")).toBe(true);
    expect(isFollowableAddress("abc@reply.boatsetter.com")).toBe(false);
    expect(isFollowableAddress("leo.captain@kos.placeholder")).toBe(false);
    expect(
      loginEmailToFollow({ email: "abc@reply.boatsetter.com", emailVerified: true })
    ).toBeNull();
    expect(
      loginEmailToFollow({ email: "leo.captain@kos.placeholder", emailVerified: true })
    ).toBeNull();
  });
});

describe("isStandInName", () => {
  it('is a blank, "Guest", or the start of the email, in any case', () => {
    for (const name of ["", "  ", "Guest", "jsmith88", "JSmith88 "]) {
      expect(isStandInName(name, "jsmith88@example.com")).toBe(true);
    }
  });

  it("is not a name someone gave", () => {
    expect(isStandInName("Jane Smith", "jsmith88@example.com")).toBe(false);
    expect(isStandInName("Jsmith", null)).toBe(false);
  });
});
