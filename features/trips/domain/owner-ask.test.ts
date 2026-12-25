import { describe, expect, it } from "vitest";
import {
  answerByWords,
  answerWindowHours,
  askSchedule,
  blocksByDefault,
  changedWords,
  declineBlockKind,
  inQuietHours,
  needsOwnerYes,
  ownerAnswerState,
  ownerAskable,
  ownerOnCharter,
  ownerPayLock,
  ownerTextAllowed,
  planOwnerAsk,
  quietHoursEnd,
  textWhen,
} from "./owner-ask";

const MIAMI = "America/New_York";
const HOUR = 3_600_000;
/** A Miami wall-clock time in November (EST, UTC-5). */
const at = (day: number, hour: number, minute = 0) =>
  new Date(Date.UTC(2026, 10, day, hour + 5, minute));

const ask = (now: Date, startsAt: Date, baseHours = 24) =>
  planOwnerAsk({ now, startsAt, timezone: MIAMI, baseHours });

describe("which boats ask (PORTALS 7.1)", () => {
  it("needs every boat's yes, KOS fleet's too, and asks every owner's boat by link", () => {
    expect(ownerAskable({ ownerIsHouse: false })).toBe(true);
    expect(ownerAskable({ ownerIsHouse: true })).toBe(false);
    const boat = { ownerConfirmedAt: null, removedAt: null };
    expect(needsOwnerYes(boat)).toBe(true);
    expect(needsOwnerYes({ ...boat, ownerConfirmedAt: at(1, 9) })).toBe(false);
    expect(needsOwnerYes({ ...boat, removedAt: at(1, 9) })).toBe(false);
  });
});

describe("the answer window (7.4)", () => {
  it("is the setting more than 7 days out, 8 hours from 2 to 7 days, 2 hours inside 48", () => {
    expect(answerWindowHours(8 * 24 * HOUR, 24)).toBe(24);
    expect(answerWindowHours(8 * 24 * HOUR, 36)).toBe(36);
    expect(answerWindowHours(7 * 24 * HOUR, 24)).toBe(8);
    expect(answerWindowHours(48 * HOUR, 24)).toBe(8);
    expect(answerWindowHours(47 * HOUR, 24)).toBe(2);
  });

  it("asks in the afternoon: due in 24 hours, reminded at 12, held 2 hours past the deadline", () => {
    const plan = ask(at(2, 14), at(28, 11));
    expect(plan).toEqual({
      kind: "ASK",
      windowStartsAt: at(2, 14),
      dueAt: at(3, 14),
      remindAt: at(3, 2),
      holdUntil: at(3, 16),
      urgent: false,
    });
  });

  it("uses the 8-hour tier 2 to 7 days out, reminding at 4", () => {
    const plan = ask(at(2, 10), at(5, 11));
    expect(plan).toMatchObject({ kind: "ASK", dueAt: at(2, 18), remindAt: at(2, 14), urgent: false });
  });

  it("never lets the deadline run later than 3 hours before the start", () => {
    // 4 hours out at noon: the 2-hour tier would end at 2 PM, the cap is 1 PM.
    const plan = ask(at(2, 12), at(2, 16));
    expect(plan).toMatchObject({ kind: "ASK", dueAt: at(2, 13), holdUntil: at(2, 15), urgent: false });
  });

  it("sends nothing by link under 3 hours to the start: staff call", () => {
    expect(ask(at(2, 12), at(2, 15))).toEqual({ kind: "CALL" });
    expect(ask(at(2, 12, 30), at(2, 15))).toEqual({ kind: "CALL" });
  });
});

describe("quiet hours (7.4)", () => {
  it("texts owners only from 8 AM to 9 PM on the boat's clock", () => {
    expect(inQuietHours(at(2, 7, 59), MIAMI)).toBe(true);
    expect(inQuietHours(at(2, 8), MIAMI)).toBe(false);
    expect(inQuietHours(at(2, 20, 59), MIAMI)).toBe(false);
    expect(inQuietHours(at(2, 21), MIAMI)).toBe(true);
    expect(quietHoursEnd(at(2, 22), MIAMI)).toEqual(at(3, 8));
    expect(quietHoursEnd(at(3, 6), MIAMI)).toEqual(at(3, 8));
  });

  it("starts an ask made at night at 8 AM: the email goes now, the text and the clock at 8", () => {
    const plan = ask(at(2, 22), at(20, 11));
    expect(plan).toMatchObject({
      kind: "ASK",
      windowStartsAt: at(3, 8),
      dueAt: at(4, 8),
      remindAt: at(3, 20),
      urgent: false,
    });
    expect(ownerTextAllowed(at(2, 22), MIAMI, false)).toBe(false);
    expect(ownerTextAllowed(at(3, 8), MIAMI, false)).toBe(true);
  });

  it("calls it short notice when 8 AM would run past the cap: everything now, due at the cap", () => {
    // The spec's example: a request at 10 PM for a 10 AM trip tomorrow is due at 7 AM.
    const plan = ask(at(2, 22), at(3, 10));
    expect(plan).toMatchObject({ kind: "ASK", windowStartsAt: at(2, 22), dueAt: at(3, 7), urgent: true });
    expect(ownerTextAllowed(at(2, 23), MIAMI, true)).toBe(true);
    // Also when 8 AM is before the cap but the window isn't: 10 PM for a noon trip.
    expect(ask(at(2, 22), at(3, 12))).toMatchObject({ dueAt: at(3, 9), urgent: true });
  });

  it("keeps 8 AM and 9 PM on the boat's clock across daylight saving and in other zones", () => {
    // Spring forward, Sun Mar 8 2026: 10 PM EST Saturday, then 8 AM EDT (UTC-4) Sunday.
    expect(quietHoursEnd(new Date(Date.UTC(2026, 2, 8, 3)), MIAMI)).toEqual(new Date(Date.UTC(2026, 2, 8, 12)));
    expect(inQuietHours(new Date(Date.UTC(2026, 2, 8, 12, 30)), MIAMI)).toBe(false);
    // Fall back, Sun Nov 1 2026: 11 PM EDT Saturday, then 8 AM EST (UTC-5) Sunday.
    expect(quietHoursEnd(new Date(Date.UTC(2026, 10, 1, 3)), MIAMI)).toEqual(new Date(Date.UTC(2026, 10, 1, 13)));
    // 10:30 AM in Miami is 7:30 AM in Los Angeles: a west-coast boat's text waits.
    expect(inQuietHours(at(2, 10, 30), MIAMI)).toBe(false);
    expect(inQuietHours(at(2, 10, 30), "America/Los_Angeles")).toBe(true);
    // A night ask over the spring change still gets its full window from 8 AM EDT.
    const plan = planOwnerAsk({
      now: new Date(Date.UTC(2026, 2, 8, 3)),
      startsAt: new Date(Date.UTC(2026, 2, 20, 15)),
      timezone: MIAMI,
      baseHours: 24,
    });
    expect(plan).toMatchObject({
      kind: "ASK",
      windowStartsAt: new Date(Date.UTC(2026, 2, 8, 12)),
      dueAt: new Date(Date.UTC(2026, 2, 9, 12)),
      urgent: false,
    });
  });

  it("works the schedule out again from what's stored, for the job", () => {
    const night = ask(at(2, 22), at(20, 11));
    if (night.kind !== "ASK") throw new Error("expected an ask");
    expect(askSchedule({ askedAt: at(2, 22), dueAt: night.dueAt, startsAt: at(20, 11), timezone: MIAMI })).toEqual({
      windowStartsAt: at(3, 8),
      remindAt: night.remindAt,
      urgent: false,
    });
    const urgent = askSchedule({ askedAt: at(2, 22), dueAt: at(3, 7), startsAt: at(3, 10), timezone: MIAMI });
    expect(urgent).toEqual({ windowStartsAt: at(2, 22), remindAt: at(3, 2, 30), urgent: true });
    // A deadline stored under another setting keeps its own halfway point.
    expect(
      askSchedule({ askedAt: at(2, 14), dueAt: at(4, 14), startsAt: at(28, 11), timezone: MIAMI }).remindAt
    ).toEqual(at(3, 14));
  });
});

describe("where an answer stands", () => {
  const none = { ownerAnswerDueAt: null, ownerConfirmedAt: null, ownerDeclinedAt: null };
  it("reads not asked, waiting, late, yes or no", () => {
    expect(ownerAnswerState(none, at(2, 9))).toBe("NOT_ASKED");
    expect(ownerAnswerState({ ...none, ownerAnswerDueAt: at(2, 10) }, at(2, 9))).toBe("WAITING");
    expect(ownerAnswerState({ ...none, ownerAnswerDueAt: at(2, 10) }, at(2, 10))).toBe("LATE");
    expect(ownerAnswerState({ ...none, ownerConfirmedAt: at(2, 9) }, at(2, 9))).toBe("YES");
    expect(ownerAnswerState({ ...none, ownerDeclinedAt: at(2, 9) }, at(2, 9))).toBe("NO");
  });
});

describe("paying before the owner answers (B36)", () => {
  const waiting = { ownerDeclinedAt: null, removedAt: null };
  const no = { ownerDeclinedAt: at(2, 9), removedAt: null };
  it("lets the guest pay while the owner hasn't answered", () => {
    expect(ownerPayLock([waiting], 0)).toBeNull();
  });

  it("holds the first payment once an owner said no, unless that boat left the trip", () => {
    expect(ownerPayLock([waiting, no], 0)).toBe(
      "The boat can't make this date. We're finding you options."
    );
    expect(ownerPayLock([{ ...no, removedAt: at(2, 10) }], 0)).toBeNull();
  });

  it("never locks a booked trip's balance", () => {
    expect(ownerPayLock([no], 50_000)).toBeNull();
  });
});

describe("a no (7.7)", () => {
  it("blocks the slot for the first three reasons, ticked by default", () => {
    expect(declineBlockKind("BOOKED_ELSEWHERE")).toBe("BLOCK");
    expect(declineBlockKind("OWNER_USE")).toBe("OWNER_USE");
    expect(declineBlockKind("MAINTENANCE")).toBe("MAINTENANCE");
    expect(declineBlockKind("PRICE")).toBeNull();
    expect(blocksByDefault("BOOKED_ELSEWHERE")).toBe(true);
    expect(blocksByDefault("OTHER")).toBe(false);
  });
});

describe("the words", () => {
  it("says the time short, the deadline and what changed", () => {
    expect(textWhen(at(28, 11), at(28, 15), MIAMI)).toBe("Sat Nov 28, 11 AM–3 PM");
    expect(textWhen(at(28, 11, 30), at(28, 15), MIAMI)).toBe("Sat Nov 28, 11:30 AM–3 PM");
    expect(answerByWords(at(27, 14, 15), MIAMI)).toBe("Fri 2:15 PM EST");
    expect(
      changedWords({ startsAt: at(7, 10), endsAt: at(7, 14) }, { startsAt: at(7, 13), endsAt: at(7, 17) }, MIAMI)
    ).toBe("was Sat Nov 7, 10 AM–2 PM EST, now Sat Nov 7, 1 PM–5 PM EST");
    expect(changedWords({ startsAt: at(7, 10), endsAt: at(7, 14) }, { startsAt: at(7, 10), endsAt: at(7, 14) }, MIAMI)).toBeNull();
  });
});

describe("the words, away from the team's clock", () => {
  it("always tells an owner whose clock a deadline is on", () => {
    // 2:15 PM in Miami is 9:15 PM in Athens.
    expect(answerByWords(at(27, 14, 15), "Europe/Athens")).toBe("Fri 9:15 PM Athens time");
    expect(answerByWords(at(27, 14, 15), "America/Santo_Domingo")).toBe("Fri 3:15 PM AST");
  });

  it("names the zone of a short time when the boat's clock isn't the team's, or when asked", () => {
    expect(textWhen(at(28, 11), at(28, 15), "America/Chicago")).toBe("Sat Nov 28, 10 AM–2 PM CST");
    expect(textWhen(at(28, 11), at(28, 15), "America/Nassau")).toBe("Sat Nov 28, 11 AM–3 PM");
    expect(textWhen(at(28, 11), at(28, 15), MIAMI, { zone: true })).toBe("Sat Nov 28, 11 AM–3 PM EST");
  });
});

describe("when the owner is part of a charter (A2)", () => {
  const base = { ownerAskedAt: null, ownerAnsweredVia: null } as const;
  it("is once they're asked or answered, or it's booked or cancelled", () => {
    expect(ownerOnCharter({ ...base, stage: "QUOTED" })).toBe(false);
    expect(ownerOnCharter({ ...base, stage: "REQUESTED" })).toBe(false);
    expect(ownerOnCharter({ ...base, stage: "LOST" })).toBe(false);
    expect(ownerOnCharter({ ...base, stage: "QUOTED", ownerAskedAt: new Date() })).toBe(true);
    expect(ownerOnCharter({ ...base, stage: "REQUESTED", ownerAnsweredVia: "AUTO" })).toBe(true);
    for (const stage of ["RESERVED", "CONFIRMED", "COMPLETED", "CANCELLED"] as const) {
      expect(ownerOnCharter({ ...base, stage })).toBe(true);
    }
  });
});
