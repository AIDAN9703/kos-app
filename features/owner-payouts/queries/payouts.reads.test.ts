import { describe, expect, it } from "vitest";
import type { PayoutLine } from "../payout.types";
import { canReceive, owedNowCents, payoutSetupFrom } from "./payouts.reads";

describe("canReceive", () => {
  const ready = { stripeAccountId: "acct_1", stripePayoutsEnabled: true, isHouse: false };
  it("needs a Stripe account that Stripe says is ready, and never the house account", () => {
    expect(canReceive(ready)).toBe(true);
    expect(canReceive({ ...ready, stripeAccountId: null })).toBe(false);
    expect(canReceive({ ...ready, stripePayoutsEnabled: false })).toBe(false);
    expect(canReceive({ ...ready, isHouse: true })).toBe(false);
  });
});

describe("payoutSetupFrom", () => {
  it("shows started and ready separately", () => {
    const base = {
      payoutMethod: null,
      zelleContact: null,
      stripeAccountId: null,
      stripePayoutsEnabled: false,
      stripeBankLast4: null,
    };
    expect(payoutSetupFrom(base)).toMatchObject({ stripeStarted: false, stripeReady: false });
    expect(payoutSetupFrom({ ...base, stripeAccountId: "acct_1" })).toMatchObject({
      stripeStarted: true,
      stripeReady: false,
    });
    expect(
      payoutSetupFrom({
        ...base,
        stripeAccountId: "acct_1",
        stripePayoutsEnabled: true,
        stripeBankLast4: "6789",
      })
    ).toEqual({
      payoutMethod: null,
      zelleContact: null,
      stripeStarted: true,
      stripeReady: true,
      stripeBankLast4: "6789",
    });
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
