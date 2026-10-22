import { describe, expect, it } from "vitest";
import type { Actor } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import {
  awaitsDecision,
  directDepositStart,
  holdReason,
  methodWords,
  requireOwnerMoneyAccess,
  takesTransfers,
  transferDescription,
  tripDay,
} from "./payout-rules";

const ready = {
  payoutMethod: "STRIPE" as const,
  stripeAccountId: "acct_1",
  stripePayoutsEnabled: true,
  isHouse: false,
};

describe("awaitsDecision", () => {
  it("is true for the holds that wait for staff to decide owner pay", () => {
    expect(awaitsDecision("CANCELLED_AWAITING_DECISION")).toBe(true);
    expect(awaitsDecision("DROPPED_AWAITING_DECISION")).toBe(true);
    expect(awaitsDecision("REFUNDED_BEFORE_TRIP")).toBe(true);
  });
  it("is false for a dispute, a trip that isn't booked, and no hold", () => {
    expect(awaitsDecision("DISPUTE_OPEN")).toBe(false);
    expect(awaitsDecision("NOT_BOOKED")).toBe(false);
    expect(awaitsDecision(null)).toBe(false);
  });
});

describe("takesTransfers", () => {
  it("needs direct deposit chosen, a ready Stripe account, and not the house account", () => {
    expect(takesTransfers(ready)).toBe(true);
    expect(takesTransfers({ ...ready, payoutMethod: "ZELLE" })).toBe(false);
    expect(takesTransfers({ ...ready, payoutMethod: null })).toBe(false);
    expect(takesTransfers({ ...ready, stripeAccountId: null })).toBe(false);
    expect(takesTransfers({ ...ready, stripePayoutsEnabled: false })).toBe(false);
    expect(takesTransfers({ ...ready, isHouse: true })).toBe(false);
  });
});

describe("holdReason", () => {
  it("says why the pay waits, with the suggestion after a cancellation", () => {
    expect(
      holdReason({ hold: "CANCELLED_AWAITING_DECISION", suggestedAfterCancelCents: 12_345 })
    ).toContain("$123.45");
    expect(holdReason({ hold: "DISPUTE_OPEN", suggestedAfterCancelCents: null })).toContain(
      "chargeback"
    );
    expect(
      holdReason({ hold: "DROPPED_AWAITING_DECISION", suggestedAfterCancelCents: null })
    ).toContain("dropped");
    expect(holdReason({ hold: "REFUNDED_BEFORE_TRIP", suggestedAfterCancelCents: null })).toContain(
      "refunded in full"
    );
    expect(holdReason({ hold: "NOT_BOOKED", suggestedAfterCancelCents: null })).toContain(
      "isn't booked"
    );
    expect(holdReason({ hold: null, suggestedAfterCancelCents: null })).toBe("");
  });
  it("leaves the amount out when there's no suggestion", () => {
    expect(
      holdReason({ hold: "CANCELLED_AWAITING_DECISION", suggestedAfterCancelCents: null })
    ).not.toContain("$");
  });
});

describe("directDepositStart", () => {
  const now = new Date("2026-10-22T15:00:00Z");
  it("starts direct deposit now when switching to it", () => {
    expect(directDepositStart("ZELLE", "STRIPE", now)).toEqual({ directDepositSince: now });
    expect(directDepositStart(null, "STRIPE", now)).toEqual({ directDepositSince: now });
  });
  it("changes nothing when staying on it or leaving it", () => {
    expect(directDepositStart("STRIPE", "STRIPE", now)).toEqual({});
    expect(directDepositStart("STRIPE", "ZELLE", now)).toEqual({});
    expect(directDepositStart(null, null, now)).toEqual({});
  });
});

describe("requireOwnerMoneyAccess", () => {
  const owner = (role: "OWNER" | "MANAGER", ownerAccountId = "oa-1"): Actor => ({
    kind: "OWNER",
    userId: "u-1",
    ownerAccountId,
    role,
  });
  it("lets the account's Owners in", () => {
    expect(() => requireOwnerMoneyAccess(owner("OWNER"), "oa-1")).not.toThrow();
  });
  it("keeps Managers and other accounts' owners out", () => {
    expect(() => requireOwnerMoneyAccess(owner("MANAGER"), "oa-1")).toThrow(AccessDenied);
    expect(() => requireOwnerMoneyAccess(owner("OWNER", "oa-2"), "oa-1")).toThrow(AccessDenied);
  });
  it("lets admins in and keeps brokers and guests out", () => {
    expect(() =>
      requireOwnerMoneyAccess({ kind: "STAFF", userId: "a", roles: ["admin"] }, "oa-1")
    ).not.toThrow();
    expect(() =>
      requireOwnerMoneyAccess({ kind: "STAFF", userId: "b", roles: ["broker"] }, "oa-1")
    ).toThrow(AccessDenied);
    expect(() => requireOwnerMoneyAccess({ kind: "GUEST", userId: "g" }, "oa-1")).toThrow(
      AccessDenied
    );
  });
  it("lets the system through (its door already checked)", () => {
    expect(() => requireOwnerMoneyAccess({ kind: "SYSTEM", reason: "test" }, "oa-1")).not.toThrow();
  });
});

describe("labels", () => {
  const l = {
    tripRef: "KOS-1042",
    boatName: "Sea Ray 42",
    // 01:30 UTC is still the evening before in New York.
    startsAt: new Date("2026-06-07T01:30:00Z"),
    timezone: "America/New_York",
  };
  it("formats the trip day in the trip's time zone", () => {
    expect(tripDay(l)).toBe("Sea Ray 42, Sat, Jun 6");
    expect(transferDescription(l)).toBe("KOS-1042 · Sea Ray 42 · Jun 6, 2026");
  });
  it("names each payout method", () => {
    expect(methodWords("STRIPE")).toBe("direct deposit");
    expect(methodWords("ZELLE")).toBe("Zelle");
    expect(methodWords("OUTSIDE_APP")).toBe("paid outside the app");
  });
});
