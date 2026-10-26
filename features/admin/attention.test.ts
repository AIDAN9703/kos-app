import { describe, expect, it } from "vitest";
import { relativeTo, splitAttentionLabel } from "./attention";

const now = new Date("2026-10-22T15:00:00Z");
const hours = (h: number) => new Date(now.getTime() + h * 3_600_000);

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
