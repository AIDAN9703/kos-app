import { describe, expect, it } from "vitest";
import { rateFor, touchesRateSettings } from "./boat-money";

/** A boat's owner nets and margin settings, by the viewer's money permissions. */
describe("boat money by permission", () => {
  const rate = {
    id: "r1",
    unit: "HOUR" as const,
    quantity: 4,
    guestPriceCents: 100_000,
    ownerNetCents: 70_000 as number | null,
    isActive: true,
  };

  it("shows the owner's net with economics, and says it has one", () => {
    expect(rateFor(rate, true)).toEqual({ ...rate, hasOwnerNet: true });
  });

  it("blanks the net without economics, keeping the guest price and that it has one", () => {
    expect(rateFor(rate, false)).toEqual({ ...rate, ownerNetCents: null, hasOwnerNet: true });
    expect(rateFor({ ...rate, ownerNetCents: null }, false).hasOwnerNet).toBe(false);
    expect(rateFor({ ...rate, ownerNetCents: null }, true).hasOwnerNet).toBe(false);
  });

  it("knows a patch that changes the markup or the cleaning fee", () => {
    expect(touchesRateSettings({ markupPercent: 20 })).toBe(true);
    expect(touchesRateSettings({ cleaningFeeCents: null })).toBe(true);
    const others = { turnaroundMinutes: 30, instantBook: true };
    expect(touchesRateSettings(others)).toBe(false);
    expect(touchesRateSettings({ markupPercent: undefined })).toBe(false);
    expect(touchesRateSettings({})).toBe(false);
  });
});
