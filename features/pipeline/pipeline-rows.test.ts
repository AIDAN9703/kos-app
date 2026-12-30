import { describe, expect, it } from "vitest";
import type { InquiryRow } from "@/features/inquiries/inquiry.types";
import type { BoardRow } from "@/features/trips/board.types";
import type { TripMoney } from "@/shared/money";
import type { Next } from "./domain/next-move";
import { leadRow, nextBoats, nextCell, pathsFor, tripNextFacts, tripRow } from "./pipeline-rows";
import type { TripNextExtras } from "./queries/pipeline.reads";

const TZ = "America/New_York";
const admin = pathsFor("admin");
const broker = pathsFor("broker");

const board: BoardRow = {
  tripId: "t-1",
  tripRef: "KOS-1042",
  stage: "CONFIRMED",
  customerName: "Maria Alvarez",
  boats: [
    {
      name: "Kismet",
      startsAt: new Date("2026-11-07T15:00:00Z"),
      endsAt: new Date("2026-11-07T19:00:00Z"),
    },
  ],
  regionId: "miami",
  timezone: TZ,
  staffUserId: "u-jane",
  staffName: "Jane Ortiz",
  totalCents: 333_808,
  paidCents: 333_808,
  balanceCents: 0,
  clearingCents: 0,
  paymentStatus: "PAID",
  holdExpiresAt: null,
  dueDate: "2026-10-31",
  attention: ["OWNER_PAY_MISSING", "IMPORT_CLASH"],
  updatedAt: new Date("2026-11-01T00:00:00Z"),
};

const money = {
  totalCents: 333_808,
  paidCents: 333_808,
  balanceCents: 0,
  refundDueCents: 0,
  clearingCents: 0,
  dueDate: "2026-10-31",
  status: "PAID",
  overdue: false,
} as TripMoney;

const extras: TripNextExtras = {
  bookedVia: "STAFF",
  createdAt: new Date("2026-10-25T00:00:00Z"),
  guest: { email: "maria@example.com", phone: null, canText: false },
  boats: [
    {
      tripBoatId: "tb-1",
      boatName: "Kismet",
      startsAt: new Date("2026-11-07T15:00:00Z"),
      removedAt: null,
      ownerName: "Bayview Marine LLC",
      ownerIsHouse: false,
      ownerOk: true,
      hasCaptain: true,
      captainClash: false,
      captainName: "Aaron Weltz",
      ownerPayCents: null,
      askedAt: null,
      dueAt: null,
      declinedAt: null,
      declineReason: null,
      dateTakenAt: null,
    },
    {
      tripBoatId: "tb-0",
      boatName: "Lady Grey",
      startsAt: new Date("2026-11-07T15:00:00Z"),
      removedAt: new Date("2026-11-01T00:00:00Z"),
      ownerName: "Harbor Line",
      ownerIsHouse: false,
      ownerOk: false,
      hasCaptain: false,
      captainClash: false,
      captainName: null,
      ownerPayCents: 50_000,
      askedAt: null,
      dueAt: null,
      declinedAt: null,
      declineReason: null,
      dateTakenAt: null,
    },
  ],
};

describe("tripNextFacts", () => {
  it("keeps the boats still on the trip, the flags the viewer may see, and names one owner's decision", () => {
    const facts = tripNextFacts(board, money, extras, ["IMPORT_CLASH"]);
    expect(facts.flags).toEqual(["IMPORT_CLASH"]);
    expect(facts.boats.map((b) => [b.tripBoatId, b.ownerPayMissing])).toEqual([["tb-1", true]]);
    // Two owners on the trip, the dropped boat's included: no one name.
    expect(facts.decisionOwner).toBeNull();
    const one = tripNextFacts(board, money, { ...extras, boats: [extras.boats[0]] }, []);
    expect(one.decisionOwner).toBe("Bayview");
    expect(one).toMatchObject({
      kind: "trip",
      stage: "CONFIRMED",
      bookedVia: "STAFF",
      guestName: "Maria Alvarez",
    });
  });

  it('a broker reads "the owner" in place of the owner\'s name (5.1)', () => {
    const hidden = tripNextFacts(board, money, { ...extras, boats: [extras.boats[0]] }, [], false);
    expect(hidden.boats[0].ownerName).toBe("the owner");
    expect(hidden.decisionOwner).toBe("the owner");
  });

  it("gives the boats without the money, for a trip whose money isn't worked out yet", () => {
    expect(nextBoats(extras)).toEqual(tripNextFacts(board, money, extras, []).boats);
    expect(nextBoats(extras, false)[0].ownerName).toBe("the owner");
  });
});

describe("nextCell", () => {
  const verb = (
    v: Extract<Next, { kind: "do" }>["verb"],
    boat = false
  ): Extract<Next, { kind: "do" }> => ({
    kind: "do",
    verb: v,
    label: "Label",
    dueAt: null,
    urgent: false,
    boat: boat
      ? { tripBoatId: "tb-1", boatName: "Kismet", ownerName: "Bayview", fleet: false }
      : null,
  });
  const trip = {
    id: "t-1",
    ref: "KOS-1042",
    stage: "QUOTED" as const,
    timezone: TZ,
    startsAt: new Date("2026-11-14T15:00:00Z"),
    guestFirstName: "Maria",
    guest: { email: "maria@example.com", phone: null, canText: false },
    holdHours: 48,
    rights: { canChange: true, canConfirm: true, canRefund: true, seesStripe: true },
  };

  it("Reply opens the lead with its box ready; Build the trip opens the composer", () => {
    expect(nextCell(verb("REPLY"), { href: "/admin/trips/leads/l-1" })).toEqual({
      kind: "link",
      label: "Label",
      href: "/admin/trips/leads/l-1?reply=1",
    });
    expect(
      nextCell(verb("BUILD_TRIP"), { href: "/x", newTripHref: "/admin/trips/new?leadId=l-1" })
    ).toMatchObject({
      href: "/admin/trips/new?leadId=l-1",
    });
  });

  it("Answer for the owner and Assign a captain work in place; the rest open the trip", () => {
    expect(nextCell(verb("ANSWER_FOR_OWNER", true), { href: "/admin/trips/t-1", trip })).toEqual({
      kind: "answer",
      label: "Label",
      target: {
        tripId: "t-1",
        tripBoatId: "tb-1",
        stage: "QUOTED",
        ownerLabel: "Bayview",
        fleet: false,
        detail: "KOS-1042 · Kismet · Sat, Nov 14",
      },
    });
    // Offer another boat opens the trip page with Free boats for the slot (?offer=).
    expect(nextCell(verb("OFFER_ANOTHER_BOAT", true), { href: "/admin/trips/t-1", trip })).toEqual({
      kind: "link",
      label: "Label",
      href: "/admin/trips/t-1?offer=tb-1",
    });
    expect(
      nextCell(verb("ANSWER_FOR_OWNER", true), { href: "/h", trip: { ...trip, startsAt: null } })
    ).toMatchObject({
      target: { detail: "KOS-1042 · Kismet" },
    });
    expect(nextCell(verb("ASSIGN_CAPTAIN", true), { href: "/admin/trips/t-1", trip })).toEqual({
      kind: "captain",
      label: "Label",
      tripId: "t-1",
      tripBoatId: "tb-1",
      boatName: "Kismet",
    });
    expect(nextCell(verb("REVIEW_REFUND"), { href: "/admin/trips/t-1", trip })).toEqual({
      kind: "link",
      label: "Label",
      href: "/admin/trips/t-1",
    });
  });

  it("sends the quote or the balance link at once, by email and by text with consent; with no way to reach them, opens the trip", () => {
    expect(nextCell(verb("SEND_BALANCE_LINK"), { href: "/admin/trips/t-1", trip })).toEqual({
      kind: "send",
      send: "balance",
      label: "Label",
      tripId: "t-1",
      email: true,
      sms: false,
    });
    const texts = { ...trip, guest: { email: null, phone: "+13055550100", canText: true } };
    expect(nextCell(verb("SEND_QUOTE"), { href: "/h", trip: texts })).toMatchObject({
      send: "quote",
      email: false,
      sms: true,
    });
    expect(nextCell(verb("SEND_QUOTE_AGAIN"), { href: "/h", trip })).toMatchObject({
      kind: "send",
      send: "quote",
    });
    const unreachable = { ...trip, guest: { email: null, phone: null, canText: false } };
    expect(
      nextCell(verb("SEND_BALANCE_LINK"), { href: "/admin/trips/t-1", trip: unreachable })
    ).toEqual({
      kind: "link",
      label: "Label",
      href: "/admin/trips/t-1",
    });
  });

  it("Nudge opens the nudge dialog with the guest's contact and the policy's hold", () => {
    expect(
      nextCell({ ...verb("NUDGE"), label: "Nudge Maria" }, { href: "/admin/trips/t-1", trip })
    ).toEqual({
      kind: "nudge",
      label: "Nudge Maria",
      action: {
        do: "nudge",
        label: "Nudge Maria",
        tripId: "t-1",
        guestFirstName: "Maria",
        email: "maria@example.com",
        phone: null,
        canText: false,
        holdHours: 48,
      },
    });
  });

  it("a verb the viewer can't do reads as whose it is, as the trip page's header shows it", () => {
    const broker = {
      ...trip,
      rights: { canChange: true, canConfirm: false, canRefund: false, seesStripe: false },
    };
    expect(
      nextCell({ ...verb("REFUND"), label: "Refund $120.00" }, { href: "/h", trip: broker })
    ).toEqual({
      kind: "chip",
      party: "us",
      label: "Super admin · refund $120.00",
    });
    expect(
      nextCell(
        { ...verb("REVIEW_REFUND"), label: "Review the refund" },
        { href: "/h", trip: broker }
      )
    ).toMatchObject({
      kind: "chip",
      label: "Super admin · review the refund",
    });
    expect(
      nextCell({ ...verb("SEE_DISPUTE"), label: "See the dispute" }, { href: "/h", trip: broker })
    ).toMatchObject({
      kind: "chip",
      label: "KOS team · see the dispute",
    });
    // An admin who isn't a super admin: refunds are still someone else's.
    const admin = { ...trip, rights: { ...trip.rights, canRefund: false } };
    expect(
      nextCell({ ...verb("REFUND"), label: "Refund $120.00" }, { href: "/h", trip: admin })
    ).toMatchObject({ kind: "chip", label: "Super admin · refund $120.00" });
    // A broker's own trip: the sends stay gold, and so does a change while it's a quote.
    expect(nextCell(verb("SEND_BALANCE_LINK"), { href: "/h", trip: broker })).toMatchObject({
      kind: "send",
    });
    expect(nextCell(verb("OFFER_ANOTHER_BOAT", true), { href: "/h", trip: broker })).toMatchObject({
      kind: "link",
      href: "/h?offer=tb-1",
    });
    // The owner's answer and the captain are the team's; so is changing a booked trip.
    expect(
      nextCell(
        { ...verb("ANSWER_FOR_OWNER", true), label: "Answer for the owner" },
        {
          href: "/h",
          trip: broker,
        }
      )
    ).toEqual({ kind: "chip", party: "us", label: "KOS team · answer for the owner" });
    expect(
      nextCell(
        { ...verb("ASSIGN_CAPTAIN", true), label: "Assign a captain" },
        {
          href: "/h",
          trip: broker,
        }
      )
    ).toMatchObject({ kind: "chip", label: "KOS team · assign a captain" });
    const booked = { ...broker, rights: { ...broker.rights, canChange: false } };
    for (const v of ["OFFER_ANOTHER_BOAT", "FIX_CLASH", "PRICE", "MOVE_OR_REFUND"] as const) {
      expect(nextCell(verb(v, true), { href: "/h", trip: booked })).toMatchObject({
        kind: "chip",
        label: "KOS team · label",
      });
    }
  });

  it("chips, Ready and nothing", () => {
    expect(
      nextCell(
        { kind: "wait", party: "owner", label: "Owner · 2d left", dueAt: null },
        { href: "/h" }
      )
    ).toEqual({
      kind: "chip",
      party: "owner",
      label: "Owner · 2d left",
    });
    expect(nextCell({ kind: "ready", label: "Ready" }, { href: "/h" })).toEqual({
      kind: "ready",
      label: "Ready",
    });
    expect(nextCell({ kind: "none" }, { href: "/h" })).toEqual({ kind: "none" });
  });
});

describe("rows", () => {
  const lead = {
    id: "l-1",
    status: "NEW",
    source: "WEBSITE",
    customerName: "Priya Shah",
    customerEmail: "priya@example.com",
    customerPhone: "+13055550100",
    preferredDate: "2026-11-21",
    guestCount: 12,
    boatName: null,
    destination: "sandbar",
    occasion: null,
    budgetCents: 300_000,
    staffUserId: null,
    staffName: null,
    // Mon, Nov 2, 9:40 AM in Miami.
    createdAt: new Date("2026-11-02T14:40:00Z"),
  } as InquiryRow;
  const now = new Date("2026-11-02T18:00:00Z");

  it("a lead: who, what they want, where and when it came in, its Next, who has it", () => {
    const reply: Next = {
      kind: "do",
      verb: "REPLY",
      label: "Reply",
      dueAt: null,
      urgent: false,
      boat: null,
    };
    expect(leadRow(lead, reply, admin, now)).toEqual({
      key: "lead:l-1",
      id: "l-1",
      href: "/admin/trips/leads/l-1",
      guestName: "Priya Shah",
      email: "priya@example.com",
      phone: "+13055550100",
      wants: "Sat, Nov 21",
      wantsDetail: "12 guests · sandbar · Budget $3,000",
      source: "Website",
      receivedDay: "Mon, Nov 2",
      receivedTime: "9:40 AM",
      next: { kind: "link", label: "Reply", href: "/admin/trips/leads/l-1?reply=1" },
      closed: false,
      assigned: null,
      clientBroker: null,
    });
    const build: Next = { ...reply, verb: "BUILD_TRIP", label: "Build the trip" };
    expect(
      leadRow(
        {
          ...lead,
          customerEmail: "guest-1@kos.placeholder",
          staffUserId: "u-1",
          staffName: " ",
        },
        build,
        broker,
        now
      )
    ).toMatchObject({
      href: "/brokers/trips/leads/l-1",
      // A stand-in login address reads as no email.
      email: null,
      next: { kind: "link", label: "Build the trip", href: "/brokers/trips/new?leadId=l-1" },
      // The broker portal never tags a broker; the admin lists add it (pipeline.data).
      assigned: { userId: "u-1", name: "Staff", broker: false },
    });
    // A role that doesn't start trips (Finance) sees whose job it is, not a door that refuses it.
    expect(leadRow(lead, build, admin, now, { startsTrips: false }).next).toEqual({
      kind: "chip",
      party: "us",
      label: "KOS team · build the trip",
    });
    expect(leadRow(lead, reply, admin, now, { startsTrips: false }).next).toEqual({
      kind: "link",
      label: "Reply",
      href: "/admin/trips/leads/l-1?reply=1",
    });
    expect(leadRow({ ...lead, status: "CLOSED" }, { kind: "none" }, admin, now)).toMatchObject({
      closed: true,
      next: { kind: "none", label: "Closed" },
    });
  });

  it("a trip: its number over how it came in, the boat and when, the money, who has it", () => {
    const ready: Next = { kind: "ready", label: "Ready" };
    const v = {
      userId: "u-admin",
      canEdit: true,
      canConfirm: true,
      canRefund: true,
      seesStripe: true,
      holdHours: 48,
    };
    const paidInFull = {
      kind: "payment" as const,
      icon: "dollar" as const,
      tone: "green" as const,
      slash: false,
      label: "Paid in full",
    };
    expect(
      tripRow({ board, money, extras, emblems: [paidInFull] }, ready, admin, 48_808, v)
    ).toMatchObject({
      key: "trip:t-1",
      kind: "trip",
      href: "/admin/trips/t-1",
      ref: "KOS-1042",
      stage: "CONFIRMED",
      source: "Staff",
      emblems: [paidInFull],
      title: "Kismet",
      detail: "Sat, Nov 7 · 10 AM–2 PM",
      next: { kind: "ready", label: "Ready" },
      totalCents: 333_808,
      paid: "PAID",
      kosKeepsCents: 48_808,
      assigned: { userId: "u-jane", name: "Jane Ortiz" },
    });
    const party = { ...board, boats: [...board.boats, board.boats[0]] };
    expect(
      tripRow(
        { board: party, money, extras: { ...extras, bookedVia: "REQUEST" } },
        ready,
        broker,
        null,
        v
      )
    ).toMatchObject({
      href: "/brokers/trips/t-1",
      source: "Request",
      title: "Kismet + 1 more",
      // None given, none shown.
      emblems: [],
    });
    const empty = { ...board, boats: [], staffUserId: null };
    const unpriced = { ...money, totalCents: 0, paidCents: 0 } as TripMoney;
    expect(
      tripRow(
        { board: empty, money: unpriced, extras: { ...extras, bookedVia: "INSTANT_BOOK" } },
        ready,
        admin,
        0,
        v
      )
    ).toMatchObject({
      source: "Instant book",
      title: "No boat yet",
      detail: null,
      totalCents: null,
      paid: null,
      assigned: null,
    });
    // Its money not worked out yet: empty, never $0.
    expect(tripRow({ board, money: null, extras }, ready, admin, null, v)).toMatchObject({
      totalCents: null,
      paid: null,
      kosKeepsCents: null,
    });
    // A broker's own trip: they send the pay link, and change it only until it's booked.
    const step = (verb: "SEND_BALANCE_LINK" | "OFFER_ANOTHER_BOAT"): Next => ({
      kind: "do",
      verb,
      label: "Label",
      dueAt: null,
      urgent: false,
      boat: { tripBoatId: "tb-1", boatName: "Kismet", ownerName: "the owner", fleet: false },
    });
    const outside = {
      userId: "u-b",
      canEdit: false,
      canConfirm: false,
      canRefund: false,
      seesStripe: false,
      holdHours: 48,
    };
    const theirs = { ...board, staffUserId: "u-b" };
    const row = (b: BoardRow, next: Next) =>
      tripRow({ board: b, money, extras }, next, broker, null, outside).next;
    expect(row(theirs, step("SEND_BALANCE_LINK"))).toMatchObject({ kind: "send" });
    expect(row(theirs, step("OFFER_ANOTHER_BOAT"))).toEqual({
      kind: "chip",
      party: "us",
      label: "KOS team · label",
    });
    expect(row({ ...theirs, stage: "QUOTED" }, step("OFFER_ANOTHER_BOAT"))).toMatchObject({
      kind: "link",
      href: "/brokers/trips/t-1?offer=tb-1",
    });
  });
});
