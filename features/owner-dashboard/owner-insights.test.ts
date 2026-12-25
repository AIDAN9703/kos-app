import { describe, expect, it } from "vitest";
import {
  afterNextPayoutCents,
  buildMonthly,
  buildOwnerAnalytics,
  chartersWithin,
  earningsByBoat,
  nextPayout,
} from "./owner-analytics";
import { attentionItems, buildOutlook } from "./owner-insights";
import type { OwnerBoat, OwnerCharter } from "./owner.types";

const TZ = "America/New_York";
// Thu Nov 5, 2026, 9 AM in Miami (PORTALS 9.10's mockup day).
const NOW = new Date("2026-11-05T14:00:00Z");

function boat(over: Partial<OwnerBoat> = {}): OwnerBoat {
  return {
    id: "kismet",
    name: "Kismet",
    category: "YACHT",
    active: true,
    managedBy: "KOS",
    listingStatus: "APPROVED",
    reviewNote: null,
    insuranceExpiry: null,
    photoCount: 8,
    mainImage: null,
    locationLabel: null,
    regionId: "miami",
    timezone: TZ,
    capacity: 12,
    lengthFt: 55,
    make: "Azimut",
    model: "55",
    yearBuilt: 2019,
    ...over,
  };
}

function charter(over: Partial<OwnerCharter> = {}): OwnerCharter {
  return {
    id: "tb-1",
    tripRef: "KOS-1042",
    boatId: "kismet",
    boatName: "Kismet",
    timezone: TZ,
    stage: "RESERVED",
    status: "BOOKED",
    confirmed: false,
    startsAt: new Date("2026-11-07T15:00:00Z"),
    endsAt: new Date("2026-11-07T19:00:00Z"),
    guestName: "Maria Lopez",
    guests: 10,
    occasion: "Birthday",
    payoutCents: 2_400_00,
    paidOutCents: 0,
    heldCents: 0,
    payState: "BOOKED",
    released: false,
    answer: {
      state: "YES",
      askedAt: null,
      dueAt: null,
      answeredAt: null,
      via: "AUTO",
      declineReason: null,
    },
    ...over,
  };
}

describe("Needs attention: problems only (PORTALS 4.1)", () => {
  it("says the insurance ends, with the one thing to do", () => {
    const items = attentionItems(
      [boat({ insuranceExpiry: new Date("2026-12-01T12:00:00Z") })],
      NOW
    );
    expect(items).toEqual([
      {
        id: "kismet:insurance",
        tone: "warning",
        title: "Kismet's insurance ends Dec 1",
        href: "/owner/boats/kismet?tab=listing#insurance",
        cta: "Upload the new policy",
      },
    ]);
  });

  it("counts the last covered day as covered to its end, on the boat's clock", () => {
    // Covered through Mar 31: stored as the end of that day in Miami.
    const insured = [boat({ insuranceExpiry: new Date("2027-04-01T03:59:59.999Z") })];
    const title = (now: string) => attentionItems(insured, new Date(now))[0]?.title;
    // 9 PM on Mar 31 in Miami, already April in UTC: still covered.
    expect(title("2027-04-01T01:00:00Z")).toBe("Kismet's insurance ends Mar 31");
    // 6 AM on Apr 1 in Miami.
    expect(title("2027-04-01T10:00:00Z")).toBe("Kismet's insurance ended Mar 31");
    // More than 45 days ahead: nothing to do yet.
    expect(title("2027-02-01T15:00:00Z")).toBeUndefined();
  });

  it("asks the Owner role to choose how they're paid, and flags a returned payout", () => {
    const items = attentionItems([boat()], NOW, { payoutMethodSet: false, payoutFailed: true });
    expect(items.map((i) => i.title)).toEqual([
      "Your bank returned a payout",
      "Choose how KOS pays you",
    ]);
    expect(attentionItems([boat()], NOW, { payoutMethodSet: true, payoutFailed: false })).toEqual(
      []
    );
  });

  it("flags a calendar that stopped syncing and the lengths with no net", () => {
    const items = attentionItems([boat()], NOW, undefined, [
      {
        boatId: "kismet",
        ratesWithoutNet: [
          { unit: "HOUR", quantity: 4 },
          { unit: "HOUR", quantity: 8 },
          { unit: "DAY", quantity: 1 },
        ],
        brokenCalendars: ["Google"],
      },
    ]);
    expect(items).toEqual([
      {
        id: "kismet:calendar:Google",
        tone: "warning",
        title: 'Kismet\'s calendar "Google" stopped syncing',
        href: "/owner/boats/kismet?tab=calendar",
        cta: "Check the link",
      },
      {
        id: "kismet:nets",
        tone: "action",
        title: "Set what you earn for Kismet's 4 hours, 8 hours and 1 day",
        href: "/owner/boats/kismet?tab=rates",
        cta: "Set your rates",
      },
    ]);
    expect(
      attentionItems([boat()], NOW, undefined, [
        { boatId: "other", ratesWithoutNet: [], brokenCalendars: ["X"] },
      ])
    ).toEqual([]);
  });

  it("leaves out what isn't a problem (a listing with KOS, a hidden boat)", () => {
    expect(
      attentionItems([boat({ managedBy: "OWNER", listingStatus: "IN_REVIEW", active: false })], NOW)
    ).toEqual([]);
  });
});

describe("the 4-week outlook (PORTALS 9.10)", () => {
  it("marks booked over held over blocked, by the boat's day, and counts open weekend days", () => {
    const outlook = buildOutlook(
      [boat()],
      [
        // Sat Nov 7: a trip and a block the same day; the trip wins.
        {
          boatId: "kismet",
          kind: "block",
          startsAt: new Date("2026-11-07T05:00:00Z"),
          endsAt: new Date("2026-11-08T05:00:00Z"),
        },
        {
          boatId: "kismet",
          kind: "trip",
          startsAt: new Date("2026-11-07T15:00:00Z"),
          endsAt: new Date("2026-11-07T19:00:00Z"),
        },
        // Sat Nov 14: held for a request.
        {
          boatId: "kismet",
          kind: "hold",
          startsAt: new Date("2026-11-14T18:00:00Z"),
          endsAt: new Date("2026-11-14T22:00:00Z"),
        },
        // Fri Nov 20: imported from Boatsetter, counted as blocked.
        {
          boatId: "kismet",
          kind: "import",
          startsAt: new Date("2026-11-20T15:00:00Z"),
          endsAt: new Date("2026-11-20T19:00:00Z"),
        },
        // Another owner's boat: not on this row.
        {
          boatId: "other",
          kind: "trip",
          startsAt: new Date("2026-11-08T15:00:00Z"),
          endsAt: new Date("2026-11-08T19:00:00Z"),
        },
      ],
      NOW
    );
    expect(outlook.days).toHaveLength(28);
    expect(outlook.days[0]).toMatchObject({ key: "2026-11-05", today: true, month: "Nov" });
    const [row] = outlook.boats;
    expect(row.states).toEqual({
      "2026-11-07": "booked",
      "2026-11-14": "held",
      "2026-11-20": "blocked",
    });
    // 12 Fri–Sun days from Nov 5 to Dec 2, less the three busy ones.
    expect(row.openWeekendDays).toBe(9);
    expect(outlook.openWeekendDays).toBe(9);
  });

  it("starts on today where the boat is, though it's already tomorrow in UTC", () => {
    // Thu Nov 5, 8 PM in Miami.
    const outlook = buildOutlook([boat()], [], new Date("2026-11-06T01:00:00Z"));
    expect(outlook.days[0]).toMatchObject({ key: "2026-11-05", weekday: "T", dayOfMonth: "5" });
    expect(outlook.boats[0].today).toBe("2026-11-05");
    expect(outlook.days.at(-1)?.key).toBe("2026-12-02");
  });

  it("gives each boat its own today, and never counts a day that's over there", () => {
    // Fri Nov 6, 6 PM in Miami, already Saturday in Athens. The Athens boat comes first.
    const now = new Date("2026-11-06T23:00:00Z");
    const outlook = buildOutlook(
      [boat({ id: "thalassa", name: "Thalassa", timezone: "Europe/Athens" }), boat()],
      [],
      now
    );
    expect(outlook.days[0].key).toBe("2026-11-06");
    expect(outlook.boats.map((b) => b.today)).toEqual(["2026-11-07", "2026-11-06"]);
    // Four weeks hold 12 Fri–Sun days; in Athens the first Friday is over.
    expect(outlook.boats.map((b) => b.openWeekendDays)).toEqual([11, 12]);
  });

  it("leaves hidden boats off", () => {
    expect(buildOutlook([boat({ active: false })], [], NOW).boats).toEqual([]);
  });
});

describe("the year and the months turn over at the local midnight, not UTC's", () => {
  // Dec 31, 8 PM in Miami, already 2027 in UTC.
  const NEW_YEARS_EVE = new Date("2027-01-01T01:00:00Z");
  const sailed = charter({
    status: "COMPLETED",
    stage: "COMPLETED",
    payState: "PAID",
    paidOutCents: 2_400_00,
    startsAt: new Date("2026-12-12T15:00:00Z"),
    endsAt: new Date("2026-12-12T19:00:00Z"),
  });

  it("keeps the year's figures through New Year's Eve", () => {
    const { kpis, byBoat } = buildOwnerAnalytics([sailed], [boat()], NEW_YEARS_EVE);
    expect(kpis).toMatchObject({
      year: "2026",
      paidThisYearCents: 2_400_00,
      chartersThisYear: 1,
      hoursThisYear: 4,
    });
    expect(byBoat[0]).toMatchObject({ charters: 1, hours: 4 });
    expect(earningsByBoat([sailed], [boat()], NEW_YEARS_EVE)[0]?.paidThisYearCents).toBe(2_400_00);

    const after = buildOwnerAnalytics([sailed], [boat()], new Date("2027-01-01T05:00:00Z"));
    expect(after.kpis).toMatchObject({ year: "2027", chartersThisYear: 0 });
  });

  it("turns one boat's year on that boat's own clock, and the totals on the team's", () => {
    const thalassa = boat({ id: "thalassa", timezone: "Europe/Athens" });
    const there = { ...sailed, boatId: "thalassa", timezone: "Europe/Athens" };
    // 6 PM on Dec 31 in Miami, already 2027 in Athens.
    const { kpis, byBoat } = buildOwnerAnalytics(
      [there],
      [thalassa],
      new Date("2026-12-31T23:00:00Z")
    );
    expect(byBoat[0].charters).toBe(0);
    expect(kpis).toMatchObject({ year: "2026", chartersThisYear: 1 });
  });

  it("ends the chart's months behind on this month, with the ones ahead after it", () => {
    const months = buildMonthly([sailed], NEW_YEARS_EVE, 2, 1);
    expect(months.map((m) => [m.key, m.label, m.longLabel, m.charters, m.future])).toEqual([
      ["2026-10", "Oct", "October 2026", 0, false],
      ["2026-11", "Nov", "November 2026", 0, false],
      ["2026-12", "Dec", "December 2026", 1, false],
      ["2027-01", "Jan", "January 2027", 0, true],
    ]);
  });
});

describe("Earnings: next payout, by boat, charters ahead (PORTALS 9.12)", () => {
  it("adds up the earliest payout day among charters KOS released (B37)", () => {
    const charters = [
      charter({ released: true }),
      charter({
        id: "tb-2",
        boatId: "solstice",
        payoutCents: 3_000_00,
        released: true,
        startsAt: new Date("2026-11-21T15:00:00Z"),
        endsAt: new Date("2026-11-21T19:00:00Z"),
      }),
      charter({ id: "tb-3", payState: "PAID", paidOutCents: 2_400_00 }),
    ];
    const next = nextPayout(charters, NOW);
    expect(next?.amountCents).toBe(2_400_00);
    expect(next && next.on.toISOString().slice(0, 10)).toBe("2026-11-08");
    expect(nextPayout([charter({ payState: "DECIDING", released: true })], NOW)).toBeNull();
    // Not released yet: there's no day to promise.
    expect(nextPayout([charter()], NOW)).toBeNull();
  });

  it("leaves money already sending out of what comes after the next payout", () => {
    const charters = [
      // Sailed, its transfer already on the way to the bank: it lands before the next payout.
      charter({
        id: "tb-s",
        status: "COMPLETED",
        stage: "COMPLETED",
        payState: "SENDING",
        payoutCents: 900_00,
        startsAt: new Date("2026-11-03T15:00:00Z"),
        endsAt: new Date("2026-11-03T19:00:00Z"),
      }),
      charter({ released: true }),
      charter({
        id: "tb-2",
        payoutCents: 3_000_00,
        startsAt: new Date("2026-11-21T15:00:00Z"),
        endsAt: new Date("2026-11-21T19:00:00Z"),
      }),
    ];
    const next = nextPayout(charters, NOW)!;
    expect(next.amountCents).toBe(2_400_00);
    expect(afterNextPayoutCents(charters, next)).toBe(3_000_00);
  });

  it("splits paid this year from what's still coming, per boat", () => {
    const rows = earningsByBoat(
      [
        charter(),
        charter({
          id: "tb-0",
          status: "COMPLETED",
          stage: "COMPLETED",
          payState: "PAID",
          paidOutCents: 1_800_00,
          payoutCents: 1_800_00,
          startsAt: new Date("2026-10-10T15:00:00Z"),
          endsAt: new Date("2026-10-10T19:00:00Z"),
        }),
        charter({ id: "tb-r", status: "REQUEST", payState: null }),
        // Sailed on Solstice, its payout still to come: it counts, not "no earnings yet".
        charter({
          id: "tb-s",
          boatId: "solstice",
          status: "COMPLETED",
          stage: "COMPLETED",
          payState: "TO_BE_PAID",
          payoutCents: 900_00,
          startsAt: new Date("2026-11-03T15:00:00Z"),
          endsAt: new Date("2026-11-03T19:00:00Z"),
        }),
      ],
      [boat(), boat({ id: "solstice", name: "Solstice" })],
      NOW
    );
    expect(rows).toEqual([
      {
        boatId: "kismet",
        boatName: "Kismet",
        model: "Azimut 55",
        paidThisYearCents: 1_800_00,
        comingCents: 2_400_00,
      },
      {
        boatId: "solstice",
        boatName: "Solstice",
        model: "Azimut 55",
        paidThisYearCents: 0,
        comingCents: 900_00,
      },
    ]);
  });

  it("counts booked charters in the next 90 days", () => {
    expect(
      chartersWithin(
        [charter(), charter({ id: "x", startsAt: new Date("2027-03-01T15:00:00Z") })],
        NOW,
        90
      )
    ).toBe(1);
  });
});
