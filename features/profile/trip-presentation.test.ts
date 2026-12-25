import { describe, expect, it } from "vitest";
import type { MyTripCard } from "@/features/trips/my-trips.types";
import {
  buildOverview,
  relativeDeparture,
  tripDay,
  tripStatus,
  tripTimeRange,
  tripWhen,
} from "./trip-presentation";

/** The guest's words for a trip on the overview and My trips: status, when. */

const NOW = new Date("2026-11-07T16:00:00Z");

function trip(patch: Partial<MyTripCard> = {}): MyTripCard {
  return {
    tripId: "t1",
    tripRef: "KOS-1007",
    stage: "RESERVED",
    boatName: "30ft 2022 Pontoon with Slide",
    image: null,
    startsAt: new Date("2026-11-12T11:00:00Z"),
    endsAt: new Date("2026-11-12T15:00:00Z"),
    timezone: "America/New_York",
    totalCents: 103_990,
    balanceCents: 51_995,
    paymentStatus: "PARTIALLY_PAID",
    dueDate: "2026-11-05",
    boatId: "b1",
    guestCount: 1,
    pickupLocation: null,
    boatCount: 1,
    paidCents: 51_995,
    canPay: true,
    payNow: { option: "BALANCE", amountCents: 51_995 },
    overdue: false,
    ...patch,
  } as MyTripCard;
}

describe("tripStatus", () => {
  it("says each stage in the guest's words, with one tone per meaning", () => {
    const at = (patch: Partial<MyTripCard>) => tripStatus(trip(patch));
    expect(at({ stage: "REQUESTED" })).toEqual({ label: "Request sent", tone: "neutral" });
    expect(at({ stage: "QUOTED" })).toEqual({ label: "Ready to book", tone: "accent" });
    expect(at({ stage: "RESERVED" })).toEqual({ label: "Reserved", tone: "info" });
    expect(at({ stage: "RESERVED", balanceCents: 0 })).toEqual({
      label: "Paid in full",
      tone: "success",
    });
    expect(at({ stage: "CONFIRMED", balanceCents: 0 })).toEqual({
      label: "Confirmed",
      tone: "success",
    });
    expect(at({ stage: "COMPLETED", balanceCents: 0 })).toEqual({
      label: "Completed",
      tone: "info",
    });
    expect(at({ stage: "LOST" })).toEqual({ label: "Closed", tone: "muted" });
    expect(at({ stage: "CANCELLED" })).toEqual({ label: "Cancelled", tone: "muted" });
  });

  it("says an overdue balance before anything else", () => {
    expect(tripStatus(trip({ stage: "CONFIRMED", overdue: true }))).toEqual({
      label: "Balance overdue",
      tone: "destructive",
    });
    expect(tripStatus({ stage: "RESERVED", balanceCents: 100 })).toEqual({
      label: "Reserved",
      tone: "info",
    });
  });
});

describe("tripDay and tripWhen", () => {
  it("writes the day on the boat's clock, with the year only when it isn't this one", () => {
    expect(tripDay(trip(), NOW)).toBe("Thu, Nov 12");
    expect(tripDay(trip({ startsAt: new Date("2025-10-03T15:00:00Z") }), NOW)).toBe(
      "Fri, Oct 3, 2025"
    );
    expect(tripDay(trip({ startsAt: null }), NOW)).toBe("Date to be confirmed");
  });

  it("writes the day and the times as the portals do", () => {
    expect(tripWhen(trip())).toBe("Thu, Nov 12 · 6:00 AM–10:00 AM EST");
    expect(tripWhen(trip({ endsAt: null }))).toBe("Thu, Nov 12 · 6:00 AM EST");
    expect(tripWhen(trip({ startsAt: null, endsAt: null }))).toBe("Date to be confirmed");
  });

  it("names the boat's own zone, by its city where there's no short name", () => {
    const athens = trip({
      startsAt: new Date("2027-06-12T07:00:00Z"),
      endsAt: new Date("2027-06-12T11:00:00Z"),
      timezone: "Europe/Athens",
    });
    expect(tripWhen(athens)).toBe("Sat, Jun 12 · 10:00 AM–2:00 PM Athens time");
    expect(tripTimeRange(athens)).toBe("10:00 AM – 2:00 PM Athens time");
    expect(tripTimeRange({ ...athens, endsAt: null })).toBe("10:00 AM Athens time");
    expect(tripTimeRange(trip())).toBe("6:00 AM – 10:00 AM EST");
  });
});

describe("relativeDeparture", () => {
  // Sat, Jan 16 2027, 8:00 PM in Miami: already Sunday in UTC.
  const evening = trip({ startsAt: new Date("2027-01-17T01:00:00Z") });

  it("says Today for an evening trip, though it's tomorrow in UTC", () => {
    expect(relativeDeparture(evening, new Date("2027-01-16T15:00:00Z"))).toBe("Today");
    expect(relativeDeparture(evening, new Date("2027-01-15T15:00:00Z"))).toBe("Tomorrow");
  });

  it("says Tomorrow the evening before, though it's already the trip's day in UTC", () => {
    const morning = trip({ startsAt: new Date("2026-12-26T15:00:00Z") });
    expect(relativeDeparture(morning, new Date("2026-12-26T01:00:00Z"))).toBe("Tomorrow");
  });

  it("counts on the boat's clock, not the team's", () => {
    // Sat, Jun 12, 1:00 AM in Athens: still Friday in Miami.
    const athens = trip({ startsAt: new Date("2027-06-11T22:00:00Z"), timezone: "Europe/Athens" });
    expect(relativeDeparture(athens, new Date("2027-06-11T09:00:00Z"))).toBe("Tomorrow");
  });

  it("counts in days, weeks, then months, and stops once the day is over", () => {
    expect(relativeDeparture(evening, new Date("2027-01-07T15:00:00Z"))).toBe("In 9 days");
    expect(relativeDeparture(evening, new Date("2026-12-26T15:00:00Z"))).toBe("In 3 weeks");
    expect(relativeDeparture(evening, new Date("2026-10-16T15:00:00Z"))).toBe("In 3 months");
    expect(relativeDeparture(evening, new Date("2027-01-17T15:00:00Z"))).toBeNull();
    expect(relativeDeparture(trip({ startsAt: null }), NOW)).toBeNull();
  });
});

describe("buildOverview", () => {
  const requested = trip({
    tripId: "req",
    stage: "REQUESTED",
    startsAt: new Date("2026-11-09T15:00:00Z"),
    endsAt: new Date("2026-11-09T19:00:00Z"),
    totalCents: 0,
    balanceCents: 0,
    paidCents: 0,
    canPay: false,
    payNow: null,
  });
  const quoted = trip({
    tripId: "quote",
    stage: "QUOTED",
    startsAt: new Date("2026-12-01T15:00:00Z"),
    endsAt: new Date("2026-12-01T19:00:00Z"),
    paidCents: 0,
    payNow: { option: "DEPOSIT", amountCents: 20_000 },
  });
  const booked = trip({ tripId: "booked" });

  it("leads with the next booked trip, even when a request comes sooner", () => {
    const overview = buildOverview([quoted, booked, requested], NOW);
    expect(overview.nextTrip?.tripId).toBe("booked");
    expect(overview.moreUpcoming.map((t) => t.tripId)).toEqual(["req", "quote"]);
  });

  it("leads with the soonest upcoming trip when none is booked", () => {
    const overview = buildOverview([quoted, requested], NOW);
    expect(overview.nextTrip?.tripId).toBe("req");
    expect(buildOverview([], NOW).nextTrip).toBeNull();
  });

  it("lists what the guest can pay, leaving out the next trip's own payment", () => {
    expect(buildOverview([quoted, booked, requested], NOW).attention.map((t) => t.tripId)).toEqual([
      "quote",
    ]);
    expect(buildOverview([quoted, booked, requested], NOW).attention.every((t) => t.canPay)).toBe(
      true
    );
  });
});
