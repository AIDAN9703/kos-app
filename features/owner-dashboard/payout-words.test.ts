import { describe, expect, it } from "vitest";
import {
  charterPayoutWords,
  lastPayoutFor,
  ownerPayoutWords,
  payoutHow,
  type PayoutMethodNow,
} from "./payout-words";
import type { OwnerPayState, OwnerPayoutRow } from "./owner.types";

// KOS-1042: Sat Nov 7, 10:00 AM–2:00 PM EST in Miami; the run pays it Sun Nov 8 (PORTALS 8.6, 8.7).
const TZ = "America/New_York";
const PAYOUT_ON = new Date("2026-11-08T16:00:00Z");
const STRIPE: PayoutMethodNow = { method: "STRIPE", bankLast4: "4421" };
const ZELLE: PayoutMethodNow = { method: "ZELLE", bankLast4: null };

const words = (
  payState: OwnerPayState,
  how: PayoutMethodNow = STRIPE,
  lastPayout: Parameters<typeof ownerPayoutWords>[0]["lastPayout"] = null,
  released = true
) => ownerPayoutWords({ payState, how, released, payoutOn: PAYOUT_ON, timezone: TZ, lastPayout });

describe("ownerPayoutWords (PORTALS 8.7)", () => {
  it("says Upcoming before the trip: paid once KOS releases it, by how the owner is paid (B37)", () => {
    expect(words("BOOKED")).toMatchObject({
      chip: "Upcoming",
      sentence: "Paid to your bank once KOS releases it, after the charter.",
    });
    expect(words("BOOKED", ZELLE)).toMatchObject({
      chip: "Upcoming",
      sentence: "KOS sends it by Zelle once it releases it, after the charter.",
    });
    expect(words("BOOKED", { method: null, bankLast4: null })?.sentence).toBe(
      "Paid once KOS releases it, after you set up how you're paid."
    );
  });

  it("says To be released after the trip until KOS releases it, never a day", () => {
    expect(words("HELD", STRIPE, null, false)).toMatchObject({
      chip: "To be released",
      sentence: "Paid to your bank •••4421 once KOS releases it.",
    });
    expect(words("TO_BE_PAID", STRIPE, null, false)).toMatchObject({
      chip: "To be released",
      sentence: "Paid to your bank •••4421 once KOS releases it.",
    });
    // A Zelle has no day to promise: KOS sends it when it releases it.
    expect(words("TO_BE_PAID", ZELLE)).toMatchObject({
      chip: "To be released",
      sentence: "KOS sends it by Zelle once it releases it.",
    });
  });

  it("says Scheduled with the run's day once KOS released a direct deposit", () => {
    expect(words("HELD")).toMatchObject({
      chip: "Scheduled",
      sentence: "Releases to your bank •••4421 on Sun, Nov 8.",
    });
    expect(words("TO_BE_PAID")).toMatchObject({
      chip: "Scheduled",
      sentence: "Paid to your bank •••4421 on Sun, Nov 8.",
    });
  });

  it("says Sending while it's on its way", () => {
    expect(words("SENDING")).toMatchObject({
      chip: "Sending",
      sentence: "On its way to your bank. Banks take 1–2 business days.",
    });
  });

  it("says Paid with the day and the method", () => {
    const at = new Date("2026-11-09T15:00:00Z");
    expect(words("PAID", STRIPE, { status: "PAID", method: "STRIPE", at })?.sentence).toBe(
      "Nov 9 · direct deposit to your bank •••4421"
    );
    expect(words("PAID", ZELLE, { status: "PAID", method: "ZELLE", at })?.sentence).toBe(
      "Nov 9 · Zelle"
    );
    expect(words("PAID_TO_PREVIOUS")).toMatchObject({
      chip: "Paid to the previous owner",
      sentence: "Ask KOS if that's not right.",
    });
  });

  it("says On hold for a cancellation being settled and for a dispute", () => {
    expect(words("DECIDING")).toMatchObject({
      chip: "On hold",
      sentence: "The charter was cancelled. KOS is settling your share and will email you.",
    });
    expect(words("DISPUTE")).toMatchObject({
      chip: "On hold",
      sentence: "A card dispute is open on this charter.",
    });
  });

  it("says Problem for a returned payout and Taken back for a reversed one", () => {
    const at = new Date("2026-11-09T15:00:00Z");
    expect(words("TO_BE_PAID", STRIPE, { status: "FAILED", method: "STRIPE", at })).toMatchObject({
      chip: "Problem",
      sentence: "Your bank returned it. Update your bank.",
    });
    expect(words("NONE", STRIPE, { status: "REVERSED", method: "STRIPE", at })).toMatchObject({
      chip: "Taken back",
      sentence: "Returned after a cancellation.",
    });
    // A cancellation being settled still says On hold.
    expect(words("DECIDING", STRIPE, { status: "REVERSED", method: "STRIPE", at })?.chip).toBe(
      "On hold"
    );
  });

  it("says nothing when nothing is owed", () => {
    expect(words("NONE")).toBeNull();
  });

  it("never says Stripe to a Zelle owner, nor 'within a day or two'", () => {
    const states: OwnerPayState[] = [
      "BOOKED",
      "TO_BE_PAID",
      "HELD",
      "SENDING",
      "PAID",
      "DECIDING",
      "DISPUTE",
      "ON_HOLD",
    ];
    for (const state of states) {
      const w = words(state, ZELLE);
      expect(w?.sentence ?? "").not.toMatch(/stripe/i);
      expect(w?.sentence ?? "").not.toMatch(/day or two/);
    }
  });
});

describe("lastPayoutFor and charterPayoutWords", () => {
  const row = (over: Partial<OwnerPayoutRow>): OwnerPayoutRow => ({
    id: "p1",
    tripBoatId: "tb-1",
    amountCents: 2_400_00,
    method: "STRIPE",
    status: "PAID",
    isCorrection: false,
    at: new Date("2026-11-09T15:00:00Z"),
    tripRef: "KOS-1042",
    boatName: "Kismet",
    tripStartsAt: new Date("2026-11-07T15:00:00Z"),
    timezone: TZ,
    ...over,
  });

  it("takes the latest row for the charter, corrections left out", () => {
    const rows = [
      row({ id: "a", status: "FAILED", at: new Date("2026-11-08T16:00:00Z") }),
      row({ id: "b", status: "PAID", at: new Date("2026-11-10T16:00:00Z") }),
      row({ id: "c", isCorrection: true, at: new Date("2026-11-11T16:00:00Z") }),
      row({ id: "d", tripBoatId: "tb-2", at: new Date("2026-11-12T16:00:00Z") }),
    ];
    expect(lastPayoutFor(rows, "tb-1")).toEqual({
      status: "PAID",
      method: "STRIPE",
      at: new Date("2026-11-10T16:00:00Z"),
    });
    expect(lastPayoutFor(rows, "tb-9")).toBeNull();
  });

  it("works out the payout day from the trip's end on its own clock, once released", () => {
    const c = {
      id: "tb-1",
      payState: "TO_BE_PAID" as const,
      released: true,
      endsAt: new Date("2026-11-07T19:00:00Z"),
      timezone: TZ,
    };
    expect(charterPayoutWords(c, STRIPE, [], new Date("2026-11-07T20:00:00Z"))?.sentence).toBe(
      "Paid to your bank •••4421 on Sun, Nov 8."
    );
    expect(
      charterPayoutWords({ ...c, released: false }, STRIPE, [], new Date("2026-11-07T20:00:00Z"))
        ?.sentence
    ).toBe("Paid to your bank •••4421 once KOS releases it.");
    expect(
      charterPayoutWords({ ...c, payState: null }, STRIPE, [], new Date("2026-10-19T14:00:00Z"))
    ).toBeNull();
  });
});

describe("payoutHow", () => {
  it("names the way the money goes", () => {
    expect(payoutHow(STRIPE)).toBe("Direct deposit to your bank •••4421");
    expect(payoutHow({ method: "STRIPE", bankLast4: null })).toBe("Direct deposit");
    expect(payoutHow(ZELLE)).toBe("Sent by Zelle");
    expect(payoutHow({ method: null, bankLast4: null })).toBe("Once you set up how you're paid");
  });
});
