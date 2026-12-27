import { describe, expect, it } from "vitest";
import type { MyTripVM } from "@/features/trips/my-trips.types";
import type { TripMoney } from "@/shared/money";
import {
  boatTimeWords,
  directionsUrl,
  guestStatus,
  guestTimeline,
  primaryAction,
  tripBar,
} from "./guest-status";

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

// 10:00 AM–2:00 PM on Miami's clock, Fri, Nov 27.
const STARTS = new Date("2026-11-27T15:00:00Z");
const ENDS = new Date("2026-11-27T19:00:00Z");
// Two weeks before.
const NOW = new Date("2026-11-13T15:00:00Z");

const boat = (patch: Partial<MyTripVM["boats"][number]> = {}): MyTripVM["boats"][number] => ({
  tripBoatId: "tb1",
  boatId: "b1",
  name: "Sea Breeze",
  image: null,
  startsAt: STARTS,
  endsAt: ENDS,
  guestCount: 4,
  dockInfo: null,
  pickupLocation: null,
  lengthFt: 30,
  capacity: 12,
  yearBuilt: 2022,
  locationLabel: "Miami Beach Marina",
  parkingInfo: null,
  fuelIncluded: false,
  rules: null,
  captain: null,
  ...patch,
});

function trip(patch: Partial<MyTripVM> = {}): MyTripVM {
  return {
    tripId: "t1",
    tripRef: "KOS-1042",
    stage: "QUOTED",
    boatName: "Sea Breeze",
    image: null,
    startsAt: STARTS,
    timezone: "America/New_York",
    totalCents: 200_000,
    balanceCents: 200_000,
    paymentStatus: "UNPAID",
    dueDate: "2026-11-20",
    boats: [boat()],
    lines: [],
    waitingCode: null,
    money: money(),
    overdue: false,
    payments: [],
    refunds: [],
    openCheckoutOption: null,
    holdExpiresAt: null,
    occasion: null,
    guestNotes: null,
    gratuityNote: "",
    canPay: true,
    termsNeeded: false,
    payLock: null,
    inCheckout: false,
    closed: null,
    confirmedAt: null,
    ...patch,
  };
}

/** A booked trip: the deposit paid Nov 2, the rest due Nov 20. */
const booked = (patch: Partial<MyTripVM> = {}) =>
  trip({
    stage: "RESERVED",
    money: money({
      paidCents: 100_000,
      balanceCents: 100_000,
      options: [{ option: "BALANCE", amountCents: 100_000 }],
    }),
    payments: [
      {
        amountCents: 100_000,
        method: "CARD",
        state: "SUCCEEDED",
        receivedAt: new Date("2026-11-02T15:00:00Z"),
      },
    ],
    ...patch,
  });

const paidInFull = (patch: Partial<MyTripVM> = {}) =>
  booked({
    money: money({ paidCents: 200_000, balanceCents: 0, options: [] }),
    canPay: false,
    ...patch,
  });

describe("time words", () => {
  it("gives a boat's time as every screen writes a range, with its zone and length", () => {
    expect(boatTimeWords({ startsAt: STARTS, endsAt: ENDS }, "America/New_York")).toBe(
      "10:00 AM–2:00 PM EST · 4 hours"
    );
    expect(
      boatTimeWords(
        { startsAt: new Date("2026-11-12T11:00:00Z"), endsAt: new Date("2026-11-12T15:00:00Z") },
        "America/New_York"
      )
    ).toBe("6:00 AM–10:00 AM EST · 4 hours");
    expect(
      boatTimeWords(
        { startsAt: STARTS, endsAt: new Date("2026-11-28T15:00:00Z") },
        "America/New_York"
      )
    ).toBe("10:00 AM–Sat 10:00 AM EST · 1 day");
    expect(boatTimeWords({ startsAt: STARTS, endsAt: ENDS }, "Europe/Athens")).toBe(
      "5:00 PM–9:00 PM Athens time · 4 hours"
    );
  });

  it("points directions at the pickup, else the boat's area", () => {
    expect(directionsUrl(boat({ pickupLocation: "Pier 5, Miami" }))).toBe(
      "https://www.google.com/maps/search/?api=1&query=Pier%205%2C%20Miami"
    );
    expect(directionsUrl(boat())).toContain("query=Miami%20Beach%20Marina");
    expect(directionsUrl(boat({ locationLabel: null }))).toBeNull();
  });
});

describe("guestStatus", () => {
  it("asks for the deposit on a quote, with the hold", () => {
    const status = guestStatus(trip({ holdExpiresAt: new Date("2026-11-03T22:00:00Z") }), NOW);
    expect(status.headline).toBe("Ready to book");
    expect(status.body).toBe(
      "Pay the deposit of $1,000.00 to reserve your date. Your date is held until Nov 3, 5:00 PM EST."
    );
  });

  it("puts the hold on the trip's own clock, and says whose it is", () => {
    const hold = { holdExpiresAt: new Date("2026-11-03T22:00:00Z"), timezone: "America/Chicago" };
    expect(guestStatus(trip(hold), NOW).body).toContain("held until Nov 3, 4:00 PM CST.");
  });

  it("asks for the full price inside the balance window", () => {
    const status = guestStatus(
      trip({ money: money({ options: [{ option: "FULL", amountCents: 200_000 }] }) }),
      NOW
    );
    expect(status.body).toBe("Pay $2,000.00 to reserve your date.");
  });

  it("says a bank payment is clearing instead of asking again", () => {
    expect(guestStatus(trip({ money: money({ clearingCents: 100_000 }) }), NOW).headline).toBe(
      "Your bank payment is clearing"
    );
  });

  it("doesn't ask for a balance a bank payment is about to cover", () => {
    const clearing = booked({
      stage: "CONFIRMED",
      money: money({ balanceCents: 100_000, clearingCents: 100_000 }),
    });
    expect(guestStatus(clearing, NOW)).toEqual({
      headline: "Your bank payment is clearing",
      body: "Your date is reserved. The balance of $1,000.00 is on its way, which can take a few days.",
    });
    const part = booked({
      stage: "CONFIRMED",
      money: money({ balanceCents: 100_000, clearingCents: 40_000 }),
    });
    expect(guestStatus(part, NOW).headline).toBe("You're booked");
  });

  it("doesn't call a finished trip's balance open while a bank payment covers it", () => {
    const done = (clearingCents: number) =>
      guestStatus(
        booked({ stage: "COMPLETED", money: money({ balanceCents: 9_975, clearingCents }) }),
        NOW
      );
    expect(done(259_975)).toEqual({
      headline: "Thanks for sailing with KOS Yachts",
      body: "Your bank payment is clearing, which can take a few days.",
    });
    expect(done(0).body).toBe("A balance of $99.75 is still open.");
  });

  it("holds Pay when a boat's owner said no", () => {
    const lock = "The boat can't make this date. We're finding you options.";
    expect(guestStatus(trip({ payLock: lock, canPay: false }), NOW)).toEqual({
      headline: "The boat can't make this date",
      body: "We're finding you options and will be in touch.",
    });
  });

  it("gives the balance once booked, and says when it's overdue", () => {
    expect(guestStatus(booked(), NOW)).toEqual({
      headline: "Your date is reserved",
      body: "We're confirming it with the boat. The balance of $1,000.00 is due Nov 20.",
    });
    expect(guestStatus(booked({ stage: "CONFIRMED" }), NOW)).toEqual({
      headline: "You're booked",
      body: "The balance of $1,000.00 is due Nov 20.",
    });
    expect(guestStatus(booked({ overdue: true }), NOW)).toEqual({
      headline: "Your balance is overdue",
      body: "The balance of $1,000.00 was due Nov 20. Pay it now to keep your trip.",
    });
  });

  it("tells a paid trip what comes next", () => {
    expect(guestStatus(paidInFull(), NOW).headline).toBe("Your date is reserved");
    expect(guestStatus(paidInFull({ stage: "CONFIRMED" }), NOW)).toEqual({
      headline: "You're all set",
      body: "We'll send your dock and captain details by Wed, Nov 25.",
    });
  });

  it("leads with the start and the place on the trip day", () => {
    const status = guestStatus(
      paidInFull({ stage: "CONFIRMED", boats: [boat({ pickupLocation: "Pier 5" })] }),
      new Date("2026-11-27T12:00:00Z")
    );
    expect(status).toEqual({
      headline: "Today's the day",
      body: "Your trip starts at 10:00 AM EST at Pier 5.",
    });
  });

  it("covers the other stages", () => {
    expect(guestStatus(trip({ stage: "REQUESTED" }), NOW).body).toContain(
      "checking the date with the boat"
    );
    expect(guestStatus(paidInFull({ stage: "COMPLETED" }), NOW)).toEqual({
      headline: "Thanks for sailing with KOS Yachts",
      body: "We hope you had a great day on the water.",
    });
    expect(guestStatus(trip({ stage: "LOST" }), NOW).headline).toBe("Request closed");
    expect(
      guestStatus(
        trip({
          stage: "CANCELLED",
          closed: { at: new Date("2026-11-02T15:00:00Z"), reason: "WEATHER", stage: "CANCELLED" },
        }),
        NOW
      ).body
    ).toBe("This trip was cancelled on Nov 2, 2026. Any refund shows under Payments.");
  });

  it("lets a guest back from Stripe finish paying while the time is held", () => {
    const back = guestStatus(
      trip({ inCheckout: true, holdExpiresAt: new Date("2026-11-03T22:00:00Z") }),
      NOW
    );
    expect(back).toEqual({
      headline: "Finish paying",
      body: "This booking isn't paid yet. Your time is held until 5:00 PM EST while you finish paying.",
    });
    expect(guestStatus(trip({ inCheckout: true, canPay: false }), NOW).body).toContain(
      "nothing was charged"
    );
  });
});

describe("primaryAction", () => {
  it("pays first, then directions on the day, then book again", () => {
    expect(primaryAction(booked(), NOW)).toEqual({ label: "Pay $1,000.00", href: "#pay" });
    expect(
      primaryAction(
        paidInFull({ stage: "CONFIRMED", boats: [boat({ pickupLocation: "Pier 5" })] }),
        new Date("2026-11-27T12:00:00Z")
      )
    ).toEqual({
      label: "Get directions",
      href: "https://www.google.com/maps/search/?api=1&query=Pier%205",
      external: true,
    });
    expect(primaryAction(paidInFull({ stage: "COMPLETED" }), NOW)).toEqual({
      label: "Book again",
      href: "/boats/b1",
    });
    expect(primaryAction(paidInFull(), NOW)).toBeNull();
  });
});

describe("guestTimeline", () => {
  const states = (t: MyTripVM, now = NOW) =>
    guestTimeline(t, now).map((s) => [s.label, s.state, s.detail]);

  it("walks a quote to the trip day", () => {
    expect(states(trip())).toEqual([
      ["Request sent", "done", null],
      ["Price and date confirmed", "done", null],
      ["Reserve your date", "current", "Pay the deposit of $1,000.00"],
      ["Boat and captain confirmed", "next", null],
      ["Trip day", "next", "Fri, Nov 27 · 10:00 AM EST"],
    ]);
    expect(states(trip({ stage: "REQUESTED", money: money({ options: [] }) }))[1]).toEqual([
      "Price and date confirmed",
      "current",
      "Usually within 24 hours",
    ]);
  });

  it("walks a booked trip, the balance late once overdue", () => {
    expect(states(booked())).toEqual([
      ["Date reserved", "done", "Deposit paid Nov 2"],
      ["Balance paid", "current", "$1,000.00 due Nov 20"],
      ["Boat and captain confirmed", "next", "Before your trip"],
      ["Dock details", "next", "By Wed, Nov 25"],
      ["Trip day", "next", "Fri, Nov 27 · 10:00 AM EST"],
    ]);
    expect(states(booked({ overdue: true }))[1]).toEqual([
      "Balance paid",
      "late",
      "$1,000.00 was due Nov 20",
    ]);
  });

  it("leaves out the balance when it was paid at once, and names the captain once confirmed", () => {
    const once = paidInFull({
      stage: "CONFIRMED",
      payments: [
        {
          amountCents: 200_000,
          method: "CARD",
          state: "SUCCEEDED",
          receivedAt: new Date("2026-11-02T15:00:00Z"),
        },
      ],
      boats: [
        boat({
          pickupLocation: "Pier 5",
          captain: { firstName: "Aaron", photo: null, yearsExperience: 12 },
        }),
      ],
    });
    expect(states(once)).toEqual([
      ["Date reserved", "done", "Paid Nov 2"],
      ["Boat and captain confirmed", "done", "Captain Aaron"],
      ["Dock details", "done", null],
      ["Trip day", "current", "Fri, Nov 27 · 10:00 AM EST"],
    ]);
  });

  it("is empty on closed, completed and checkout trips", () => {
    expect(guestTimeline(trip({ stage: "CANCELLED" }), NOW)).toEqual([]);
    expect(guestTimeline(paidInFull({ stage: "COMPLETED" }), NOW)).toEqual([]);
    expect(guestTimeline(trip({ inCheckout: true }), NOW)).toEqual([]);
  });
});

describe("tripBar", () => {
  const seen = { emailVerified: true, countdown: "In 2 weeks" };

  it("asks to pay, opening checkout itself only with one option and a verified email", () => {
    expect(tripBar(booked({ overdue: true }), seen)).toEqual({
      kind: "pay",
      amountCents: 100_000,
      note: "Was due Nov 20",
      option: "BALANCE",
    });
    expect(tripBar(booked(), { ...seen, emailVerified: false })).toMatchObject({
      note: "Due Nov 20",
      option: null,
    });
    // Not agreed to the terms yet: Pay now goes to the price card's tick.
    expect(tripBar(booked({ termsNeeded: true }), seen)).toMatchObject({ option: null });
    // A quote offers the deposit and the full price: Pay now goes to the price card.
    expect(tripBar(trip(), seen)).toMatchObject({
      amountCents: 100_000,
      note: "To reserve your date",
      option: null,
    });
  });

  it("gives the start and Messages once paid, Directions when the place is known", () => {
    expect(tripBar(paidInFull(), seen)).toEqual({
      kind: "upcoming",
      when: "Fri, Nov 27 · 10:00 AM EST",
      countdown: "In 2 weeks",
      messagesHref: "/profile/messages/t1",
      directionsHref: null,
    });
    expect(
      tripBar(paidInFull({ boats: [boat({ pickupLocation: "Pier 5" })] }), seen)
    ).toMatchObject({ directionsHref: "https://www.google.com/maps/search/?api=1&query=Pier%205" });
  });

  it("offers Book again after the trip, and nothing when closed or in checkout", () => {
    expect(tripBar(paidInFull({ stage: "COMPLETED" }), seen)).toEqual({
      kind: "completed",
      bookHref: "/boats/b1",
    });
    expect(tripBar(trip({ stage: "LOST", canPay: false }), seen)).toBeNull();
    expect(tripBar(trip({ inCheckout: true }), seen)).toBeNull();
  });
});
