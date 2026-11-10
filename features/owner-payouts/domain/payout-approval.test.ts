import { describe, expect, it } from "vitest";
import {
  approvedSnapshot,
  awaitsApproval,
  bankApproval,
  payoutSetupFrom,
  waitingWords,
  zelleApproval,
  type PayoutApprovalFacts,
} from "./payout-approval";

const APPROVED_AT = new Date("2026-11-01T15:00:00Z");

/** An owner with nothing entered and nothing approved. */
const none: PayoutApprovalFacts = {
  zelleContact: null,
  stripeAccountId: null,
  stripePayoutsEnabled: false,
  stripeBankLast4: null,
  approvedZelleContact: null,
  approvedStripeAccountId: null,
  approvedBankLast4: null,
  payoutApprovedAt: null,
};

/** Zelle and a ready bank, both approved as they stand. */
const approved: PayoutApprovalFacts = {
  zelleContact: "sam@example.com",
  stripeAccountId: "acct_1",
  stripePayoutsEnabled: true,
  stripeBankLast4: "4421",
  approvedZelleContact: "sam@example.com",
  approvedStripeAccountId: "acct_1",
  approvedBankLast4: "4421",
  payoutApprovedAt: APPROVED_AT,
};

describe("payout approval (B39)", () => {
  it("has nothing to approve before anything is entered, or while Stripe isn't ready", () => {
    expect(zelleApproval(none)).toBeNull();
    expect(bankApproval(none)).toBeNull();
    expect(bankApproval({ ...none, stripeAccountId: "acct_1" })).toBeNull();
    expect(awaitsApproval(none)).toBe(false);
  });

  it("makes an owner's first Zelle and first bank wait", () => {
    const first = { ...none, zelleContact: "sam@example.com" };
    expect(zelleApproval(first)).toBe("WAITING");
    expect(waitingWords(first)).toEqual(["Zelle sam@example.com"]);
    const bank = {
      ...none,
      stripeAccountId: "acct_1",
      stripePayoutsEnabled: true,
      stripeBankLast4: "4421",
    };
    expect(bankApproval(bank)).toBe("WAITING");
    expect(waitingWords(bank)).toEqual(["Bank •••4421"]);
  });

  it("approves what was approved, as it stands", () => {
    expect(zelleApproval(approved)).toBe("APPROVED");
    expect(bankApproval(approved)).toBe("APPROVED");
    expect(awaitsApproval(approved)).toBe(false);
    expect(waitingWords(approved)).toEqual([]);
  });

  it("makes a changed Zelle wait, saying what it was", () => {
    const changed = { ...approved, zelleContact: "3055550142" };
    expect(zelleApproval(changed)).toBe("WAITING");
    expect(bankApproval(changed)).toBe("APPROVED");
    expect(waitingWords(changed)).toEqual(["Zelle (305) 555-0142 (was sam@example.com)"]);
  });

  it("makes a new bank or a new Stripe account wait", () => {
    expect(bankApproval({ ...approved, stripeBankLast4: "9876" })).toBe("WAITING");
    expect(waitingWords({ ...approved, stripeBankLast4: "9876" })).toEqual([
      "New bank •••9876 (was •••4421)",
    ]);
    expect(bankApproval({ ...approved, stripeAccountId: "acct_2" })).toBe("WAITING");
    expect(zelleApproval({ ...approved, stripeAccountId: "acct_2" })).toBe("APPROVED");
  });

  it("approves the details as they stand", () => {
    const changed = { ...approved, zelleContact: "new@example.com", stripeBankLast4: "9876" };
    expect(approvedSnapshot(changed)).toEqual({
      approvedZelleContact: "new@example.com",
      approvedStripeAccountId: "acct_1",
      approvedBankLast4: "9876",
    });
    expect(awaitsApproval({ ...changed, ...approvedSnapshot(changed) })).toBe(false);
  });

  it("approves only what waits: a bank Stripe can't pay out to yet still waits once it can", () => {
    // A new Zelle shown and approved while Stripe is still checking the owner's bank.
    const pending = {
      ...none,
      zelleContact: "sam@example.com",
      stripeAccountId: "acct_1",
      stripeBankLast4: "9876",
    };
    expect(waitingWords(pending)).toEqual(["Zelle sam@example.com"]);
    expect(approvedSnapshot(pending)).toEqual({
      approvedZelleContact: "sam@example.com",
      approvedStripeAccountId: null,
      approvedBankLast4: null,
    });
    const after = { ...pending, ...approvedSnapshot(pending), payoutApprovedAt: APPROVED_AT };
    expect(zelleApproval(after)).toBe("APPROVED");
    expect(bankApproval({ ...after, stripePayoutsEnabled: true })).toBe("WAITING");
  });

  it("keeps what was approved before when only one detail waits", () => {
    // A paused account's bank swapped, while only the Zelle waits.
    const swapped = {
      ...approved,
      stripePayoutsEnabled: false,
      stripeBankLast4: "9876",
      zelleContact: "new@example.com",
    };
    expect(approvedSnapshot(swapped)).toEqual({
      approvedZelleContact: "new@example.com",
      approvedStripeAccountId: "acct_1",
      approvedBankLast4: "4421",
    });
    expect(
      bankApproval({ ...swapped, ...approvedSnapshot(swapped), stripePayoutsEnabled: true })
    ).toBe("WAITING");
  });
});

describe("payoutSetupFrom", () => {
  it("shows started and ready separately", () => {
    const base = { ...none, payoutMethod: null };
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
      zelleApproval: null,
      bankApproval: "WAITING",
      waiting: ["Bank •••6789"],
    });
  });
});
