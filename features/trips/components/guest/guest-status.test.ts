import { describe, expect, it } from "vitest";
import type { MyTripVM } from "@/features/trips/my-trips.types";
import type { TripMoney } from "@/shared/money";
import { guestNextStep } from "./guest-status";

const money = (patch: Partial<TripMoney> = {}): TripMoney => ({
  totalCents: 200_000,
  feeCents: 7_680,
  receivedCents: 0,
  refundedCents: 0,
  paidCents: 0,
  clearingCents: 0,
  balanceCents: 200_000,
  refundDueCents: 0,
  depositCents: 100_000,
  dueDate: "2026-11-20",
  requiredToReserveCents: 100_000,
  status: "UNPAID",
  overdue: false,
  disputed: false,
  options: [
    { option: "DEPOSIT", amountCents: 100_000 },
    { option: "FULL", amountCents: 200_000 },
  ],
  ...patch,
});

function trip(patch: Partial<MyTripVM> = {}): MyTripVM {
  return {
    tripId: "t1",
    tripRef: "KOS-1042",
    stage: "QUOTED",
    boatName: "Sea Breeze",
    image: null,
    startsAt: new Date("2026-11-27T15:00:00Z"),
    timezone: "America/New_York",
    totalCents: 200_000,
    balanceCents: 200_000,
    paymentStatus: "UNPAID",
    dueDate: "2026-11-20",
    boats: [],
    lines: [],
    money: money(),
    payments: [],
    refunds: [],
    openCheckoutOption: null,
    holdExpiresAt: null,
    occasion: null,
    guestNotes: null,
    gratuityNote: "",
    canPay: true,
    payLock: null,
    inCheckout: false,
    closed: null,
    confirmedAt: null,
    ...patch,
  };
}

describe("guestNextStep", () => {
  it("asks for the deposit on a quote, with the hold", () => {
    const text = guestNextStep(trip({ holdExpiresAt: new Date("2026-11-03T22:00:00Z") }));
    expect(text).toContain("pay the deposit of $1,000.00");
    expect(text).toContain("held until Nov 3, 5:00 PM");
  });

  it("asks for the full price inside the balance window", () => {
    const text = guestNextStep(
      trip({ money: money({ options: [{ option: "FULL", amountCents: 200_000 }] }) })
    );
    expect(text).toBe("Next: pay $2,000.00 to reserve your date.");
  });

  it("says a bank payment is clearing instead of asking again", () => {
    expect(guestNextStep(trip({ money: money({ clearingCents: 100_000 }) }))).toContain("clearing");
  });

  it("gives the balance and its due date once reserved", () => {
    const reserved = trip({
      stage: "RESERVED",
      money: money({ paidCents: 100_000, balanceCents: 100_000 }),
    });
    expect(guestNextStep(reserved)).toBe(
      "Reserved. Next: the balance of $1,000.00 is due by Nov 20."
    );
    const paid = trip({ stage: "RESERVED", money: money({ paidCents: 200_000, balanceCents: 0 }) });
    expect(guestNextStep(paid)).toContain("Paid in full");
  });

  it("covers the other stages", () => {
    expect(guestNextStep(trip({ stage: "REQUESTED" }))).toContain("check the date with the owner");
    expect(
      guestNextStep(trip({ stage: "CONFIRMED", money: money({ balanceCents: 0 }) }))
    ).toContain("48 hours");
    expect(guestNextStep(trip({ stage: "COMPLETED", money: money({ balanceCents: 0 }) }))).toBe(
      "Thanks for sailing with KOS Yachts."
    );
    expect(guestNextStep(trip({ stage: "LOST" }))).toContain("closed");
    expect(
      guestNextStep(
        trip({
          stage: "CANCELLED",
          closed: { at: new Date("2026-11-02T15:00:00Z"), reason: "WEATHER", stage: "CANCELLED" },
        })
      )
    ).toBe("This trip was cancelled on Nov 2, 2026.");
    expect(guestNextStep(trip({ inCheckout: true }))).toContain("isn't paid yet");
  });

  it("lets a guest back from Stripe finish paying while the time is held", () => {
    const back = guestNextStep(
      trip({ inCheckout: true, holdExpiresAt: new Date("2026-11-03T22:00:00Z") })
    );
    expect(back).toBe(
      "This booking isn't paid yet. Your time is held until 5:00 PM while you finish paying."
    );
    expect(guestNextStep(trip({ inCheckout: true, canPay: false }))).toContain(
      "nothing was charged"
    );
  });
});
