import { describe, expect, it } from "vitest";
import { attentionGroup, attentionSeverity, relativeTo, splitAttentionLabel } from "./attention";

const now = new Date("2026-10-22T15:00:00Z");
const hours = (h: number) => new Date(now.getTime() + h * 3_600_000);

describe("attentionSeverity", () => {
  it("is always now for money in the wrong place, disputes and clashes", () => {
    expect(attentionSeverity({ flag: "PAID_NOT_RESERVED", at: hours(240) }, now)).toBe(3);
    expect(attentionSeverity({ flag: "DISPUTE_OPEN", at: hours(240) }, now)).toBe(3);
    expect(attentionSeverity({ flag: "IMPORT_CLASH", at: hours(240) }, now)).toBe(3);
    expect(attentionSeverity({ flag: "PAYOUT_PROBLEM", at: hours(-1) }, now)).toBe(3);
  });

  it("is now once the moment has passed, soon within three days, else later", () => {
    expect(attentionSeverity({ flag: "BALANCE_OVERDUE", at: hours(-2) }, now)).toBe(3);
    expect(attentionSeverity({ flag: "INQUIRY_REPLY_DUE", at: now }, now)).toBe(3);
    expect(attentionSeverity({ flag: "HOLD_EXPIRING", at: hours(5) }, now)).toBe(2);
    expect(attentionSeverity({ flag: "NOT_CONFIRMED_SOON", at: hours(72) }, now)).toBe(2);
    expect(attentionSeverity({ flag: "INSURANCE_EXPIRING", at: hours(73) }, now)).toBe(1);
  });
});

describe("attentionGroup", () => {
  it("files every kind of line under an area", () => {
    expect(attentionGroup("OWNER_PAY_DECISION")).toBe("money");
    expect(attentionGroup("HOLD_EXPIRING")).toBe("trips");
    expect(attentionGroup("INQUIRY_REPLY_DUE")).toBe("inquiries");
    expect(attentionGroup("INSURANCE_EXPIRING")).toBe("fleet");
  });
});

describe("splitAttentionLabel", () => {
  it("splits at the first colon", () => {
    expect(splitAttentionLabel("Balance overdue: Maria Lopez, KOS-1042")).toEqual({
      kind: "Balance overdue",
      subject: "Maria Lopez, KOS-1042",
    });
    expect(splitAttentionLabel("Owner payout failed: Lady K, KOS-1001 (bank: closed)")).toEqual({
      kind: "Owner payout failed",
      subject: "Lady K, KOS-1001 (bank: closed)",
    });
  });

  it("keeps a label with no colon whole", () => {
    expect(splitAttentionLabel("Dispute open")).toEqual({ kind: "Dispute open", subject: "" });
  });
});

describe("relativeTo", () => {
  it("reads minutes, hours and days, ahead or behind", () => {
    expect(relativeTo(now, now)).toBe("now");
    expect(relativeTo(new Date(now.getTime() + 12 * 60_000), now)).toBe("in 12m");
    expect(relativeTo(hours(-3), now)).toBe("3h ago");
    expect(relativeTo(hours(47), now)).toBe("in 47h");
    expect(relativeTo(hours(-72), now)).toBe("3d ago");
  });
});
