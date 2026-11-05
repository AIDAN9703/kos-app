import { describe, expect, it } from "vitest";
import type { RateFact } from "@/shared/money/types";
import {
  findFreeBoats,
  nextFreeStart,
  ownerApproval,
  slotQuote,
  unavailableReason,
  type BusyStretch,
  type FindInput,
  type FleetBoatFacts,
} from "./free-boats";
import { slotWindow } from "./slot";

const MIAMI = "America/New_York";
const CHICAGO = "America/Chicago";
// Thu Nov 5 2026, 9 AM in Miami: the mocks' "today".
const NOW = new Date("2026-11-05T14:00:00Z");
const DATE = "2026-11-21";

function rate(p: Partial<RateFact> & Pick<RateFact, "guestPriceCents">): RateFact {
  return { id: `r-${p.guestPriceCents}`, unit: "HOUR", quantity: 4, ownerNetCents: null, isActive: true, ...p };
}

function boat(p: Partial<FleetBoatFacts> & Pick<FleetBoatFacts, "boatId" | "name">): FleetBoatFacts {
  return {
    // As 0091 set them: an Instant Book boat is pre-approved, every other boat asks.
    ownerApproval: p.instantBook ? "PRE_APPROVED" : "ASK",
    active: true,
    regionId: "miami",
    timezone: MIAMI,
    capacity: 12,
    minRentalHours: null,
    advanceNoticeHours: null,
    operatingStartMinute: null,
    operatingEndMinute: null,
    insuranceExpiry: null,
    instantBook: false,
    turnaroundMinutes: 30,
    ownerAccountId: "owner-1",
    ownerIsHouse: false,
    markupPercent: 15,
    cleaningFeeCents: 15_000,
    rates: [],
    image: null,
    model: null,
    ownerName: "Bayview Marine LLC",
    ...p,
  };
}

// PORTALS 9.4's sample: 12 guests, Sat Nov 21, 10 AM, 4 hours.
const kismet = boat({
  boatId: "kismet",
  name: "Kismet",
  model: "Azimut 55",
  rates: [rate({ guestPriceCents: 276_000, ownerNetCents: 240_000 })],
});
const sundance = boat({
  boatId: "sundance",
  name: "Sundance",
  capacity: 13,
  instantBook: true,
  cleaningFeeCents: 20_000,
  rates: [rate({ guestPriceCents: 345_000, ownerNetCents: 300_000 })],
});
const seaMajor = boat({
  boatId: "sea-major",
  name: "Sea Major",
  ownerIsHouse: true,
  ownerName: "KOS fleet",
  rates: [rate({ guestPriceCents: 305_000 })],
});
const wavelength = boat({
  boatId: "wavelength",
  name: "Wavelength",
  capacity: 14,
  rates: [rate({ guestPriceCents: 400_000, ownerNetCents: 340_000 })],
});

// Wavelength is out 9 AM–3 PM that day.
const wavelengthTrip: BusyStretch = {
  boatId: "wavelength",
  kind: "TRIP",
  startsAt: new Date("2026-11-21T14:00:00Z"),
  endsAt: new Date("2026-11-21T20:00:00Z"),
  busyUntil: new Date("2026-11-21T20:30:00Z"),
  note: null,
};

function input(p: Partial<FindInput> = {}): FindInput {
  return {
    boats: [kismet, sundance, seaMajor, wavelength],
    busy: [wavelengthTrip],
    imports: [],
    date: DATE,
    startMinute: 600,
    length: 4,
    guests: 12,
    now: NOW,
    serviceFeeBps: 399,
    captainEstimateCents: 25_000,
    ...p,
  };
}

describe("findFreeBoats", () => {
  it("prices PORTALS 9.4's three free boats to the cent, with KOS keeps after the captain", () => {
    const { free, busy } = findFreeBoats(input());
    expect(free.map((f) => f.boat.name)).toEqual(["Kismet", "Sea Major", "Sundance"]);
    const byName = Object.fromEntries(free.map((f) => [f.boat.name, f]));
    expect(byName.Kismet.quote).toMatchObject({
      allInCents: 302_611,
      ownerPayCents: 240_000,
      kosKeepsCents: 37_611,
      keepsPercent: "12.4%",
      lowMargin: false,
    });
    expect(byName.Sundance.quote).toMatchObject({ allInCents: 379_564, kosKeepsCents: 54_564, keepsPercent: "14.4%" });
    expect(byName["Sea Major"].quote).toMatchObject({ allInCents: 332_768, ownerPayCents: 0, kosKeepsCents: 307_768 });
    expect(free.map((f) => f.approval)).toEqual(["asks", "fleet", "pre-approved"]);
    expect(busy).toEqual([expect.objectContaining({ reason: "Busy 9 AM–3 PM" })]);
    expect(busy[0].boat.name).toBe("Wavelength");
  });

  it("puts the slot on each boat's own clock", () => {
    const chicago = boat({ boatId: "chi", name: "Lakeshore", regionId: "chicago", timezone: CHICAGO });
    const { free } = findFreeBoats(input({ boats: [kismet, chicago], busy: [] }));
    const at = Object.fromEntries(free.map((f) => [f.boat.name, f.startsAt.toISOString()]));
    expect(at.Kismet).toBe("2026-11-21T15:00:00.000Z");
    expect(at.Lakeshore).toBe("2026-11-21T16:00:00.000Z");
  });

  it("leaves out boats that are off, have no region, or are too small", () => {
    const off = boat({ boatId: "off", name: "Off", active: false });
    const nowhere = boat({ boatId: "x", name: "Nowhere", regionId: null });
    const small = boat({ boatId: "s", name: "Small", capacity: 6 });
    const { free, busy } = findFreeBoats(input({ boats: [off, nowhere, small], busy: [] }));
    expect(free).toEqual([]);
    expect(busy).toEqual([]);
  });

  it("puts the turnaround after the trip, so a start at a trip's padded end is free", () => {
    const morning: BusyStretch = {
      boatId: "kismet",
      kind: "TRIP",
      startsAt: new Date("2026-11-21T13:00:00Z"),
      endsAt: new Date("2026-11-21T14:30:00Z"),
      busyUntil: new Date("2026-11-21T15:00:00Z"),
      note: null,
    };
    expect(findFreeBoats(input({ boats: [kismet], busy: [morning] })).free).toHaveLength(1);
    // The new trip's own turnaround runs into an evening block at 2:15 PM.
    const evening: BusyStretch = { ...morning, kind: "OWNER_USE", startsAt: new Date("2026-11-21T19:15:00Z"), endsAt: new Date("2026-11-21T23:00:00Z"), busyUntil: new Date("2026-11-21T23:30:00Z") };
    const { busy } = findFreeBoats(input({ boats: [kismet], busy: [evening], detailed: true }));
    expect(busy[0].reason).toBe("Owner using it 2:15 PM–6 PM");
  });

  it("names a block by its note, and an imported event by its summary, for admins (detailed)", () => {
    const block: BusyStretch = { ...wavelengthTrip, boatId: "kismet", kind: "MAINTENANCE", note: "Engine service" };
    expect(findFreeBoats(input({ boats: [kismet], busy: [block], detailed: true })).busy[0].reason).toBe(
      "Engine service 9 AM–3 PM"
    );
    const imported = { boatId: "kismet", startsAt: new Date("2026-11-21T19:00:00Z"), endsAt: new Date("2026-11-21T23:00:00Z"), summary: "Boatsetter" };
    expect(findFreeBoats(input({ boats: [kismet], busy: [], imports: [imported], detailed: true })).busy[0].reason).toBe(
      "Boatsetter 2 PM–6 PM"
    );
    // An import ending 9:45 AM holds the boat to 10:15 with the turnaround.
    const early = { ...imported, summary: null, startsAt: new Date("2026-11-21T12:00:00Z"), endsAt: new Date("2026-11-21T14:45:00Z") };
    expect(findFreeBoats(input({ boats: [kismet], busy: [], imports: [early], detailed: true })).busy[0].reason).toBe(
      "Imported calendar 7 AM–9:45 AM"
    );
  });

  it("tells a broker only Busy: never a block's note or kind, or an imported event's summary (it may name another platform's guest)", () => {
    const block: BusyStretch = { ...wavelengthTrip, boatId: "kismet", kind: "MAINTENANCE", note: "Engine service" };
    expect(findFreeBoats(input({ boats: [kismet], busy: [block] })).busy[0].reason).toBe("Busy 9 AM–3 PM");
    const imported = { boatId: "kismet", startsAt: new Date("2026-11-21T19:00:00Z"), endsAt: new Date("2026-11-21T23:00:00Z"), summary: "Boatsetter: Jane Doe x6" };
    expect(findFreeBoats(input({ boats: [kismet], busy: [], imports: [imported] })).busy[0].reason).toBe("Busy 2 PM–6 PM");
  });

  it("says when a busy stretch runs over other days", () => {
    const long: BusyStretch = {
      boatId: "kismet",
      kind: "OWNER_USE",
      startsAt: new Date("2026-11-20T05:00:00Z"),
      endsAt: new Date("2026-11-23T05:00:00Z"),
      busyUntil: new Date("2026-11-23T05:30:00Z"),
      note: null,
    };
    expect(findFreeBoats(input({ boats: [kismet], busy: [long], detailed: true })).busy[0].reason).toBe(
      "Owner using it Fri 12 AM–Mon 12 AM"
    );
    expect(findFreeBoats(input({ boats: [kismet], busy: [long] })).busy[0].reason).toBe("Busy Fri 12 AM–Mon 12 AM");
  });

  it("keeps boats outside their hours, notice or minimum off the free list, with why", () => {
    const hours = boat({ boatId: "h", name: "Hours", operatingStartMinute: 720, operatingEndMinute: 1080 });
    const notice = boat({ boatId: "n", name: "Notice", advanceNoticeHours: 24 });
    const minimum = boat({ boatId: "m", name: "Minimum", minRentalHours: 6 });
    const expired = boat({ boatId: "i", name: "Insured", insuranceExpiry: new Date("2026-11-01T00:00:00Z") });
    const reasons = (b: FleetBoatFacts, p: Partial<FindInput> = {}) =>
      findFreeBoats(input({ boats: [b], busy: [], ...p })).busy[0]?.reason;
    expect(reasons(hours)).toBe("Runs 12 PM–6 PM");
    expect(reasons(notice, { date: "2026-11-05", startMinute: 1200 })).toBe("Needs 24 hours' notice");
    expect(reasons(minimum)).toBe("6 hours minimum");
    expect(reasons(expired)).toBe("Insurance expired");
    expect(reasons(kismet, { date: "2026-11-05", startMinute: 480 })).toBe("Already started");
  });

  it("lists a boat with no rate for the length as free but unpriced, after the priced ones", () => {
    const noRate = boat({ boatId: "nr", name: "Aurelia", capacity: 12, rates: [rate({ guestPriceCents: 200_000, quantity: 6 })] });
    const { free } = findFreeBoats(input({ boats: [noRate, kismet], busy: [] }));
    expect(free.map((f) => f.boat.name)).toEqual(["Kismet", "Aurelia"]);
    expect(free[1].quote).toBeNull();
  });

  it("sorts the free by fewest spare seats, then price, then name", () => {
    const pricey = boat({ boatId: "p", name: "Pricey", rates: [rate({ guestPriceCents: 500_000, ownerNetCents: 400_000 })] });
    const roomy = boat({ boatId: "r", name: "Roomy", capacity: 20, rates: [rate({ guestPriceCents: 100_000, ownerNetCents: 80_000 })] });
    const twin = boat({ boatId: "t", name: "Aaa", rates: kismet.rates });
    const { free } = findFreeBoats(input({ boats: [roomy, pricey, kismet, twin], busy: [] }));
    expect(free.map((f) => f.boat.name)).toEqual(["Aaa", "Kismet", "Pricey", "Roomy"]);
  });

  it("skips the quotes when asked to", () => {
    const { free } = findFreeBoats(input({ busy: [] }), { quotes: false });
    expect(free.every((f) => f.quote === null)).toBe(true);
  });
});

describe("slotQuote", () => {
  const window = slotWindow(DATE, 600, 4, MIAMI);

  it("flags PORTALS 8.5's thin trip: $1,200 net at 15% with a $200 captain keeps 2.4%", () => {
    const thin = boat({ boatId: "t", name: "Thin", cleaningFeeCents: null, rates: [rate({ guestPriceCents: 138_000, ownerNetCents: 120_000 })] });
    expect(slotQuote(thin, window, { serviceFeeBps: 399, captainEstimateCents: 20_000 })).toEqual({
      charterCents: 138_000,
      cleaningCents: 0,
      feeCents: 5_506,
      allInCents: 143_506,
      ownerPayCents: 120_000,
      captainCents: 20_000,
      kosKeepsCents: 3_506,
      keepsPercent: "2.4%",
      lowMargin: true,
    });
  });

  it("can't tell KOS keeps when an owner's rate has no net", () => {
    const noNet = boat({ boatId: "n", name: "No net", rates: [rate({ guestPriceCents: 276_000 })] });
    expect(slotQuote(noNet, window, { serviceFeeBps: 399, captainEstimateCents: null })).toMatchObject({
      allInCents: 302_611,
      ownerPayCents: null,
      kosKeepsCents: null,
      keepsPercent: null,
      lowMargin: false,
    });
  });

  it("prices a day with the DAY rate", () => {
    const day = boat({ boatId: "d", name: "Day", rates: [rate({ unit: "DAY", quantity: 1, guestPriceCents: 900_000, ownerNetCents: 780_000 })] });
    const quote = slotQuote(day, slotWindow(DATE, 600, "day", MIAMI), { serviceFeeBps: 399, captainEstimateCents: null });
    expect(quote?.charterCents).toBe(900_000);
  });
});

describe("nextFreeStart", () => {
  it("finds the next half hour with a free boat that day", () => {
    const busyTo2: BusyStretch = { ...wavelengthTrip, boatId: "kismet", startsAt: new Date("2026-11-21T14:00:00Z"), endsAt: new Date("2026-11-21T18:30:00Z"), busyUntil: new Date("2026-11-21T19:00:00Z") };
    expect(nextFreeStart(input({ boats: [kismet], busy: [busyTo2] }))).toEqual({ startMinute: 840, freeCount: 1 });
  });

  it("gives up after 10 PM", () => {
    const allDay: BusyStretch = { ...wavelengthTrip, boatId: "kismet", startsAt: new Date("2026-11-21T05:00:00Z"), endsAt: new Date("2026-11-22T12:00:00Z"), busyUntil: new Date("2026-11-22T12:30:00Z") };
    expect(nextFreeStart(input({ boats: [kismet], busy: [allDay] }))).toBeNull();
  });
});

describe("ownerApproval and unavailableReason", () => {
  it("reads KOS fleet first, then Instant Book as pre-approved", () => {
    expect(ownerApproval({ ownerIsHouse: true, ownerApproval: "ASK" })).toBe("fleet");
    expect(ownerApproval({ ownerIsHouse: true, ownerApproval: "PRE_APPROVED" })).toBe("fleet");
    expect(ownerApproval({ ownerIsHouse: false, ownerApproval: "PRE_APPROVED" })).toBe("pre-approved");
    expect(ownerApproval({ ownerIsHouse: false, ownerApproval: "ASK" })).toBe("asks");
  });

  it("is null for a free boat", () => {
    expect(unavailableReason(kismet, slotWindow(DATE, 600, 4, MIAMI), input({ busy: [] }))).toBeNull();
  });
});
