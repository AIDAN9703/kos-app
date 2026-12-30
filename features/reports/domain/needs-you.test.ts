import { describe, expect, it } from "vitest";
import {
  ago,
  bellBadge,
  BROKER_TYPES,
  buildNeedsYouRows,
  failedJobFacts,
  failedStepNames,
  lateJobFacts,
  forBroker,
  forViewer,
  groupNeedsYou,
  needsYouGroup,
  ownerOkDue,
  stripeEventWords,
  timeLeft,
  waitingForSuperAdmin,
  waitingOnOwners,
  type NeedsYouFacts,
  type NeedsYouOptions,
  type NeedsYouRow,
  type TripBoatGapFacts,
  type TripFlagFacts,
} from "./needs-you";

const TZ = "America/New_York";
const CHICAGO = "America/Chicago";
const ATHENS = "Europe/Athens";
/** Thu Nov 5, 2026, 12:00 PM in Miami (EST). */
const NOW = new Date("2026-11-05T17:00:00Z");
const H = 3_600_000;
const D = 24 * H;
const at = (ms: number) => new Date(NOW.getTime() + ms);

const OPTS: NeedsYouOptions = {
  now: NOW,
  base: "/admin",
  notConfirmedAlertHours: 48,
  quoteHoldHours: 48,
  timezone: TZ,
};

const LUKE = { userId: "u-luke", name: "Luke Ward" };
const SOFIA = { userId: "u-sofia", name: "Sofia Diaz" };

function facts(over: Partial<NeedsYouFacts> = {}): NeedsYouFacts {
  return {
    trips: [],
    leads: [],
    leadTexts: [],
    requests: [],
    gaps: [],
    zelle: [],
    releases: [],
    approvals: [],
    payoutsFailed: [],
    insurance: [],
    messages: [],
    stripeEvents: [],
    jobs: [],
    lateJobs: [],
    ...over,
  };
}

function gap(over: Partial<TripBoatGapFacts> = {}): TripBoatGapFacts {
  return {
    tripId: "t1",
    tripRef: "KOS-1051",
    tripBoatId: "tb1",
    stage: "RESERVED",
    boatName: "Lady Grey",
    startsAt: at(9 * D),
    timezone: TZ,
    owner: { accountId: "o1", name: "Harbor Line", isHouse: false, phone: "+13055550142" },
    ownerOk: false,
    hasCaptain: true,
    assignee: LUKE,
    askedAt: null,
    dueAt: null,
    declinedAt: null,
    declineReason: null,
    dateTakenAt: null,
    ...over,
  };
}

function trip(over: Partial<TripFlagFacts> = {}): TripFlagFacts {
  return {
    tripId: "t2",
    tripRef: "KOS-1038",
    customerName: "Ben Carter",
    timezone: TZ,
    flags: [],
    firstStartAt: at(5 * D),
    holdExpiresAt: null,
    dueDate: null,
    balanceCents: 0,
    clearingCents: 0,
    updatedAt: at(-D),
    assignee: SOFIA,
    ...over,
  };
}

describe("needsYouGroup", () => {
  it("puts always-now kinds and anything past its moment in Now", () => {
    expect(needsYouGroup({ type: "DISPUTE_OPEN", at: at(10 * D) }, NOW)).toBe("now");
    expect(needsYouGroup({ type: "LEAD_REPLY", at: at(-1) }, NOW)).toBe("now");
    expect(needsYouGroup({ type: "LEAD_REPLY", at: NOW }, NOW)).toBe("now");
  });

  it("puts what's due within a day in Today, the rest in This week", () => {
    expect(needsYouGroup({ type: "LEAD_REPLY", at: at(1) }, NOW)).toBe("today");
    expect(needsYouGroup({ type: "LEAD_REPLY", at: at(D) }, NOW)).toBe("today");
    expect(needsYouGroup({ type: "LEAD_REPLY", at: at(D + 1) }, NOW)).toBe("week");
    expect(needsYouGroup({ type: "OWNER_OK", at: at(20 * D) }, NOW)).toBe("week");
  });
});

describe("a guest's text on a lead we had answered", () => {
  const texted = (words: string) =>
    buildNeedsYouRows(
      facts({
        leadTexts: [
          { inquiryId: "i7", customerName: "Robin", words, at: at(-2 * H), assignee: LUKE },
        ],
      }),
      OPTS
    )[0];

  it("needs an answer now, and opens the reply box on the lead", () => {
    expect(texted("Can we\n\nbring a cake?")).toMatchObject({
      id: "GUEST_TEXT:i7",
      type: "GUEST_TEXT",
      title: "Reply to Robin's text",
      detail: "Can we bring a cake? · 2h ago",
      href: "/admin/trips/leads/i7",
      assignee: LUKE,
      action: { label: "Reply", href: "/admin/trips/leads/i7?reply=1" },
    });
    expect(needsYouGroup({ type: "GUEST_TEXT", at: at(D) }, NOW)).toBe("now");
    expect(BROKER_TYPES).toContain("GUEST_TEXT");
  });

  it("quotes a long one short", () => {
    const detail = texted("cake ".repeat(40)).detail ?? "";
    expect(detail).toMatch(/cake… · 2h ago$/);
    expect(detail.split(" · ")[0].length).toBeLessThanOrEqual(80);
  });
});

describe("groupNeedsYou", () => {
  const lead = (id: string, ms: number): NeedsYouRow =>
    buildNeedsYouRows(
      facts({
        leads: [
          {
            inquiryId: id,
            customerName: "Priya Shah",
            createdAt: at(ms - D),
            replyDueAt: at(ms),
            guestCount: null,
            preferredDate: null,
            destination: null,
            assignee: null,
          },
        ],
      }),
      OPTS
    )[0];

  it("lists only the groups with rows, in order, soonest first", () => {
    const rows = [lead("c", 3 * D), lead("a", -H), lead("b", 2 * H)];
    const groups = groupNeedsYou(rows, NOW);
    expect(groups.map((g) => [g.group, g.label, g.rows.map((r) => r.id)])).toEqual([
      ["now", "Now", ["LEAD_REPLY:a"]],
      ["today", "Today", ["LEAD_REPLY:b"]],
      ["week", "This week", ["LEAD_REPLY:c"]],
    ]);
  });

  it("keeps every row, soonest (most overdue) first", () => {
    const rows = Array.from({ length: 8 }, (_, i) => lead(`l${i}`, -(i + 1) * H));
    const [now] = groupNeedsYou(rows, NOW);
    expect(now.rows).toHaveLength(8);
    expect(now.rows[0].id).toBe("LEAD_REPLY:l7");
  });
});

describe("forViewer and the bell", () => {
  const rows = buildNeedsYouRows(
    facts({
      gaps: [
        gap(),
        gap({ tripBoatId: "tb2", tripId: "t9", assignee: SOFIA, startsAt: at(30 * H) }),
      ],
      stripeEvents: [
        {
          eventId: "evt_1",
          type: "charge.refunded",
          livemode: false,
          attempts: 3,
          receivedAt: at(-H),
        },
      ],
    }),
    OPTS
  );

  it("Mine keeps the viewer's rows; Everyone keeps all", () => {
    expect(forViewer(rows, "mine", LUKE.userId).map((r) => r.id)).toEqual(["OWNER_OK:tb1"]);
    expect(forViewer(rows, "everyone", LUKE.userId)).toHaveLength(3);
  });

  it("counts Now and Today, red when Now has rows", () => {
    // Stripe (Now) and the OK for a trip 30 hours out (due 18 hours ago: Now); the 9-day trip is This week.
    expect(bellBadge(rows, NOW)).toEqual({ count: 2, urgent: true });
    expect(bellBadge(forViewer(rows, "mine", LUKE.userId), NOW)).toEqual({
      count: 0,
      urgent: false,
    });
  });
});

describe("buildNeedsYouRows: leads", () => {
  const base = {
    inquiryId: "i1",
    customerName: "Priya Shah",
    createdAt: at(-3 * H),
    replyDueAt: at(21 * H),
    guestCount: 12,
    preferredDate: "2026-11-21",
    destination: "sandbar",
    assignee: SOFIA,
  };

  it("asks for a reply, with what they asked and when", () => {
    const [r] = buildNeedsYouRows(facts({ leads: [base] }), OPTS);
    expect(r).toMatchObject({
      type: "LEAD_REPLY",
      kind: "guest",
      title: "Reply to Priya Shah",
      detail: "12 guests, Sat, Nov 21, sandbar · asked 3h ago",
      href: "/admin/trips/leads/i1",
      deadline: false,
      assignee: SOFIA,
      action: { do: "open", label: "Reply", href: "/admin/trips/leads/i1?reply=1" },
    });
    expect(needsYouGroup(r, NOW)).toBe("today");
  });

  it("sends a broker to their own inquiry page", () => {
    const [r] = buildNeedsYouRows(
      facts({ leads: [{ ...base, guestCount: null, preferredDate: null, destination: null }] }),
      {
        ...OPTS,
        base: "/brokers",
      }
    );
    expect(r.href).toBe("/brokers/trips/leads/i1");
    expect(r.detail).toBe("asked 3h ago");
  });

  it("takes this year for the asked-for day from the team's clock, not UTC", () => {
    // 8 PM Eastern on Dec 31: already 2027 in UTC, still 2026 at the desk.
    const newYearsEve = new Date("2027-01-01T01:00:00Z");
    const detail = (preferredDate: string) =>
      buildNeedsYouRows(
        facts({
          leads: [
            {
              ...base,
              preferredDate,
              createdAt: new Date(newYearsEve.getTime() - 3 * H),
              replyDueAt: new Date(newYearsEve.getTime() + 21 * H),
            },
          ],
        }),
        { ...OPTS, now: newYearsEve }
      )[0].detail;
    expect(detail("2027-01-02")).toBe("12 guests, Sat, Jan 2, 2027, sandbar · asked 3h ago");
    expect(detail("2026-12-31")).toBe("12 guests, Thu, Dec 31, sandbar · asked 3h ago");
  });

  it("asks for a reply to a request to book, on its trip", () => {
    const [r] = buildNeedsYouRows(
      facts({
        requests: [
          {
            tripId: "t5",
            tripRef: "KOS-1060",
            customerName: "Tom Reyes",
            createdAt: at(-2 * H),
            replyDueAt: at(22 * H),
            boatName: "Kismet",
            startsAt: new Date("2026-11-21T15:00:00Z"),
            timezone: TZ,
            assignee: null,
          },
        ],
      }),
      OPTS
    );
    expect(r).toMatchObject({
      type: "REQUEST_REPLY",
      title: "Reply to Tom Reyes's request",
      detail: "KOS-1060 · Kismet · Sat, Nov 21 · asked 2h ago",
      href: "/admin/trips/t5",
    });
  });
});

describe("buildNeedsYouRows: the owner's OK and the captain", () => {
  it("asks to answer for an owner, with a Call, on quoted and booked trips", () => {
    const rows = buildNeedsYouRows(facts({ gaps: [gap({ stage: "QUOTED" })] }), OPTS);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      type: "OWNER_OK",
      kind: "owner",
      title: "Waiting on Harbor Line's OK",
      detail: "KOS-1051 · Lady Grey · Sat, Nov 14",
      call: "+13055550142",
      action: {
        do: "answer-for-owner",
        label: "Answer for Harbor Line",
        fleet: false,
        tripBoatId: "tb1",
        stage: "QUOTED",
      },
    });
    // Due the alert window (48h) before the start.
    expect(rows[0].at).toEqual(at(7 * D));
  });

  it("names the owner as staff say it, the same in the title and the button", () => {
    const owner = {
      accountId: "o1",
      name: "Harbor Line Charters LLC",
      isHouse: false,
      phone: null,
    };
    const [r] = buildNeedsYouRows(facts({ gaps: [gap({ owner })] }), OPTS);
    expect(r).toMatchObject({
      title: "Waiting on Harbor Line's OK",
      call: null,
      action: { label: "Answer for Harbor Line", ownerName: "Harbor Line" },
    });
  });

  it("gives a broker's rows no Call: brokers don't get owners' phones", () => {
    const [r] = buildNeedsYouRows(facts({ gaps: [gap()] }), { ...OPTS, base: "/brokers" });
    expect(r).toMatchObject({ type: "OWNER_OK", call: null, href: "/brokers/trips/t1" });
  });

  it("asks staff to call a KOS fleet boat's owner once the trip is booked, however far off", () => {
    const fleet = { accountId: "house", name: "KOS fleet", isHouse: true, phone: "+1305" };
    expect(
      buildNeedsYouRows(
        facts({ gaps: [gap({ owner: fleet, stage: "QUOTED", startsAt: at(H) })] }),
        OPTS
      )
    ).toEqual([]);
    const [far] = buildNeedsYouRows(facts({ gaps: [gap({ owner: fleet })] }), OPTS);
    expect(far).toMatchObject({ type: "OWNER_OK", at: at(7 * D) });
    const [r] = buildNeedsYouRows(
      facts({ gaps: [gap({ owner: fleet, startsAt: at(30 * H) })] }),
      OPTS
    );
    expect(r).toMatchObject({
      title: "Call Lady Grey's owner",
      detail: "KOS-1051 · Lady Grey · Fri, Nov 6 · owner not set up",
      call: null,
      action: { do: "answer-for-owner", label: "Record their OK", fleet: true },
    });
  });

  it("asks for a captain on a booked trip within 7 days, a day before it starts", () => {
    const rows = buildNeedsYouRows(
      facts({ gaps: [gap({ ownerOk: true, hasCaptain: false, startsAt: at(3 * D + H) })] }),
      OPTS
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      type: "NO_CAPTAIN",
      kind: "crew",
      title: "No captain",
      detail: "KOS-1051 · Lady Grey · Sun, Nov 8, 1:00 PM",
      action: { do: "assign-captain", label: "Assign a captain" },
    });
    expect(rows[0].at).toEqual(at(2 * D + H));
    expect(needsYouGroup(rows[0], NOW)).toBe("week");
  });

  it("doesn't ask for a captain on a quote, far ahead, or once it started", () => {
    const noCaptain = { ownerOk: true, hasCaptain: false };
    expect(
      buildNeedsYouRows(
        facts({ gaps: [gap({ ...noCaptain, stage: "QUOTED", startsAt: at(D) })] }),
        OPTS
      )
    ).toEqual([]);
    expect(
      buildNeedsYouRows(facts({ gaps: [gap({ ...noCaptain, startsAt: at(8 * D) })] }), OPTS)
    ).toEqual([]);
    expect(
      buildNeedsYouRows(facts({ gaps: [gap({ ...noCaptain, startsAt: at(-H) })] }), OPTS)
    ).toEqual([]);
  });

  it("drops a trip's Not confirmed when its OK or captain has its own row", () => {
    const flagged = trip({ tripId: "t1", flags: ["NOT_CONFIRMED_SOON"], firstStartAt: at(30 * H) });
    const withGap = buildNeedsYouRows(
      facts({ trips: [flagged], gaps: [gap({ startsAt: at(30 * H) })] }),
      OPTS
    );
    expect(withGap.map((r) => r.type)).toEqual(["OWNER_OK"]);
    const alone = buildNeedsYouRows(facts({ trips: [flagged] }), OPTS);
    expect(alone.map((r) => r.type)).toEqual(["NOT_CONFIRMED_SOON"]);
    // What's left to confirm is the owner's OK (a missing captain has its own Crew row).
    expect(alone[0]?.kind).toBe("owner");
  });
});

describe("buildNeedsYouRows: trip flags", () => {
  it("says how overdue a balance is, and it's always Now; the link goes out in place", () => {
    const overdue = trip({
      flags: ["BALANCE_OVERDUE"],
      balanceCents: 180422,
      dueDate: "2026-11-03",
      contact: { email: "ben@example.com", phone: "+13055550100", canText: true },
    });
    const [r] = buildNeedsYouRows(facts({ trips: [overdue] }), OPTS);
    expect(r).toMatchObject({
      type: "BALANCE_OVERDUE",
      kind: "money",
      title: "Balance $1,804.22 overdue 2 days",
      detail: "KOS-1038 · Ben Carter",
      action: {
        do: "send-balance-link",
        label: "Send Ben the pay link",
        tripId: "t2",
        email: true,
        sms: true,
      },
    });
    expect(needsYouGroup(r, NOW)).toBe("now");
    // A bank payment is clearing for part of it: the send would be refused, so the row opens the trip.
    const [part] = buildNeedsYouRows(
      facts({ trips: [{ ...overdue, clearingCents: 50_000 }] }),
      OPTS
    );
    expect(part.title).toBe("Balance $1,804.22 overdue 2 days");
    expect(part.detail).toBe("KOS-1038 · Ben Carter · $500.00 clearing");
    expect(part.action).toEqual({ do: "open", label: "Open KOS-1038", href: "/admin/trips/t2" });
    // Email only, without text consent.
    const emailOnly = {
      ...overdue,
      contact: { email: "ben@example.com", phone: "+13055550100", canText: false },
    };
    expect(buildNeedsYouRows(facts({ trips: [emailOnly] }), OPTS)[0].action).toMatchObject({
      email: true,
      sms: false,
    });
    // No way to reach them: open the trip.
    expect(
      buildNeedsYouRows(facts({ trips: [{ ...overdue, contact: null }] }), OPTS)[0].action
    ).toEqual({
      do: "open",
      label: "Open KOS-1038",
      href: "/admin/trips/t2",
    });
  });

  it("nudges a guest whose quote is ending, when they can be reached", () => {
    const ending = trip({
      customerName: "Tom Reyes",
      flags: ["HOLD_EXPIRING"],
      holdExpiresAt: new Date("2026-11-06T02:00:00Z"),
      contact: { email: "tom@example.com", phone: null, canText: false },
    });
    const [r] = buildNeedsYouRows(facts({ trips: [ending] }), OPTS);
    expect(r).toMatchObject({
      type: "HOLD_EXPIRING",
      kind: "guest",
      title: "Tom Reyes's quote ends 9:00 PM, not paid",
      deadline: true,
      action: { do: "nudge", label: "Nudge Tom", email: "tom@example.com", holdHours: 48 },
    });
    expect(timeLeft(r.at, NOW)).toBe("9h");
    const unreachable = buildNeedsYouRows(
      facts({ trips: [{ ...ending, contact: null }] }),
      OPTS
    )[0];
    expect(unreachable.action).toEqual({
      do: "open",
      label: "Open KOS-1038",
      href: "/admin/trips/t2",
    });
  });

  it("says when a quote ends on the team's clock, named when the boat is on another one", () => {
    const title = (holdExpiresAt: string, timezone: string) =>
      buildNeedsYouRows(
        facts({
          trips: [
            trip({
              customerName: "Alex Park",
              flags: ["HOLD_EXPIRING"],
              holdExpiresAt: new Date(holdExpiresAt),
              timezone,
            }),
          ],
        }),
        OPTS
      )[0].title;
    // 9:00 PM in Miami is already 4:00 AM on Friday in Athens.
    expect(title("2026-11-06T02:00:00Z", ATHENS)).toBe(
      "Alex Park's quote ends 9:00 PM EST, not paid"
    );
    expect(title("2026-11-06T06:00:00Z", CHICAGO)).toBe(
      "Alex Park's quote ends Fri 1:00 AM EST, not paid"
    );
    expect(title("2026-11-06T06:00:00Z", TZ)).toBe("Alex Park's quote ends Fri 1:00 AM, not paid");
  });

  it("names the zone of a departure on another clock than the team's", () => {
    const detail = (timezone: string) =>
      buildNeedsYouRows(
        facts({
          trips: [
            trip({
              customerName: "Alex Park",
              flags: ["NOT_CONFIRMED_SOON"],
              firstStartAt: new Date("2026-11-06T16:00:00Z"),
              timezone,
            }),
          ],
        }),
        OPTS
      )[0].detail;
    expect(detail(TZ)).toBe("KOS-1038 · Alex Park · Fri, Nov 6, 11:00 AM");
    expect(detail(CHICAGO)).toBe("KOS-1038 · Alex Park · Fri, Nov 6, 10:00 AM CST");
  });

  it("adds the suggested owner pay to an owner pay decision", () => {
    const [r] = buildNeedsYouRows(
      facts({
        trips: [trip({ flags: ["OWNER_PAY_DECISION"], ownerPaySuggestion: "suggested $480.00" })],
      }),
      OPTS
    );
    expect(r.title).toBe("Owner pay to decide (suggested $480.00)");
  });
});

describe("buildNeedsYouRows: money and system", () => {
  it("reads a boat's last insured day on the boat's clock, covered until it's over", () => {
    const title = (expiresAt: string, timezone: string, now = NOW) =>
      buildNeedsYouRows(
        facts({
          insurance: [
            { boatId: "b1", boatName: "Kismet", expiresAt: new Date(expiresAt), timezone },
          ],
        }),
        { ...OPTS, now }
      )[0].title;
    // The last second of Nov 30 in Chicago is already Dec 1 in Miami.
    const chicago = "2026-12-01T05:59:59Z";
    expect(title(chicago, CHICAGO)).toBe("Kismet's insurance ends Nov 30");
    expect(title("2026-12-01T04:59:59Z", TZ)).toBe("Kismet's insurance ends Nov 30");
    // All of its last day, up to the end of it there.
    expect(title(chicago, CHICAGO, new Date("2026-11-30T15:00:00Z"))).toBe(
      "Kismet's insurance ends today"
    );
    expect(title(chicago, CHICAGO, new Date("2026-12-01T05:30:00Z"))).toBe(
      "Kismet's insurance ends today"
    );
    expect(title(chicago, CHICAGO, new Date("2026-12-01T06:00:00Z"))).toBe(
      "Kismet's insurance expired"
    );
  });

  const zelle = {
    tripId: "t3",
    tripRef: "KOS-1036",
    tripBoatId: "tb3",
    boatName: "Bayliner",
    // Ended Wed Nov 4, 6:00 PM EST.
    endsAt: new Date("2026-11-04T23:00:00Z"),
    timezone: TZ,
    amountCents: 185000,
    owner: { accountId: "o1", name: "Harbor Line", zelleContact: "+13055550142", approved: true },
  };
  const release = {
    tripId: "t4",
    tripRef: "KOS-1042",
    tripBoatId: "tb4",
    boatName: "Kismet",
    endsAt: new Date("2026-11-04T23:00:00Z"),
    timezone: TZ,
    amountCents: 240000,
    owner: { accountId: "o2", name: "Bayview Marine", bankLast4: "4421", approved: true },
  };

  it("asks a super admin to release direct deposit, due by the end of the payout day (B37)", () => {
    const [r] = buildNeedsYouRows(facts({ releases: [release] }), OPTS);
    expect(r).toMatchObject({
      type: "PAY_TO_RELEASE",
      kind: "money",
      title: "Release Bayview Marine's $2,400.00",
      detail: "KOS-1042 ended yesterday",
      href: "/admin/directory/owners/o2",
      action: { do: "release", tripBoatId: "tb4", amountCents: 240000, bankLast4: "4421" },
    });
    expect(r.at).toEqual(new Date("2026-11-06T05:00:00Z"));
    // A bank that changed since it was approved (B39): Approve first, on the owner's page.
    const [waiting] = buildNeedsYouRows(
      facts({ releases: [{ ...release, owner: { ...release.owner, approved: false } }] }),
      OPTS
    );
    expect(waiting).toMatchObject({
      detail: "KOS-1042 ended yesterday · approve their bank first",
      action: { do: "open", label: "Approve their bank", href: "/admin/directory/owners/o2" },
    });
  });

  it("asks a super admin to approve new payout details, now (B39)", () => {
    const [r] = buildNeedsYouRows(
      facts({
        approvals: [
          {
            ownerAccountId: "o1",
            ownerName: "Harbor Line",
            waiting: ["Zelle sam.r@example.com (was sam@example.com)"],
            since: at(-2 * H),
          },
        ],
      }),
      OPTS
    );
    expect(r).toMatchObject({
      type: "PAYOUT_APPROVAL",
      title: "Approve Harbor Line's payout details",
      detail: "Zelle sam.r@example.com (was sam@example.com)",
      action: { do: "open", label: "Check and approve", href: "/admin/directory/owners/o1" },
    });
    expect(needsYouGroup(r, NOW)).toBe("now");
  });

  it("asks to approve a Zelle before Mark sent", () => {
    const [r] = buildNeedsYouRows(
      facts({ zelle: [{ ...zelle, owner: { ...zelle.owner, approved: false } }] }),
      OPTS
    );
    expect(r).toMatchObject({
      detail: "KOS-1036 ended yesterday · approve their Zelle first",
      action: { do: "open", label: "Approve their Zelle" },
    });
  });

  it("asks to mark a Zelle sent, due by the end of the payout day", () => {
    const [r] = buildNeedsYouRows(facts({ zelle: [zelle] }), OPTS);
    expect(r).toMatchObject({
      type: "ZELLE_DUE",
      kind: "money",
      title: "Pay Harbor Line $1,850.00 by Zelle",
      detail: "KOS-1036 ended yesterday",
      href: "/admin/directory/owners/o1",
      action: { do: "mark-sent", amountCents: 185000, ownerAccountId: "o1" },
    });
    // The payout day is Thu Nov 5: due by its end, Fri 12:00 AM EST.
    expect(r.at).toEqual(new Date("2026-11-06T05:00:00Z"));
    expect(needsYouGroup(r, NOW)).toBe("today");
    expect(needsYouGroup(r, new Date("2026-11-06T06:00:00Z"))).toBe("now");
  });

  it("opens Stripe's own page for an event that didn't go through", () => {
    const evt = {
      eventId: "evt_1",
      type: "charge.refunded",
      livemode: false,
      attempts: 3,
      receivedAt: at(-H),
    };
    const [test] = buildNeedsYouRows(facts({ stripeEvents: [evt] }), OPTS);
    expect(test).toMatchObject({
      kind: "system",
      detail: "A refund · tried 3 times",
      action: {
        do: "open",
        label: "Open in Stripe",
        external: true,
        href: "https://dashboard.stripe.com/test/events/evt_1",
      },
    });
    const [live] = buildNeedsYouRows(
      facts({ stripeEvents: [{ ...evt, livemode: true, attempts: 1 }] }),
      OPTS
    );
    expect(live.href).toBe("https://dashboard.stripe.com/events/evt_1");
    expect(live.detail).toBe("A refund · tried once");
  });

  it("says what a Stripe event was about in words, never its raw name", () => {
    expect(stripeEventWords("charge.refunded")).toBe("A refund");
    expect(stripeEventWords("refund.failed")).toBe("A refund that failed");
    expect(stripeEventWords("checkout.session.completed")).toBe("A guest's payment");
    expect(stripeEventWords("charge.dispute.created")).toBe("A new dispute");
    expect(stripeEventWords("payout.failed")).toBe("An owner's bank deposit that failed");
    // One the webhook doesn't name: what it's about, else plainly Stripe.
    expect(stripeEventWords("payment_intent.created")).toBe("A payment update");
    expect(stripeEventWords("invoice.paid")).toBe("A Stripe update");
    const [twice] = buildNeedsYouRows(
      facts({
        stripeEvents: [
          {
            eventId: "evt_2",
            type: "refund.updated",
            livemode: true,
            attempts: 2,
            receivedAt: at(-H),
          },
        ],
      }),
      OPTS
    );
    expect(twice.detail).toBe("A refund update · tried twice");
  });

  it("names a failed job and its steps as Automations does, and opens Automations", () => {
    const [r] = buildNeedsYouRows(
      facts({
        jobs: [
          {
            runId: "r1",
            job: "tick",
            startedAt: at(-2 * H),
            failedSteps: ["not-confirmed-alerts", "sweep-holds"],
          },
        ],
      }),
      OPTS
    );
    expect(r).toMatchObject({
      type: "JOB_FAILED",
      title: "Trips and messages had a problem",
      detail: "Not-confirmed alerts, Release expired holds · Thu, Nov 5, 10:00 AM",
      action: { do: "open", label: "Open Automations", href: "/admin/settings/automations" },
    });
    const [died] = buildNeedsYouRows(
      facts({ jobs: [{ runId: "r2", job: "daily", startedAt: at(-H), failedSteps: [] }] }),
      OPTS
    );
    expect(died).toMatchObject({
      title: "Daily checks had a problem",
      detail: "It didn't finish · Thu, Nov 5, 11:00 AM",
    });
  });

  it("opens what a failed message was about", () => {
    const message = {
      messageId: "m1",
      channel: "SMS" as const,
      toName: "Bayview Marine",
      template: "owner.new_booking",
      subject: null,
      at: at(-H),
      tripId: null,
      tripRef: null,
      inquiryId: null,
      ownerAccountId: "o2",
      customerId: null,
    };
    const [r] = buildNeedsYouRows(facts({ messages: [message] }), OPTS);
    expect(r).toMatchObject({
      title: "Text to Bayview Marine failed",
      detail: "New booking",
      href: "/admin/directory/owners/o2",
      action: { label: "Open owner" },
    });
    const [onTrip] = buildNeedsYouRows(
      facts({
        messages: [
          { ...message, channel: "EMAIL", tripId: "t1", tripRef: "KOS-1051", subject: "Your trip" },
        ],
      }),
      OPTS
    );
    expect(onTrip).toMatchObject({
      title: "Email to Bayview Marine failed",
      detail: "Your trip · KOS-1051",
      action: { label: "Open KOS-1051", href: "/admin/trips/t1" },
    });
  });

  it("leaves out a failed message about nothing it could open (a team alert)", () => {
    const alert = {
      messageId: "m2",
      channel: "EMAIL" as const,
      toName: "team@kos.test",
      template: "team.reply_due",
      subject: "A lead is waiting",
      at: at(-H),
      tripId: null,
      tripRef: null,
      inquiryId: null,
      ownerAccountId: null,
      customerId: null,
    };
    expect(buildNeedsYouRows(facts({ messages: [alert] }), OPTS)).toEqual([]);
  });

  it("sorts every row by its moment and keeps one row per job", () => {
    const rows = buildNeedsYouRows(
      facts({ zelle: [zelle, zelle], gaps: [gap({ startsAt: at(30 * H) })] }),
      OPTS
    );
    expect(rows.map((r) => r.id)).toEqual(["OWNER_OK:tb1", "ZELLE_DUE:tb3"]);
  });

  it("counts the trips waiting on owners", () => {
    const fleet = { accountId: "house", name: "KOS fleet", isHouse: true, phone: null };
    const gaps = [gap(), gap({ tripBoatId: "tb5", owner: fleet, startsAt: at(H) })];
    expect(waitingOnOwners(gaps, OPTS)).toBe(1);
    // Two owner boats on one trip: one trip waiting, as Trips lists it.
    const two = [gap(), gap({ tripBoatId: "tb6" })];
    expect(
      buildNeedsYouRows(facts({ gaps: two }), OPTS).filter(
        (r) => r.action.do === "answer-for-owner"
      )
    ).toHaveLength(2);
    expect(waitingOnOwners(two, OPTS)).toBe(1);
    // A running ask has no row, but still counts; a no doesn't.
    const asked = gap({ stage: "REQUESTED", askedAt: at(-H), dueAt: at(5 * H) });
    expect(buildNeedsYouRows(facts({ gaps: [asked] }), OPTS)).toEqual([]);
    expect(waitingOnOwners([asked], OPTS)).toBe(1);
    expect(waitingOnOwners([gap({ declinedAt: at(-H), declineReason: "PRICE" })], OPTS)).toBe(0);
  });
});

describe("buildNeedsYouRows: owner confirmation (PORTALS 7.7–7.10)", () => {
  const requested = { stage: "REQUESTED" as const, askedAt: at(-6 * H), dueAt: at(-H) };

  it("flags no answer by the deadline, in Now, with Answer for and Call", () => {
    const [r] = buildNeedsYouRows(facts({ gaps: [gap(requested)] }), OPTS);
    expect(r).toMatchObject({
      id: "OWNER_NO_ANSWER:tb1",
      title: "Harbor Line didn't answer",
      detail: "KOS-1051 · Lady Grey · Sat, Nov 14",
      call: "+13055550142",
      action: { do: "answer-for-owner", label: "Answer for Harbor Line", stage: "REQUESTED" },
    });
    expect(needsYouGroup(r, NOW)).toBe("now");
  });

  it("turns a no into Offer another boat, with the reason", () => {
    const [r] = buildNeedsYouRows(
      facts({
        gaps: [gap({ ...requested, declinedAt: at(-H), declineReason: "BOOKED_ELSEWHERE" })],
      }),
      OPTS
    );
    expect(r).toMatchObject({
      id: "OWNER_DECLINED:tb1",
      title: "Harbor Line can't do KOS-1051",
      detail: "Lady Grey · Sat, Nov 14 · Booked elsewhere",
      call: null,
      action: { do: "open", label: "Offer another boat", href: "/admin/trips/t1?offer=tb1" },
    });
  });

  it("puts a no nobody acted on into every admin's Mine after 4 working hours (7.7.6)", () => {
    const declined = (ms: number) =>
      buildNeedsYouRows(
        facts({
          gaps: [
            gap({ ...requested, declinedAt: at(ms), declineReason: "OWNER_USE", assignee: SOFIA }),
          ],
        }),
        OPTS
      );
    // 11 AM: escalates at 3 PM. 7 AM: the clock starts at 9, so 1 PM.
    expect(declined(-H)[0].escalated).toBe(false);
    expect(declined(-5 * H)[0].escalated).toBe(false);
    // Yesterday 9 AM: it went to everyone at 1 PM yesterday.
    const [late] = declined(-27 * H);
    expect(late.escalated).toBe(true);
    expect(forViewer([late], "mine", LUKE.userId).map((r) => r.id)).toEqual(["OWNER_DECLINED:tb1"]);
    expect(forViewer(declined(-H), "mine", LUKE.userId)).toEqual([]);
  });

  it("turns a late yes that found the date taken into Offer another boat", () => {
    const [r] = buildNeedsYouRows(
      facts({ gaps: [gap({ ...requested, dateTakenAt: at(-H / 2) })] }),
      OPTS
    );
    expect(r).toMatchObject({
      id: "OWNER_DATE_TAKEN:tb1",
      title: "Harbor Line said yes too late",
      action: { do: "open", label: "Offer another boat" },
    });
  });

  it("asks to call under 3 hours to go, and on a short-notice ask", () => {
    const [call] = buildNeedsYouRows(
      facts({ gaps: [gap({ stage: "REQUESTED", startsAt: at(2 * H) })] }),
      OPTS
    );
    expect(call).toMatchObject({
      id: "OWNER_CALL:tb1",
      title: "Call Harbor Line now",
      call: "+13055550142",
    });
    const [short] = buildNeedsYouRows(
      facts({
        gaps: [
          gap({ stage: "REQUESTED", startsAt: at(10 * H), askedAt: at(-H), dueAt: at(7 * H) }),
        ],
      }),
      OPTS
    );
    expect(short).toMatchObject({
      id: "OWNER_CALL:tb1",
      title: "Short notice: call Harbor Line",
      action: { do: "answer-for-owner" },
    });
  });

  it("reads 'the owner' for a viewer who doesn't see owners", () => {
    const [r] = buildNeedsYouRows(facts({ gaps: [gap(requested)] }), {
      ...OPTS,
      seesOwners: false,
    });
    expect(r).toMatchObject({
      title: "The owner didn't answer",
      action: { label: "Answer for the owner", ownerName: "the owner" },
    });
  });

  it("asks for every owner's boat quoted without an ask: nothing is pre-approved", () => {
    expect(buildNeedsYouRows(facts({ gaps: [gap({ stage: "QUOTED" })] }), OPTS)).toMatchObject([
      { type: "OWNER_OK", title: "Waiting on Harbor Line's OK" },
    ]);
  });
});

describe("ownerOkDue", () => {
  const owner = { stage: "QUOTED" as const, isHouse: false, startsAt: at(9 * D) };
  const fleet = { stage: "RESERVED" as const, isHouse: true, startsAt: at(30 * H) };

  it("asks an owner's boat from the quote on, until it starts", () => {
    expect(ownerOkDue(owner, NOW)).toBe(true);
    expect(ownerOkDue({ ...owner, stage: "CONFIRMED" }, NOW)).toBe(true);
    expect(ownerOkDue({ ...owner, stage: "REQUESTED" }, NOW)).toBe(false);
    expect(ownerOkDue({ ...owner, stage: "COMPLETED" }, NOW)).toBe(false);
    expect(ownerOkDue({ ...owner, startsAt: at(-H) }, NOW)).toBe(false);
  });

  it("asks a KOS fleet boat once the trip is booked, until it starts", () => {
    expect(ownerOkDue(fleet, NOW)).toBe(true);
    expect(ownerOkDue({ ...fleet, startsAt: at(49 * D) }, NOW)).toBe(true);
    expect(ownerOkDue({ ...fleet, stage: "QUOTED", startsAt: at(H) }, NOW)).toBe(false);
    expect(ownerOkDue({ ...fleet, startsAt: at(-H) }, NOW)).toBe(false);
  });
});

describe("forBroker", () => {
  const BROKER = "u-broker";
  const mine = { userId: BROKER, name: "Ana Broker" };

  const lead = {
    inquiryId: "i1",
    customerName: "Priya Shah",
    createdAt: at(-3 * H),
    replyDueAt: at(21 * H),
    guestCount: null,
    preferredDate: null,
    destination: null,
  };

  it("keeps only the broker's own rows they can act on: replies, nudges, the pay link", () => {
    const rows = buildNeedsYouRows(
      facts({
        leads: [
          { ...lead, assignee: mine },
          { ...lead, inquiryId: "i9", assignee: LUKE },
        ],
        gaps: [gap({ assignee: mine })],
        trips: [
          trip({
            assignee: mine,
            flags: ["HOLD_EXPIRING", "BALANCE_OVERDUE", "OWNER_PAY_DECISION", "DISPUTE_OPEN"],
            holdExpiresAt: at(6 * H),
          }),
        ],
        jobs: [{ runId: "r1", job: "tick", startedAt: at(-H), failedSteps: [] }],
      }),
      OPTS
    );
    const theirs = forBroker(rows, BROKER);
    expect(theirs.map((r) => r.id).sort()).toEqual([
      "BALANCE_OVERDUE:t2",
      "HOLD_EXPIRING:t2",
      "LEAD_REPLY:i1",
    ]);
    expect(theirs.every((r) => BROKER_TYPES.includes(r.type))).toBe(true);
  });

  it("never gives a broker an owner's answer, a captain, a payment or the system", () => {
    const rows = buildNeedsYouRows(
      facts({
        gaps: [
          gap({ assignee: mine }),
          gap({ tripBoatId: "tb2", hasCaptain: false, assignee: mine }),
        ],
        trips: [
          trip({ assignee: mine, flags: ["REFUND_DUE", "PAID_NOT_RESERVED", "IMPORT_CLASH"] }),
        ],
      }),
      OPTS
    );
    // The admin's view has the owner's phone to call.
    expect(rows.find((r) => r.id === "OWNER_OK:tb1")?.call).toBe("+13055550142");
    expect(rows.length).toBeGreaterThan(0);
    expect(forBroker(rows, BROKER)).toEqual([]);
  });
});

describe("waitingForSuperAdmin", () => {
  const rows = buildNeedsYouRows(
    facts({
      trips: [trip({ flags: ["REFUND_DUE", "REFUND_NEEDS_REVIEW", "OWNER_PAY_DECISION"] })],
    }),
    OPTS
  );
  const actions = (may: { refund: boolean; payOut: boolean }) =>
    Object.fromEntries(waitingForSuperAdmin(rows, may).map((r) => [r.type, r.action.do]));

  it("leaves refunds waiting for a super admin, with no button, for anyone who can't refund", () => {
    expect(actions({ refund: false, payOut: false })).toEqual({
      REFUND_DUE: "wait",
      REFUND_NEEDS_REVIEW: "wait",
      OWNER_PAY_DECISION: "open",
    });
  });

  it("changes nothing for a super admin", () => {
    expect(waitingForSuperAdmin(rows, { refund: true, payOut: true })).toEqual(rows);
  });

  it("leaves Release and Approve waiting for a super admin (B37, B39)", () => {
    const pay = buildNeedsYouRows(
      facts({
        releases: [
          {
            tripId: "t4",
            tripRef: "KOS-1042",
            tripBoatId: "tb4",
            boatName: "Kismet",
            endsAt: new Date("2026-11-04T23:00:00Z"),
            timezone: TZ,
            amountCents: 240000,
            owner: { accountId: "o2", name: "Bayview Marine", bankLast4: "4421", approved: true },
          },
        ],
        approvals: [
          {
            ownerAccountId: "o1",
            ownerName: "Harbor Line",
            waiting: ["Bank •••4421"],
            since: at(-H),
          },
        ],
      }),
      OPTS
    );
    const done = (may: { refund: boolean; payOut: boolean }) =>
      Object.fromEntries(waitingForSuperAdmin(pay, may).map((r) => [r.type, r.action.do]));
    expect(done({ refund: true, payOut: false })).toEqual({
      PAY_TO_RELEASE: "wait",
      PAYOUT_APPROVAL: "wait",
    });
    expect(done({ refund: false, payOut: true })).toEqual({
      PAY_TO_RELEASE: "release",
      PAYOUT_APPROVAL: "open",
    });
  });
});

describe("failedJobFacts", () => {
  const since = at(-7 * D);
  const run = {
    id: "r1",
    job: "daily",
    startedAt: at(-2 * H),
    finishedAt: at(-H),
    ok: false,
    result: { steps: { "stripe-reconcile": { error: "Stripe is down" } } },
  };

  it("lists each job whose latest run finished and failed this week, with its failed steps", () => {
    expect(failedJobFacts([run], since)).toEqual([
      { runId: "r1", job: "daily", startedAt: at(-2 * H), failedSteps: ["stripe-reconcile"] },
    ]);
  });

  it("says nothing for a good run, one still going, or one older than the week", () => {
    expect(failedJobFacts([{ ...run, ok: true }], since)).toEqual([]);
    expect(failedJobFacts([{ ...run, finishedAt: null, ok: null }], since)).toEqual([]);
    expect(failedJobFacts([{ ...run, startedAt: at(-8 * D) }], since)).toEqual([]);
  });
});

describe("lateJobFacts and the late row (PORTALS 10.1 row 42)", () => {
  const run = {
    id: "r1",
    job: "owner-payouts",
    startedAt: at(-2 * D - H),
    finishedAt: at(-2 * D),
    ok: true,
    result: {},
  };

  it("flags a job with no run in twice its interval, and only a job with a schedule", () => {
    expect(lateJobFacts([run], NOW)).toEqual([
      { job: "owner-payouts", lastStartedAt: at(-2 * D - H), lateAt: at(-H) },
    ]);
    expect(lateJobFacts([{ ...run, startedAt: at(-D) }], NOW)).toEqual([]);
    expect(lateJobFacts([{ ...run, job: "new-thing" }], NOW)).toEqual([]);
  });

  it("reads as a System row in Now that opens Automations, for admins only", () => {
    const [r] = buildNeedsYouRows(facts({ lateJobs: lateJobFacts([run], NOW) }), OPTS);
    expect(r).toMatchObject({
      id: "JOB_LATE:owner-payouts",
      kind: "system",
      title: "Owner payouts didn't run",
      detail: "Last ran Tue, Nov 3, 11:00 AM · due every day",
      href: "/admin/settings/automations",
      action: { do: "open", label: "Open Automations" },
    });
    expect(needsYouGroup(r, NOW)).toBe("now");
    expect(BROKER_TYPES).not.toContain("JOB_LATE");
  });
});

describe("words", () => {
  it("timeLeft counts down only the last day", () => {
    expect(timeLeft(at(3 * H + 40 * 60_000), NOW)).toBe("3h 40m");
    expect(timeLeft(at(25 * 60_000), NOW)).toBe("25m");
    expect(timeLeft(at(2 * H), NOW)).toBe("2h");
    expect(timeLeft(at(-H), NOW)).toBeNull();
    expect(timeLeft(at(D + 1), NOW)).toBeNull();
  });

  it("ago is compact", () => {
    expect(ago(at(-30_000), NOW)).toBe("1m");
    expect(ago(at(-45 * 60_000), NOW)).toBe("45m");
    expect(ago(at(-26 * H), NOW)).toBe("26h");
    expect(ago(at(-3 * D), NOW)).toBe("3d");
  });

  it("failedStepNames reads a job_run result", () => {
    expect(
      failedStepNames({
        steps: {
          release: { error: "boom" },
          sweep: { ok: true, counts: {} },
          retry: { ok: false, counts: {} },
        },
      })
    ).toEqual(["release", "retry"]);
    expect(failedStepNames(null)).toEqual([]);
    expect(failedStepNames({ skipped: "already_running" })).toEqual([]);
  });
});
