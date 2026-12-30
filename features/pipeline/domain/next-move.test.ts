import { describe, expect, it } from "vitest";
import {
  awaitsOwnerOk,
  compareByNext,
  nextFor,
  payByWords,
  timeLeftWords,
  waitsOn,
  type Next,
  type NextOptions,
  type TripBoatNextFacts,
  type TripNextFacts,
} from "./next-move";

const TZ = "America/New_York";
/** Thu Nov 5, 2026, 10:00 AM in Miami (PORTALS 9's mock "today"). */
const now = new Date("2026-11-05T15:00:00Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const admin: NextOptions = { now, notConfirmedAlertHours: 48, balanceReminderDays: 3, seesOwnerPay: true };
const broker: NextOptions = { ...admin, seesOwnerPay: false };

function boat(over: Partial<TripBoatNextFacts> = {}): TripBoatNextFacts {
  return {
    tripBoatId: "tb-1",
    boatName: "Kismet",
    // Sat Nov 14, 10:00 AM: the owner's OK is due Thu Nov 12, 10:00 AM.
    startsAt: new Date("2026-11-14T15:00:00Z"),
    ownerName: "Bayview Marine LLC",
    ownerIsHouse: false,
    ownerOk: true,
    hasCaptain: true,
    captainClash: false,
    ownerPayMissing: false,
    askedAt: null,
    dueAt: null,
    declinedAt: null,
    declineReason: null,
    dateTakenAt: null,
    ...over,
  };
}

function trip(over: Partial<TripNextFacts> = {}): TripNextFacts {
  return {
    kind: "trip",
    stage: "CONFIRMED",
    bookedVia: "STAFF",
    createdAt: new Date(now.getTime() - 3 * DAY),
    guestName: "Maria Alvarez",
    timezone: TZ,
    totalCents: 333_808,
    balanceCents: 0,
    refundDueCents: 0,
    clearingCents: 0,
    dueDate: "2026-11-07",
    holdExpiresAt: null,
    flags: [],
    boats: [boat()],
    decisionOwner: null,
    ...over,
  };
}

const lead = (over: Partial<{ status: "NEW" | "REPLIED" | "CONVERTED" | "CLOSED"; firstRepliedAt: Date | null }> = {}) => ({
  kind: "lead" as const,
  status: "NEW" as const,
  firstRepliedAt: null,
  createdAt: new Date(now.getTime() - 3 * HOUR),
  ...over,
});

describe("nextFor: a lead", () => {
  it("is Reply until someone answers, due when the reply promise runs out", () => {
    expect(nextFor(lead(), admin)).toEqual({
      kind: "do",
      verb: "REPLY",
      label: "Reply",
      dueAt: new Date(now.getTime() + 21 * HOUR),
      urgent: false,
      boat: null,
    });
  });

  it("is Build the trip once answered, and nothing once closed or converted", () => {
    expect(nextFor(lead({ status: "REPLIED", firstRepliedAt: now }), admin)).toMatchObject({ verb: "BUILD_TRIP" });
    // Logged by staff as already answered: New with a reply.
    expect(nextFor(lead({ firstRepliedAt: now }), admin)).toMatchObject({ verb: "BUILD_TRIP", label: "Build the trip" });
    expect(nextFor(lead({ status: "CLOSED" }), admin)).toEqual({ kind: "none" });
    expect(nextFor(lead({ status: "CONVERTED" }), admin)).toEqual({ kind: "none" });
  });
});

describe("nextFor: trouble comes first, whatever the stage", () => {
  it("refund due, paid but not reserved, a dispute, money on a closed trip, overdue, a calendar clash", () => {
    expect(nextFor(trip({ flags: ["REFUND_DUE", "BALANCE_OVERDUE"], refundDueCents: 1234 }), admin)).toMatchObject({
      verb: "REFUND",
      label: "Refund $12.34",
      urgent: true,
    });
    expect(nextFor(trip({ stage: "QUOTED", flags: ["PAID_NOT_RESERVED"] }), admin)).toMatchObject({
      verb: "MOVE_OR_REFUND",
      label: "Move or refund",
      urgent: true,
    });
    expect(nextFor(trip({ flags: ["DISPUTE_OPEN"] }), admin)).toMatchObject({ verb: "SEE_DISPUTE", urgent: true });
    expect(nextFor(trip({ stage: "LOST", flags: ["PAYMENT_ON_CLOSED_TRIP"] }), admin)).toMatchObject({
      verb: "REFUND",
      label: "Refund or reopen",
    });
    expect(nextFor(trip({ flags: ["BALANCE_OVERDUE"], balanceCents: 166_904, dueDate: "2026-10-31" }), admin)).toEqual({
      kind: "do",
      verb: "SEND_BALANCE_LINK",
      label: "Send Maria the pay link",
      // Midnight Oct 31 in Miami (EDT).
      dueAt: new Date("2026-10-31T04:00:00Z"),
      urgent: true,
      boat: null,
    });
    expect(nextFor(trip({ flags: ["BALANCE_OVERDUE"], dueDate: null }), admin)).toMatchObject({ dueAt: null });
    // A bank payment covers part of it: the send would be refused, so it isn't the next step.
    expect(
      nextFor(
        trip({
          flags: ["BALANCE_OVERDUE"],
          balanceCents: 104_000,
          clearingCents: 50_000,
          dueDate: "2026-10-31",
        }),
        admin
      )
    ).toEqual({
      kind: "wait",
      party: "guest",
      label: "Guest · payment clearing",
      // The rest is still overdue: the chip keeps the due date, and the trip sorts by it.
      dueAt: new Date("2026-10-31T04:00:00Z"),
    });
    // The same after the trip: a Completed trip says it too, never nothing.
    expect(
      nextFor(
        trip({
          stage: "COMPLETED",
          flags: ["BALANCE_OVERDUE"],
          balanceCents: 104_000,
          clearingCents: 50_000,
          dueDate: "2026-10-31",
        }),
        admin
      )
    ).toMatchObject({ kind: "wait", party: "guest", label: "Guest · payment clearing" });
    expect(nextFor(trip({ flags: ["IMPORT_CLASH"] }), admin)).toMatchObject({ verb: "FIX_CLASH", urgent: true });
    expect(nextFor(trip({ flags: ["REFUND_NEEDS_REVIEW"] }), admin)).toMatchObject({
      verb: "REVIEW_REFUND",
      urgent: false,
    });
  });

  it("owner pay waiting on a decision is an admin's, named when it's one owner", () => {
    const cancelled = trip({ stage: "CANCELLED", flags: ["OWNER_PAY_DECISION"] });
    expect(nextFor({ ...cancelled, decisionOwner: "Bayview" }, admin)).toMatchObject({
      verb: "DECIDE_OWNER_PAY",
      label: "Decide Bayview's pay",
    });
    expect(nextFor(cancelled, admin)).toMatchObject({ label: "Decide the owner's pay" });
    // A broker never sees owner pay: nothing left for them on a cancelled trip.
    expect(nextFor(cancelled, broker)).toEqual({ kind: "none" });
  });
});

describe("nextFor: Requested", () => {
  const requested = trip({ stage: "REQUESTED", balanceCents: 333_808, dueDate: null });

  it("prices, sets owner pay, then sends the quote; a guest's request carries the reply promise", () => {
    const unpriced = { ...requested, totalCents: 0, bookedVia: "REQUEST" as const };
    expect(nextFor(unpriced, admin)).toMatchObject({
      verb: "PRICE",
      label: "Price the trip",
      dueAt: new Date(requested.createdAt.getTime() + 24 * HOUR),
    });
    expect(nextFor({ ...unpriced, bookedVia: "STAFF" }, admin)).toMatchObject({ verb: "PRICE", dueAt: null });
    const noPay = { ...requested, boats: [boat({ ownerPayMissing: true })] };
    expect(nextFor(noPay, admin)).toMatchObject({ verb: "SET_OWNER_PAY", label: "Set the owner pay" });
    expect(nextFor(noPay, broker)).toEqual({ kind: "wait", party: "us", label: "Ask an admin for owner pay", dueAt: null });
    expect(nextFor(requested, admin)).toMatchObject({ verb: "SEND_QUOTE", label: "Send the quote" });
  });
});

describe("nextFor: Quoted", () => {
  const quoted = trip({ stage: "QUOTED", balanceCents: 333_808 });

  it("waits on the owner until their OK is due, then staff answer for them", () => {
    expect(nextFor({ ...quoted, boats: [boat({ ownerOk: false })] }, admin)).toEqual({
      kind: "wait",
      party: "owner",
      label: "Owner · 7d left",
      dueAt: new Date("2026-11-12T15:00:00Z"),
    });
    const soon = boat({ ownerOk: false, startsAt: new Date("2026-11-08T06:00:00Z") });
    expect(nextFor({ ...quoted, boats: [soon] }, admin)).toMatchObject({ label: "Owner · 15h left" });
    const late = boat({ ownerOk: false, startsAt: new Date("2026-11-07T15:00:00Z") });
    expect(nextFor({ ...quoted, boats: [late] }, admin)).toEqual({
      kind: "do",
      verb: "ANSWER_FOR_OWNER",
      label: "Answer for Bayview",
      dueAt: new Date("2026-11-05T15:00:00Z"),
      urgent: false,
      boat: { tripBoatId: "tb-1", boatName: "Kismet", ownerName: "Bayview", fleet: false },
    });
  });

  it("then the guest has the ball while the hold lasts; a lapsed hold is ours to send again", () => {
    const hold = (iso: string | null) => ({ ...quoted, holdExpiresAt: iso ? new Date(iso) : null });
    // 9 PM tonight in Miami.
    expect(nextFor(hold("2026-11-06T02:00:00Z"), admin)).toEqual({
      kind: "wait",
      party: "guest",
      label: "Guest · pay by 9 PM",
      dueAt: new Date("2026-11-06T02:00:00Z"),
    });
    expect(nextFor(hold("2026-11-07T02:30:00Z"), admin)).toMatchObject({ label: "Guest · pay by Fri 9:30 PM" });
    expect(nextFor(hold("2026-11-20T17:00:00Z"), admin)).toMatchObject({ label: "Guest · pay by Nov 20" });
    expect(nextFor(hold("2026-11-05T14:00:00Z"), admin)).toMatchObject({
      verb: "SEND_QUOTE_AGAIN",
      label: "Send the quote again",
      dueAt: new Date("2026-11-05T14:00:00Z"),
    });
    expect(nextFor(hold(null), admin)).toMatchObject({ verb: "SEND_QUOTE_AGAIN", dueAt: null });
    expect(nextFor({ ...hold("2026-11-06T02:00:00Z"), clearingCents: 100 }, admin)).toEqual({
      kind: "wait",
      party: "guest",
      label: "Guest · payment clearing",
      dueAt: null,
    });
  });

  it("nudges the guest in the hold's last 12 hours (HOLD_EXPIRING), once the owner said yes", () => {
    const ending = { ...quoted, holdExpiresAt: new Date("2026-11-06T02:00:00Z"), flags: ["HOLD_EXPIRING" as const] };
    expect(nextFor(ending, admin)).toEqual({
      kind: "do",
      verb: "NUDGE",
      label: "Nudge Maria",
      dueAt: new Date("2026-11-06T02:00:00Z"),
      urgent: false,
      boat: null,
    });
    // The owner hasn't said yes and it's due: answering for them comes first.
    const due = boat({ ownerOk: false, startsAt: new Date("2026-11-06T15:00:00Z") });
    expect(nextFor({ ...ending, boats: [due] }, admin)).toMatchObject({ verb: "ANSWER_FOR_OWNER" });
  });

  it("needs a price and owner pay first; a KOS fleet boat doesn't wait on an owner before it's booked", () => {
    expect(nextFor({ ...quoted, totalCents: 0 }, admin)).toMatchObject({ verb: "PRICE" });
    expect(nextFor({ ...quoted, boats: [boat({ ownerOk: false, ownerPayMissing: true })] }, admin)).toMatchObject({
      verb: "SET_OWNER_PAY",
    });
    const fleet = boat({ ownerOk: false, ownerIsHouse: true, ownerName: "KOS fleet", startsAt: new Date("2026-11-06T15:00:00Z") });
    expect(nextFor({ ...quoted, boats: [fleet], holdExpiresAt: new Date("2026-11-06T02:00:00Z") }, admin)).toMatchObject({
      kind: "wait",
      party: "guest",
    });
  });
});

describe("nextFor: Booked", () => {
  it("asks for another captain when theirs is on another trip then, never Ready", () => {
    const clash = trip({ stage: "RESERVED", boats: [boat({ captainClash: true })] });
    expect(nextFor(clash, admin)).toMatchObject({
      verb: "ASSIGN_CAPTAIN",
      label: "Change the captain",
      boat: { tripBoatId: "tb-1" },
    });
  });

  it("chases the owner's OK, then owner pay, then a captain, then what the guest owes, then Ready", () => {
    const gaps = trip({ boats: [boat({ ownerOk: false, hasCaptain: false, ownerPayMissing: true })] });
    expect(nextFor(gaps, admin)).toMatchObject({ kind: "wait", party: "owner" });
    expect(nextFor({ ...gaps, boats: [boat({ hasCaptain: false, ownerPayMissing: true })] }, admin)).toMatchObject({
      verb: "SET_OWNER_PAY",
    });
    expect(nextFor({ ...gaps, boats: [boat({ hasCaptain: false })] }, admin)).toEqual({
      kind: "do",
      verb: "ASSIGN_CAPTAIN",
      label: "Assign a captain",
      dueAt: new Date("2026-11-13T15:00:00Z"),
      urgent: false,
      boat: { tripBoatId: "tb-1", boatName: "Kismet", ownerName: "Bayview", fleet: false },
    });
    expect(nextFor(trip({ balanceCents: 166_904, dueDate: "2026-11-14" }), admin)).toEqual({
      kind: "wait",
      party: "guest",
      label: "Guest · balance due Nov 14",
      dueAt: new Date("2026-11-14T05:00:00Z"),
    });
    expect(nextFor(trip({ balanceCents: 100, dueDate: null }), admin)).toMatchObject({ label: "Guest · balance to pay" });
    // Inside the reminder window, and on the day itself, the reminder emails go by themselves: the guest's move.
    expect(nextFor(trip({ balanceCents: 166_904, dueDate: "2026-11-08" }), admin)).toEqual({
      kind: "wait",
      party: "guest",
      label: "Guest · balance due Nov 8",
      dueAt: new Date("2026-11-08T05:00:00Z"),
    });
    expect(nextFor(trip({ balanceCents: 166_904, dueDate: "2026-11-05" }), admin)).toMatchObject({
      kind: "wait",
      label: "Guest · balance due Nov 5",
    });
    // Once it's passed, the link is ours to send (9.3), even without the overdue flag (pay later, a broker).
    expect(nextFor(trip({ balanceCents: 166_904, dueDate: "2026-11-04" }), admin)).toEqual({
      kind: "do",
      verb: "SEND_BALANCE_LINK",
      label: "Send Maria the pay link",
      // Midnight Nov 4 in Miami (EST, after the clocks went back).
      dueAt: new Date("2026-11-04T05:00:00Z"),
      urgent: false,
      boat: null,
    });
    // Covered in full: nothing is late, so the chip carries no date to sort by.
    expect(nextFor(trip({ clearingCents: 100, balanceCents: 100 }), admin)).toEqual({
      kind: "wait",
      party: "guest",
      label: "Guest · payment clearing",
      dueAt: null,
    });
    expect(nextFor(trip(), admin)).toEqual({ kind: "ready", label: "Ready" });
  });

  it("records a KOS fleet boat's OK once booked, however far off, and leaves a boat that already left", () => {
    const fleet = boat({ ownerOk: false, ownerIsHouse: true, ownerName: "KOS fleet", startsAt: new Date("2026-11-06T15:00:00Z") });
    expect(nextFor(trip({ stage: "RESERVED", boats: [fleet] }), admin)).toMatchObject({
      verb: "ANSWER_FOR_OWNER",
      label: "Record the owner's OK",
      boat: { fleet: true },
    });
    const later = { ...fleet, startsAt: new Date("2026-12-06T15:00:00Z") };
    expect(nextFor(trip({ stage: "RESERVED", boats: [later] }), admin)).toMatchObject({
      verb: "ANSWER_FOR_OWNER",
      label: "Record the owner's OK",
    });
    const sailed = boat({ ownerOk: false, hasCaptain: false, startsAt: new Date(now.getTime() - HOUR) });
    expect(nextFor(trip({ boats: [sailed] }), admin)).toEqual({ kind: "ready", label: "Ready" });
  });
});

describe("nextFor: Done and Closed", () => {
  it("a completed trip may still need owner pay set; lost and cancelled have nothing", () => {
    const done = trip({ stage: "COMPLETED", boats: [boat({ ownerPayMissing: true })] });
    expect(nextFor(done, admin)).toMatchObject({ verb: "SET_OWNER_PAY" });
    expect(nextFor(done, broker)).toMatchObject({ kind: "wait", party: "us" });
    expect(nextFor(trip({ stage: "COMPLETED" }), admin)).toEqual({ kind: "none" });
    expect(nextFor(trip({ stage: "LOST" }), admin)).toEqual({ kind: "none" });
    expect(nextFor(trip({ stage: "CANCELLED" }), admin)).toEqual({ kind: "none" });
  });
});

describe("waitsOn (the Waiting-on filter)", () => {
  const verb = (v: "REPLY" | "ANSWER_FOR_OWNER", fleet = false): Next => ({
    kind: "do",
    verb: v,
    label: "x",
    dueAt: null,
    urgent: false,
    boat: v === "ANSWER_FOR_OWNER" ? { tripBoatId: "tb", boatName: "b", ownerName: "o", fleet } : null,
  });

  it("Us is every gold verb; Owner and Guest are their countdowns; an owner past due is still Owner", () => {
    expect(waitsOn(verb("REPLY"), "us")).toBe(true);
    expect(waitsOn(verb("REPLY"), "owner")).toBe(false);
    expect(waitsOn(verb("ANSWER_FOR_OWNER"), "owner")).toBe(true);
    expect(waitsOn(verb("ANSWER_FOR_OWNER"), "us")).toBe(true);
    expect(waitsOn(verb("ANSWER_FOR_OWNER", true), "owner")).toBe(false);
    const owner: Next = { kind: "wait", party: "owner", label: "Owner · 2d left", dueAt: null };
    const guest: Next = { kind: "wait", party: "guest", label: "Guest · pay by 9 PM", dueAt: null };
    const admins: Next = { kind: "wait", party: "us", label: "Ask an admin for owner pay", dueAt: null };
    expect([owner, guest, admins].map((n) => waitsOn(n, "owner"))).toEqual([true, false, false]);
    expect([owner, guest, admins].map((n) => waitsOn(n, "guest"))).toEqual([false, true, false]);
    expect([owner, guest, admins].map((n) => waitsOn(n, "us"))).toEqual([false, false, true]);
    for (const party of ["us", "owner", "guest"] as const) {
      expect(waitsOn({ kind: "ready", label: "Ready" }, party)).toBe(false);
      expect(waitsOn({ kind: "none" }, party)).toBe(false);
    }
  });
});

describe("awaitsOwnerOk (the Waiting-on Owner filter, as Today counts)", () => {
  it("is any owner's boat without its OK, whatever the Next says; never KOS fleet", () => {
    const waiting = trip({ boats: [boat({ ownerOk: false })], flags: ["REFUND_DUE"], refundDueCents: 100 });
    expect(nextFor(waiting, admin)).toMatchObject({ verb: "REFUND" });
    expect(awaitsOwnerOk(waiting, admin)).toBe(true);
    expect(awaitsOwnerOk(trip(), admin)).toBe(false);
    const fleet = boat({ ownerOk: false, ownerIsHouse: true, startsAt: new Date(now.getTime() + 2 * HOUR) });
    expect(awaitsOwnerOk(trip({ boats: [fleet] }), admin)).toBe(false);
    expect(awaitsOwnerOk(trip({ stage: "CANCELLED", boats: [boat({ ownerOk: false })] }), admin)).toBe(false);
  });
});

describe("compareByNext (the Open lanes' order)", () => {
  const at = (h: number) => new Date(now.getTime() + h * HOUR);
  const item = (name: string, next: Next, firstDate: Date | null = null, createdAt = now) => ({
    name,
    next,
    firstDate,
    createdAt,
  });
  const due = (h: number | null, urgent = false): Next => ({
    kind: "do",
    verb: "REPLY",
    label: "x",
    dueAt: h === null ? null : at(h),
    urgent,
    boat: null,
  });

  it("urgent trouble first, then the soonest deadline (overdue first), then the nearest trip, then the newest", () => {
    const rows = [
      item("ready later", { kind: "ready", label: "Ready" }, at(200)),
      item("ready sooner", { kind: "ready", label: "Ready" }, at(50)),
      item("due in 5h", due(5)),
      item("guest wait 2h", { kind: "wait", party: "guest", label: "g", dueAt: at(2) }),
      item("overdue", due(-3)),
      item("urgent", due(null, true)),
      item("no date, old", due(null), null, at(-48)),
      item("no date, new", due(null), null, at(-1)),
    ];
    expect([...rows].sort(compareByNext).map((r) => r.name)).toEqual([
      "urgent",
      "overdue",
      "guest wait 2h",
      "due in 5h",
      "ready sooner",
      "ready later",
      "no date, new",
      "no date, old",
    ]);
  });
});

describe("the words", () => {
  it("time left, compact", () => {
    expect(timeLeftWords(new Date(now.getTime() - 1), now)).toBe("overdue");
    expect(timeLeftWords(new Date(now.getTime() + 45 * 60_000), now)).toBe("45m left");
    expect(timeLeftWords(new Date(now.getTime() + 20_000), now)).toBe("1m left");
    expect(timeLeftWords(new Date(now.getTime() + 18 * HOUR), now)).toBe("18h left");
    expect(timeLeftWords(new Date(now.getTime() + 5 * DAY), now)).toBe("5d left");
    expect(timeLeftWords(new Date("2026-11-28T15:00:00Z"), now)).toBe("by Nov 28");
  });

  it("when the guest should pay by (the hold's end), on the team's clock", () => {
    expect(payByWords(new Date("2026-11-05T21:00:00Z"), now, TZ)).toBe("pay by 4 PM");
    // The boat is on another clock: still Miami's hour, and it says so.
    expect(payByWords(new Date("2026-11-06T02:00:00Z"), now, "America/Chicago")).toBe("pay by 9 PM EST");
    expect(payByWords(new Date("2026-11-05T19:00:00Z"), now, "Europe/Athens")).toBe("pay by 2 PM EST");
    // Already Friday in Athens, still today in Miami.
    expect(payByWords(new Date("2026-11-06T02:00:00Z"), now, "Europe/Athens")).toBe("pay by 9 PM EST");
    expect(payByWords(new Date("2026-11-07T02:30:00Z"), now, "Europe/Athens")).toBe("pay by Fri 9:30 PM EST");
    expect(payByWords(new Date("2026-11-20T23:00:00Z"), now, "Europe/Athens")).toBe("pay by Nov 20");
    expect(payByWords(new Date("2026-11-06T02:00:00Z"), now, "America/Nassau")).toBe("pay by 9 PM");
    expect(payByWords(new Date("2026-11-07T02:30:00Z"), now, TZ)).toBe("pay by Fri 9:30 PM");
    expect(payByWords(new Date("2026-11-20T17:00:00Z"), now, TZ)).toBe("pay by Nov 20");
  });
});

describe("nextFor: owner confirmation (PORTALS 7.2, 7.10)", () => {
  const requested = trip({ stage: "REQUESTED", balanceCents: 333_808, dueDate: null });
  const unasked = boat({ ownerOk: false });

  it("sends a Requested trip on an owner's boat as Ask {owner} and send", () => {
    expect(nextFor({ ...requested, boats: [unasked] }, admin)).toMatchObject({
      kind: "do",
      verb: "ASK_AND_SEND",
      label: "Ask Bayview and send",
    });
    // A KOS fleet boat (nobody to ask by link), or the OK already in hand: Send the quote.
    expect(nextFor({ ...requested, boats: [boat({ ownerOk: false, ownerIsHouse: true })] }, admin)).toMatchObject({
      verb: "SEND_QUOTE",
    });
    expect(nextFor({ ...requested, boats: [boat()] }, admin)).toMatchObject({ verb: "SEND_QUOTE" });
    const two = [unasked, boat({ tripBoatId: "tb-2", ownerOk: false, ownerName: "Harbor Line" })];
    expect(nextFor({ ...requested, boats: two }, admin)).toMatchObject({ label: "Ask the owners and send" });
  });

  it("waits on the owner while the clock runs, then answers for them", () => {
    const asked = boat({ ownerOk: false, askedAt: new Date(now.getTime() - HOUR), dueAt: new Date(now.getTime() + 18 * HOUR) });
    const waiting = nextFor({ ...requested, boats: [asked] }, admin);
    expect(waiting).toEqual({ kind: "wait", party: "owner", label: "Owner · 18h left", dueAt: asked.dueAt });
    expect(waitsOn(waiting, "owner")).toBe(true);
    expect(awaitsOwnerOk({ ...requested, boats: [asked] }, admin)).toBe(true);
    const late = { ...asked, dueAt: new Date(now.getTime() - HOUR) };
    expect(nextFor({ ...requested, boats: [late] }, admin)).toMatchObject({
      kind: "do",
      verb: "ANSWER_FOR_OWNER",
      label: "Answer for Bayview",
    });
  });

  it("offers another boat after a no, urgently once booked", () => {
    const no = boat({ ownerOk: false, askedAt: new Date(now.getTime() - DAY), declinedAt: new Date(now.getTime() - HOUR), declineReason: "PRICE" });
    expect(nextFor({ ...requested, boats: [no] }, admin)).toMatchObject({
      verb: "OFFER_ANOTHER_BOAT",
      label: "Offer another boat",
      urgent: false,
      boat: { tripBoatId: "tb-1" },
    });
    expect(nextFor(trip({ stage: "RESERVED", boats: [no] }), admin)).toMatchObject({
      verb: "OFFER_ANOTHER_BOAT",
      urgent: true,
    });
    expect(awaitsOwnerOk({ ...requested, boats: [no] }, admin)).toBe(false);
  });
});
