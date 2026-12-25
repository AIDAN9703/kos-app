import { describe, expect, it } from "vitest";
import { compactWhen, leadAsk, paidState, receivedWords, tripPaidState } from "./row-words";

const TZ = "America/New_York";
const at = (iso: string) => new Date(iso);

describe("compactWhen (Boat and when)", () => {
  it("names the zone only where the clock isn't the team's", () => {
    // 10 AM in Chicago leaves after 10:30 AM in Miami, and sorts after it.
    expect(
      compactWhen(at("2026-11-07T16:00:00Z"), at("2026-11-07T20:00:00Z"), "America/Chicago")
    ).toBe("Sat, Nov 7 · 10 AM–2 PM CST");
    expect(
      compactWhen(at("2026-11-07T07:00:00Z"), at("2026-11-07T11:00:00Z"), "Europe/Athens")
    ).toBe("Sat, Nov 7 · 9 AM–1 PM Athens time");
    expect(
      compactWhen(at("2026-11-07T15:00:00Z"), at("2026-11-07T19:00:00Z"), "America/Nassau")
    ).toBe("Sat, Nov 7 · 10 AM–2 PM");
  });

  it("names it when only the end is on another clock (Santo Domingo as Miami falls back)", () => {
    const ends = at("2026-11-02T22:00:00Z");
    expect(compactWhen(at("2026-10-31T14:00:00Z"), ends, "America/Santo_Domingo")).toBe(
      "Sat, Oct 31 · 10 AM–Mon, Nov 2 · 6 PM AST"
    );
  });

  it("drops the first AM or PM when both share it", () => {
    expect(compactWhen(at("2026-11-07T15:00:00Z"), at("2026-11-07T19:00:00Z"), TZ)).toBe(
      "Sat, Nov 7 · 10 AM–2 PM"
    );
    expect(compactWhen(at("2026-11-15T17:00:00Z"), at("2026-11-15T21:00:00Z"), TZ)).toBe(
      "Sun, Nov 15 · 12–4 PM"
    );
    expect(compactWhen(at("2026-11-08T18:00:00Z"), at("2026-11-09T00:00:00Z"), TZ)).toBe(
      "Sun, Nov 8 · 1–7 PM"
    );
    expect(compactWhen(at("2026-11-07T15:30:00Z"), at("2026-11-07T19:45:00Z"), TZ)).toBe(
      "Sat, Nov 7 · 10:30 AM–2:45 PM"
    );
  });

  it("ends at midnight, or across days", () => {
    expect(compactWhen(at("2026-11-08T01:00:00Z"), at("2026-11-08T05:00:00Z"), TZ)).toBe(
      "Sat, Nov 7 · 8 PM–midnight"
    );
    expect(compactWhen(at("2026-11-07T15:00:00Z"), at("2026-11-09T23:00:00Z"), TZ)).toBe(
      "Sat, Nov 7 · 10 AM–Mon, Nov 9 · 6 PM"
    );
  });
});

describe("leadAsk (the Leads table's What they want)", () => {
  /** Mon, Nov 2, 2026. */
  const now = at("2026-11-02T15:00:00Z");
  const none = {
    preferredDate: null,
    guestCount: null,
    boatName: null,
    destination: null,
    occasion: null,
    budgetCents: null,
  };

  it("the day over the group, the boat, the place and the budget", () => {
    expect(
      leadAsk({ ...none, preferredDate: "2026-11-21", guestCount: 12, destination: "sandbar" }, now)
    ).toEqual({ when: "Sat, Nov 21", detail: "12 guests · sandbar" });
    expect(
      leadAsk(
        {
          ...none,
          preferredDate: "2026-11-21",
          guestCount: 1,
          boatName: "Kismet",
          occasion: "Birthday",
          budgetCents: 300_000,
        },
        now
      )
    ).toEqual({ when: "Sat, Nov 21", detail: "1 guest · Kismet · Birthday · Budget $3,000" });
    expect(leadAsk({ ...none, preferredDate: "2026-11-21" }, now)).toEqual({
      when: "Sat, Nov 21",
      detail: null,
    });
    // Another year says so.
    expect(leadAsk({ ...none, preferredDate: "2027-01-01" }, now).when).toBe("Fri, Jan 1, 2027");
  });

  it("with no date, says so", () => {
    expect(leadAsk({ ...none, boatName: "Kismet", guestCount: 8 }, now)).toEqual({
      when: "No date yet",
      detail: "8 guests · Kismet",
    });
    expect(leadAsk({ ...none, destination: "  ", occasion: "Bachelorette" }, now)).toEqual({
      when: "No date yet",
      detail: "Bachelorette",
    });
    expect(leadAsk(none, now)).toEqual({ when: "No date yet", detail: null });
  });
});

describe("receivedWords (when a lead came in)", () => {
  it("the day over the time, on the clock given; the year only when it isn't this year", () => {
    const now = at("2026-11-02T15:00:00Z");
    expect(receivedWords(at("2026-11-02T14:40:00Z"), now, TZ)).toEqual({
      day: "Mon, Nov 2",
      time: "9:40 AM",
    });
    expect(receivedWords(at("2025-12-31T23:00:00Z"), now, TZ)).toEqual({
      day: "Wed, Dec 31, 2025",
      time: "6:00 PM",
    });
  });
});

describe("paidState (the Paid column)", () => {
  it("reads Unpaid, Deposit, Paid, Overdue and Refunded", () => {
    expect(paidState("UNPAID", false)).toBe("UNPAID");
    expect(paidState("PARTLY_PAID", false)).toBe("DEPOSIT");
    expect(paidState("DEPOSIT_PAID", false)).toBe("DEPOSIT");
    expect(paidState("PAID", false)).toBe("PAID");
    expect(paidState("OVERPAID", false)).toBe("PAID");
    expect(paidState("PARTLY_REFUNDED", false)).toBe("REFUNDED");
    expect(paidState("REFUNDED", false)).toBe("REFUNDED");
    expect(paidState("DEPOSIT_PAID", true)).toBe("OVERDUE");
  });
});

describe("tripPaidState (a trip's Paid cell)", () => {
  const money = (o: Partial<Parameters<typeof tripPaidState>[1]> = {}) => ({
    totalCents: 100_000,
    paidCents: 0,
    status: "UNPAID" as const,
    overdue: false,
    ...o,
  });

  it("says nothing until the trip is priced", () => {
    expect(tripPaidState("REQUESTED", money({ totalCents: 0 }))).toBeNull();
    expect(tripPaidState("QUOTED", money())).toBe("UNPAID");
  });

  it("says nothing on a Lost or Cancelled trip that took no money", () => {
    expect(tripPaidState("LOST", money())).toBeNull();
    expect(tripPaidState("CANCELLED", money())).toBeNull();
    expect(
      tripPaidState("CANCELLED", money({ paidCents: 50_000, status: "PARTLY_REFUNDED" }))
    ).toBe("REFUNDED");
  });

  it("reads the money otherwise", () => {
    expect(tripPaidState("RESERVED", money({ paidCents: 50_000, status: "DEPOSIT_PAID" }))).toBe(
      "DEPOSIT"
    );
    expect(tripPaidState("CONFIRMED", money({ status: "DEPOSIT_PAID", overdue: true }))).toBe(
      "OVERDUE"
    );
  });
});
