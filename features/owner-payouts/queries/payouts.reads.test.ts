import { describe, expect, it } from "vitest";
import type { PayoutLine } from "../payout.types";
import { canReceive, owedNowCents } from "./payouts.reads";

describe("canReceive", () => {
  const ready = { stripeAccountId: "acct_1", stripePayoutsEnabled: true, isHouse: false };
  it("needs a Stripe account that Stripe says is ready, and never the house account", () => {
    expect(canReceive(ready)).toBe(true);
    expect(canReceive({ ...ready, stripeAccountId: null })).toBe(false);
    expect(canReceive({ ...ready, stripePayoutsEnabled: false })).toBe(false);
    expect(canReceive({ ...ready, isHouse: true })).toBe(false);
  });
});

describe("owedNowCents", () => {
  const line = (payable: boolean, unpaidCents: number) =>
    ({ payable, position: { unpaidCents } }) as unknown as PayoutLine;
  it("counts what isn't in the owner's bank yet, once the line is payable", () => {
    expect(owedNowCents(line(true, 50_000))).toBe(50_000);
    expect(owedNowCents(line(false, 50_000))).toBe(0);
  });
  it("never goes below zero when more went out than is owed", () => {
    expect(owedNowCents(line(true, -1_000))).toBe(0);
  });
});
