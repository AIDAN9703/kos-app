import { describe, expect, it } from "vitest";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { TRIP_UPDATE_TYPES, tripUpdateLine, type TripUpdateFacts } from "./trip-updates";

const facts: TripUpdateFacts = {
  stage: "QUOTED",
  hidden: false,
  draft: false,
  timezone: "America/New_York",
  boatCount: 1,
  boatName: "Azimut 60",
  captainFirstName: "Mike",
};

const line = (event: Parameters<typeof tripUpdateLine>[0], over: Partial<TripUpdateFacts> = {}) =>
  tripUpdateLine(event, { ...facts, ...over });

describe("tripUpdateLine", () => {
  it("posts a quote sent, with its price", () => {
    expect(line({ type: EVENT_TYPES.QUOTE_SENT, data: { totalCents: 103_990 } })).toBe(
      "Quote sent: $1,039.90"
    );
  });

  it("posts a new price once the guest has a quote, and only when the total moved", () => {
    const priced = {
      type: EVENT_TYPES.PRICED,
      before: { totalCents: 103_990 },
      after: { totalCents: 120_000 },
    };
    expect(line(priced)).toBe("New price: $1,200.00");
    expect(line(priced, { stage: "CONFIRMED" })).toBe("New price: $1,200.00");
    // Still being priced, or closed: nothing.
    expect(line(priced, { stage: "REQUESTED" })).toBeNull();
    expect(line(priced, { stage: "CANCELLED" })).toBeNull();
    expect(line({ ...priced, after: { totalCents: 103_990 } })).toBeNull();
  });

  it("posts a payment received, from Stripe or recorded by the team", () => {
    for (const type of [EVENT_TYPES.PAYMENT_RECEIVED, EVENT_TYPES.PAYMENT_RECORDED]) {
      expect(line({ type, after: { amountCents: 51_995, method: "ZELLE" } })).toBe(
        "Payment received: $519.95"
      );
    }
  });

  it("posts a payment recorded by mistake as removed, with its amount", () => {
    expect(
      line({
        type: EVENT_TYPES.PAYMENT_CORRECTED,
        before: { paidCents: 151_995 },
        after: { paidCents: 100_000 },
      })
    ).toBe("Payment removed: $519.95 (recorded by mistake)");
    expect(
      line({ type: EVENT_TYPES.PAYMENT_CORRECTED, before: { paidCents: 0 }, after: {} })
    ).toBeNull();
  });

  it("posts nothing where the team unticked Tell the guest", () => {
    const quiet = { notifyGuest: false };
    expect(
      line({ type: EVENT_TYPES.STAGE_CHANGED, after: { stage: "CANCELLED" }, data: quiet })
    ).toBeNull();
    expect(
      line({
        type: EVENT_TYPES.PRICED,
        before: { totalCents: 103_990 },
        after: { totalCents: 120_000 },
        data: quiet,
      })
    ).toBeNull();
    expect(
      line({
        type: EVENT_TYPES.STAGE_CHANGED,
        after: { stage: "CANCELLED" },
        data: { notifyGuest: true },
      })
    ).toBe("Trip cancelled");
  });

  it("posts a booking confirmed and a trip cancelled, and no other stage", () => {
    const moved = (stage: string) => line({ type: EVENT_TYPES.STAGE_CHANGED, after: { stage } });
    expect(moved("CONFIRMED")).toBe("Booking confirmed");
    expect(moved("CANCELLED")).toBe("Trip cancelled");
    for (const stage of ["QUOTED", "RESERVED", "COMPLETED", "LOST", "REQUESTED"]) {
      expect(moved(stage)).toBeNull();
    }
  });

  it("posts a new time on the trip's clock, naming the boat when there are several", () => {
    const moved = {
      type: EVENT_TYPES.RESCHEDULED,
      after: {
        startsAt: new Date("2026-11-14T15:00:00Z"),
        endsAt: new Date("2026-11-14T19:00:00Z"),
      },
    };
    expect(line(moved)).toBe("New time: Sat, Nov 14 · 10:00 AM–2:00 PM EST");
    expect(line(moved, { boatCount: 2 })).toBe(
      "New time for Azimut 60: Sat, Nov 14 · 10:00 AM–2:00 PM EST"
    );
    // As stored (ISO strings), the same.
    expect(
      line({
        ...moved,
        after: { startsAt: "2026-11-14T15:00:00.000Z", endsAt: "2026-11-14T19:00:00.000Z" },
      })
    ).toBe("New time: Sat, Nov 14 · 10:00 AM–2:00 PM EST");
  });

  it("posts the new boat after a swap", () => {
    expect(line({ type: EVENT_TYPES.BOAT_SWAPPED }, { boatName: "Sunseeker 75" })).toBe(
      "New boat: Sunseeker 75"
    );
  });

  it("posts a captain put on the boat by first name; not one taken off, nor a cost change", () => {
    const assigned = (before: string | null, after: string | null) =>
      line({
        type: EVENT_TYPES.CAPTAIN_ASSIGNED,
        before: { captainUserId: before, captainCostCents: 20_000 },
        after: { captainUserId: after, captainCostCents: 25_000 },
      });
    expect(assigned(null, "captain-1")).toBe("Your captain: Mike");
    expect(assigned("captain-1", "captain-2")).toBe("Your captain: Mike");
    expect(assigned("captain-1", "captain-1")).toBeNull();
    expect(assigned("captain-1", null)).toBeNull();
  });

  it("posts nothing internal: notes, owner pay, costs, commission, owners' answers, holds", () => {
    for (const type of [
      EVENT_TYPES.NOTE_ADDED,
      EVENT_TYPES.OWNER_PAY_SET,
      EVENT_TYPES.COSTS_CHANGED,
      EVENT_TYPES.COMMISSION_COMPUTED,
      EVENT_TYPES.OWNER_CONFIRMED,
      EVENT_TYPES.OWNER_DECLINED,
      EVENT_TYPES.HOLD_EXTENDED,
      EVENT_TYPES.ASSIGNED,
      EVENT_TYPES.CONTACT_LOGGED,
      EVENT_TYPES.DETAILS_CHANGED,
    ]) {
      expect(TRIP_UPDATE_TYPES.has(type), type).toBe(false);
      expect(line({ type, after: { stage: "CONFIRMED", amountCents: 100 } }), type).toBeNull();
    }
  });

  it("keeps a draft's boat and captain to the team, but not a payment on it", () => {
    const draft = { stage: "REQUESTED", draft: true } as const;
    expect(line({ type: EVENT_TYPES.BOAT_SWAPPED }, draft)).toBeNull();
    expect(
      line(
        { type: EVENT_TYPES.CAPTAIN_ASSIGNED, before: {}, after: { captainUserId: "c1" } },
        draft
      )
    ).toBeNull();
    expect(
      line({ type: EVENT_TYPES.PAYMENT_RECORDED, after: { amountCents: 50_000 } }, draft)
    ).toBe("Payment received: $500.00");
  });

  it("posts nothing while the trip is still in checkout", () => {
    expect(
      line({ type: EVENT_TYPES.PAYMENT_RECEIVED, after: { amountCents: 100 } }, { hidden: true })
    ).toBeNull();
  });
});
