import { describe, expect, it } from "vitest";
import { compactWhen, leadWants, paidState } from "./row-words";

const TZ = "America/New_York";
const at = (iso: string) => new Date(iso);

describe("compactWhen (Boat and when)", () => {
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

describe("leadWants (what a lead asked)", () => {
  const none = {
    preferredDate: null,
    guestCount: null,
    boatName: null,
    destination: null,
    occasion: null,
  };

  it("leads with the date, then the group, the boat and the place", () => {
    expect(
      leadWants({ ...none, preferredDate: "2026-11-21", guestCount: 12, destination: "sandbar" })
    ).toEqual({
      title: "Wants Sat, Nov 21",
      detail: "12 guests · sandbar",
    });
    expect(
      leadWants({
        ...none,
        preferredDate: "2026-11-21",
        guestCount: 1,
        boatName: "Kismet",
        occasion: "Birthday",
      })
    ).toEqual({
      title: "Wants Sat, Nov 21",
      detail: "1 guest · Kismet · Birthday",
    });
    expect(leadWants({ ...none, preferredDate: "2026-11-21" })).toEqual({
      title: "Wants Sat, Nov 21",
      detail: null,
    });
  });

  it("with no date: the boat, or says so", () => {
    expect(leadWants({ ...none, boatName: "Kismet", guestCount: 8 })).toEqual({
      title: "Wants Kismet",
      detail: "8 guests",
    });
    expect(leadWants({ ...none, boatName: "Kismet" })).toEqual({
      title: "Wants Kismet",
      detail: "No date yet",
    });
    expect(leadWants({ ...none, destination: "  ", occasion: "Bachelorette" })).toEqual({
      title: "No date yet",
      detail: "Bachelorette",
    });
    expect(leadWants(none)).toEqual({ title: "No date yet", detail: null });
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
