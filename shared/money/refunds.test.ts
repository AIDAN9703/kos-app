import { describe, expect, it } from "vitest";
import { cancellationOwnerShareCents, suggestRefundCreditCents } from "./refunds";

describe("suggestRefundCreditCents", () => {
  it("lowers the price by the whole refund when nothing was overpaid", () => {
    expect(
      suggestRefundCreditCents({
        refundCents: 30_000,
        paidBeforeCents: 100_000,
        totalBeforeCents: 100_000,
      })
    ).toBe(30_000);
    expect(
      suggestRefundCreditCents({
        refundCents: 30_000,
        paidBeforeCents: 50_000,
        totalBeforeCents: 100_000,
      })
    ).toBe(30_000);
  });

  it("lowers nothing when the refund gives back money paid twice", () => {
    expect(
      suggestRefundCreditCents({
        refundCents: 50_000,
        paidBeforeCents: 150_000,
        totalBeforeCents: 100_000,
      })
    ).toBe(0);
    expect(
      suggestRefundCreditCents({
        refundCents: 20_000,
        paidBeforeCents: 150_000,
        totalBeforeCents: 100_000,
      })
    ).toBe(0);
  });

  it("lowers the price by the part beyond the overpayment", () => {
    expect(
      suggestRefundCreditCents({
        refundCents: 80_000,
        paidBeforeCents: 150_000,
        totalBeforeCents: 100_000,
      })
    ).toBe(30_000);
  });

  it("refuses fractions", () => {
    expect(() =>
      suggestRefundCreditCents({ refundCents: 1.5, paidBeforeCents: 0, totalBeforeCents: 0 })
    ).toThrow(RangeError);
  });
});

describe("cancellationOwnerShareCents", () => {
  it("is the owner's share of what KOS kept", () => {
    // Owner pay 60% of a $2,000 trip; KOS kept the $1,000 deposit → $600.
    expect(
      cancellationOwnerShareCents({
        ownerPayCents: 120_000,
        totalBeforeCreditsCents: 200_000,
        keptCents: 100_000,
      })
    ).toBe(60_000);
    expect(
      cancellationOwnerShareCents({
        ownerPayCents: 100_000,
        totalBeforeCreditsCents: 300_000,
        keptCents: 100_000,
      })
    ).toBe(33_333);
    expect(
      cancellationOwnerShareCents({
        ownerPayCents: 100_000,
        totalBeforeCreditsCents: 300_000,
        keptCents: 200_000,
      })
    ).toBe(66_667);
  });

  it("is the full owner pay when KOS kept everything, and never more", () => {
    expect(
      cancellationOwnerShareCents({
        ownerPayCents: 120_000,
        totalBeforeCreditsCents: 200_000,
        keptCents: 200_000,
      })
    ).toBe(120_000);
    expect(
      cancellationOwnerShareCents({
        ownerPayCents: 120_000,
        totalBeforeCreditsCents: 200_000,
        keptCents: 250_000,
      })
    ).toBe(120_000);
  });

  it("is 0 when nothing was kept, there was no price, or no owner pay", () => {
    expect(
      cancellationOwnerShareCents({
        ownerPayCents: 120_000,
        totalBeforeCreditsCents: 200_000,
        keptCents: 0,
      })
    ).toBe(0);
    expect(
      cancellationOwnerShareCents({
        ownerPayCents: 120_000,
        totalBeforeCreditsCents: 200_000,
        keptCents: -5,
      })
    ).toBe(0);
    expect(
      cancellationOwnerShareCents({
        ownerPayCents: 120_000,
        totalBeforeCreditsCents: 0,
        keptCents: 10_000,
      })
    ).toBe(0);
    expect(
      cancellationOwnerShareCents({
        ownerPayCents: 0,
        totalBeforeCreditsCents: 200_000,
        keptCents: 10_000,
      })
    ).toBe(0);
  });

  it("refuses fractions", () => {
    expect(() =>
      cancellationOwnerShareCents({
        ownerPayCents: 1.5,
        totalBeforeCreditsCents: 100,
        keptCents: 100,
      })
    ).toThrow(RangeError);
  });
});
