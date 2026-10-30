import { describe, expect, it } from "vitest";
import {
  agoWords,
  answersForOwner,
  awaitsOwner,
  canAskAgain,
  declineWords,
  needsAnotherBoat,
  ownerJob,
  ownerLineWords,
  type OwnerJobFacts,
  type OwnerLineFacts,
} from "./owner-job";

const MIAMI = "America/New_York";
const HOUR = 3_600_000;
/** A Miami wall-clock time in November (EST, UTC-5). */
const at = (day: number, hour: number, minute = 0) =>
  new Date(Date.UTC(2026, 10, day, hour + 5, minute));

/** Thu Nov 26, 2:00 PM. */
const now = at(26, 14);

function boat(over: Partial<OwnerJobFacts> = {}): OwnerJobFacts {
  return {
    stage: "REQUESTED",
    ownerIsHouse: false,
    ownerApproval: "ASK",
    // Sat Nov 28, 11 AM.
    startsAt: at(28, 11),
    removedAt: null,
    ownerOk: false,
    askedAt: null,
    dueAt: null,
    declinedAt: null,
    declineReason: null,
    dateTakenAt: null,
    ...over,
  };
}

const job = (over: Partial<OwnerJobFacts> = {}) => ownerJob(boat(over), now, 48);

describe("the owner's job as staff see it (PORTALS 7.7–7.10)", () => {
  it("is the owner's while the clock runs, and staff's once it runs out", () => {
    const asked = { askedAt: at(26, 13, 20), dueAt: at(26, 18) };
    expect(job(asked)).toEqual({ kind: "WAITING", dueAt: at(26, 18), shortNotice: false });
    expect(ownerJob(boat(asked), at(26, 18), 48)).toEqual({ kind: "NO_ANSWER", dueAt: at(26, 18) });
  });

  it("flags an ask due at the cap (3 hours before the start) as short notice", () => {
    expect(job({ askedAt: at(26, 13), dueAt: at(28, 8) })).toMatchObject({
      kind: "WAITING",
      shortNotice: true,
    });
  });

  it("puts a no first, with its reason", () => {
    expect(
      job({ askedAt: at(26, 9), dueAt: at(26, 18), declinedAt: at(26, 10), declineReason: "PRICE" })
    ).toEqual({ kind: "DECLINED", at: at(26, 10), reason: "PRICE" });
  });

  it("reads a late yes that found the date taken, only since the last ask", () => {
    const late = { askedAt: at(26, 9), dueAt: at(26, 11), dateTakenAt: at(26, 13) };
    expect(job(late)).toEqual({ kind: "DATE_TAKEN", at: at(26, 13) });
    // Asked again (or swapped to another boat) after it: the old event no longer counts.
    expect(job({ ...late, askedAt: at(26, 13, 30), dueAt: at(26, 20) })).toMatchObject({
      kind: "WAITING",
    });
    expect(job({ dateTakenAt: at(26, 13) })).toEqual({ kind: "NONE" });
  });

  it("asks staff to call under 3 hours to go with no ask out", () => {
    const soon = at(26, 16);
    expect(job({ startsAt: soon })).toEqual({ kind: "CALL", dueAt: soon });
    expect(job({ startsAt: soon, stage: "RESERVED" })).toEqual({ kind: "CALL", dueAt: soon });
  });

  it("leaves a Requested trip not asked yet to its send, and an answered one alone", () => {
    expect(job()).toEqual({ kind: "NONE" });
    expect(job({ ownerOk: true, askedAt: at(26, 9), dueAt: at(26, 18) })).toEqual({ kind: "NONE" });
  });

  it("nothing on closed, dropped or started trips", () => {
    const asked = { askedAt: at(26, 13), dueAt: at(26, 18) };
    expect(job({ ...asked, stage: "LOST" })).toEqual({ kind: "NONE" });
    expect(job({ ...asked, removedAt: at(26, 13, 30) })).toEqual({ kind: "NONE" });
    expect(job({ ...asked, startsAt: at(26, 13) })).toEqual({ kind: "NONE" });
  });

  it("KOS fleet and pre-approved boats are staff's only when booked without the OK, inside the window", () => {
    expect(job({ ownerIsHouse: true, stage: "QUOTED" })).toEqual({ kind: "NONE" });
    expect(job({ ownerApproval: "PRE_APPROVED", stage: "QUOTED" })).toEqual({ kind: "NONE" });
    expect(job({ ownerIsHouse: true, stage: "RESERVED" })).toEqual({
      kind: "ANSWER",
      dueAt: at(26, 11),
    });
    expect(
      job({ ownerApproval: "PRE_APPROVED", stage: "CONFIRMED", startsAt: at(30, 11) })
    ).toEqual({
      kind: "NONE",
    });
  });

  it("an Ask boat quoted or booked without an ask is staff's to record", () => {
    expect(job({ stage: "QUOTED" })).toEqual({ kind: "ANSWER", dueAt: at(26, 11) });
  });

  it("sorts the jobs into who has the ball and what staff can do", () => {
    const waiting = job({ askedAt: at(26, 13), dueAt: at(26, 18) });
    const no = job({ declinedAt: at(26, 10), declineReason: "OWNER_USE" });
    expect(awaitsOwner(waiting, false)).toBe(true);
    expect(awaitsOwner(waiting, true)).toBe(false);
    expect(awaitsOwner(no, false)).toBe(false);
    expect(answersForOwner(waiting)).toBe(true);
    expect(answersForOwner(no)).toBe(false);
    expect(needsAnotherBoat(no)).toBe(true);
    expect(canAskAgain(waiting, false)).toBe(true);
    expect(canAskAgain(no, false)).toBe(false);
    expect(canAskAgain({ kind: "CALL" }, false)).toBe(false);
    expect(canAskAgain({ kind: "DATE_TAKEN" }, false)).toBe(false);
  });
});

describe("the owner line's words (PORTALS 9.3)", () => {
  const line = (over: Partial<OwnerLineFacts>) =>
    ownerLineWords({
      job: { kind: "NONE" },
      ownerIsHouse: false,
      ownerApproval: "ASK",
      ownerConfirmedAt: null,
      ownerAnsweredVia: null,
      confirmedBy: null,
      askedAt: null,
      holdExpiresAt: null,
      open: true,
      now,
      timezone: MIAMI,
      ...over,
    });

  it("says how a yes came", () => {
    expect(line({ ownerConfirmedAt: at(18, 16, 10), ownerAnsweredVia: "LINK" }).text).toBe(
      "Said yes by link · Wed, Nov 18"
    );
    // Who recorded it is on the timeline, not repeated in the line.
    expect(
      line({ ownerConfirmedAt: at(18, 16, 10), ownerAnsweredVia: "PHONE", confirmedBy: "Ana" }).text
    ).toBe("Said yes by phone · Wed, Nov 18");
    expect(
      line({ ownerConfirmedAt: at(19, 9), ownerAnsweredVia: "AUTO", ownerIsHouse: true }).text
    ).toBe("KOS fleet · no OK needed");
    expect(
      line({
        ownerConfirmedAt: at(19, 9),
        ownerAnsweredVia: "AUTO",
        ownerApproval: "PRE_APPROVED",
        askedAt: at(19, 9),
      }).text
    ).toBe("Pre-approved · told Thu, Nov 19");
  });

  it("counts down while asked, and says when the hold ends after", () => {
    expect(
      line({
        job: { kind: "WAITING", dueAt: at(26, 18), shortNotice: false },
        askedAt: at(26, 13, 20),
      })
    ).toEqual({ text: "Asked 40 min ago · answer by 6:00 PM", tone: "wait" });
    expect(
      line({
        job: { kind: "WAITING", dueAt: at(27, 14, 15), shortNotice: false },
        askedAt: at(26, 13),
      }).text
    ).toBe("Asked 1h ago · answer by Fri 2:15 PM");
    expect(
      line({ job: { kind: "NO_ANSWER", dueAt: at(26, 13) }, holdExpiresAt: at(26, 15) })
    ).toEqual({ text: "No answer by 1:00 PM · date held until 3:00 PM", tone: "late" });
  });

  it("gives a no its reason", () => {
    expect(line({ job: { kind: "DECLINED", at: now, reason: "PRICE" } })).toEqual({
      text: "Said no: not at this price",
      tone: "no",
    });
    expect(line({ job: { kind: "DECLINED", at: now, reason: "OTHER" } }).text).toBe("Said no");
    expect(declineWords("OWNER_USE")).toBe("owner using it");
  });

  it("names fleet and pre-approved boats with no ask", () => {
    expect(line({ ownerIsHouse: true }).text).toBe("KOS fleet · no OK needed");
    expect(line({ ownerApproval: "PRE_APPROVED" }).text).toBe(
      "Pre-approved · told when it's booked"
    );
    expect(line({ open: false }).text).toBe("No OK recorded");
  });

  it("says how long ago, compactly", () => {
    expect(agoWords(new Date(now.getTime() - 40 * 60_000), now)).toBe("40 min");
    expect(agoWords(new Date(now.getTime() - 3 * HOUR), now)).toBe("3h");
    expect(agoWords(new Date(now.getTime() - 72 * HOUR), now)).toBe("3 days");
  });
});
