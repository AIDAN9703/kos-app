import { describe, expect, it } from "vitest";
import {
  captainAssignedKey,
  captainSheet,
  captainTextTo,
  noticeStillDue,
  startsTomorrow,
  type CaptainContact,
  type CaptainSheetFacts,
} from "./captain-sheet";

const MIAMI = "America/New_York";

const dan: CaptainContact = {
  userId: "dan",
  name: "Dan Ortiz",
  email: "dan@kos.test",
  phone: "+13055550111",
  smsNotifications: "IMPORTANT_ONLY",
};

function facts(over: Partial<CaptainSheetFacts> = {}): CaptainSheetFacts {
  return {
    tripId: "trip-1",
    tripNumber: 1047,
    stage: "CONFIRMED",
    timezone: MIAMI,
    occasion: "Birthday",
    guestNotes: "  Kids' life jackets, please.  ",
    guestName: "Maria Alvarez",
    tripBoatId: "tb-1",
    boatName: "Wavelength",
    dockInfo: "Miami Beach Marina, slip 12",
    pickupLocation: "  ",
    startsAt: new Date("2026-11-08T18:00:00Z"),
    endsAt: new Date("2026-11-09T00:00:00Z"),
    guestCount: 14,
    removedAt: null,
    captain: dan,
    ...over,
  };
}

describe("captainSheet", () => {
  it("words the boat's time in the trip's zone and keeps staff notes and money off", () => {
    expect(captainSheet({ ...facts(), captain: dan })).toEqual({
      tripRef: "KOS-1047",
      tripBoatId: "tb-1",
      captainName: "Dan Ortiz",
      boatName: "Wavelength",
      startsAt: "2026-11-08T18:00:00.000Z",
      endsAt: "2026-11-09T00:00:00.000Z",
      localWhen: "Sun, Nov 8 · 1:00 PM – 7:00 PM EST",
      dock: "Miami Beach Marina, slip 12",
      pickup: null,
      guestCount: 14,
      guestName: "Maria Alvarez",
      occasion: "Birthday",
      guestNotes: "Kids' life jackets, please.",
      booked: true,
    });
  });

  it("is booked only when Reserved or Confirmed", () => {
    const booked = (stage: CaptainSheetFacts["stage"]) =>
      captainSheet({ ...facts({ stage }), captain: dan }).booked;
    expect(booked("RESERVED")).toBe(true);
    expect(booked("CONFIRMED")).toBe(true);
    expect(booked("QUOTED")).toBe(false);
    expect(booked("REQUESTED")).toBe(false);
  });
});

describe("noticeStillDue", () => {
  it("holds while the trip is open, the boat on it and the captain the same", () => {
    expect(noticeStillDue(facts(), "dan")).toBe(true);
    expect(noticeStillDue(facts({ stage: "QUOTED" }), "dan")).toBe(true);
  });

  it("lapses when the captain changed, the boat was dropped or the trip closed", () => {
    expect(noticeStillDue(facts(), "someone-else")).toBe(false);
    expect(noticeStillDue(facts({ captain: null }), "dan")).toBe(false);
    expect(noticeStillDue(facts({ removedAt: new Date() }), "dan")).toBe(false);
    for (const stage of ["CANCELLED", "LOST", "COMPLETED"] as const) {
      expect(noticeStillDue(facts({ stage }), "dan")).toBe(false);
    }
  });
});

describe("startsTomorrow", () => {
  const starts = new Date("2026-11-08T18:00:00Z"); // Sun Nov 8, 1 PM in Miami

  it("is the local day after today", () => {
    expect(startsTomorrow(starts, new Date("2026-11-07T13:00:00Z"), MIAMI)).toBe(true);
    expect(startsTomorrow(starts, new Date("2026-11-08T13:00:00Z"), MIAMI)).toBe(false);
    expect(startsTomorrow(starts, new Date("2026-11-06T13:00:00Z"), MIAMI)).toBe(false);
  });

  it("goes by the trip's zone, not UTC's date", () => {
    // 03:00 UTC on Nov 8 is still the evening of Nov 7 in Miami.
    expect(startsTomorrow(starts, new Date("2026-11-08T03:00:00Z"), MIAMI)).toBe(true);
    // An early start: 00:30 local on Nov 8 is 05:30 UTC.
    expect(
      startsTomorrow(new Date("2026-11-08T05:30:00Z"), new Date("2026-11-07T13:00:00Z"), MIAMI)
    ).toBe(true);
  });
});

describe("captainTextTo and captainAssignedKey", () => {
  it("texts a captain with a number unless they turned texts off", () => {
    expect(captainTextTo(dan)).toBe("+13055550111");
    expect(captainTextTo({ ...dan, smsNotifications: "ALL" })).toBe("+13055550111");
    expect(captainTextTo({ ...dan, smsNotifications: null })).toBe("+13055550111");
    expect(captainTextTo({ ...dan, smsNotifications: "NONE" })).toBe(null);
    expect(captainTextTo({ ...dan, phone: null })).toBe(null);
    expect(captainTextTo({ ...dan, phone: "  " })).toBe(null);
  });

  it("keys each assignment by trip boat, captain and when", () => {
    expect(captainAssignedKey("tb-1", "dan", new Date("2026-10-22T15:04:00Z"))).toBe(
      "captain_assigned:tb-1:dan:2026-10-22T15:04:00.000Z"
    );
  });
});
