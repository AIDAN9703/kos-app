import { describe, expect, it } from "vitest";
import { addDays } from "@/shared/domain/local-time";
import { rolesCan, type Role } from "@/shared/lib/auth/permissions";
import {
  DEPOSIT_LOWER_REFUSED,
  DUE_AFTER_MOVED_TRIP_ASK_TEAM,
  DUE_AFTER_MOVED_TRIP_REFUSED,
  DUE_AFTER_TRIP_REFUSED,
  movedTripRefusals,
  scheduleLimits,
  scheduleRefusals,
  type ScheduleTerms,
} from "./schedule-limits";

const FIRST_DAY = "2027-03-20";
/** The policy's deposit (Settings): 50%. */
const NORMAL = 5_000;
/** The default: 50%, due 7 days before the trip. */
const NOW: ScheduleTerms = { depositBps: 5_000, dueDate: addDays(FIRST_DAY, -7) };

const refusals = (after: Partial<ScheduleTerms>, o: { before?: ScheduleTerms } = {}) =>
  scheduleRefusals({
    mayPayLater: false,
    onPayLater: false,
    firstDay: FIRST_DAY,
    normalDepositBps: NORMAL,
    before: o.before ?? NOW,
    after: { ...(o.before ?? NOW), ...after },
  }).map((v) => v.message);

describe("scheduleRefusals without pay later (Operations)", () => {
  it("refuses a deposit under the usual one, and lets it rise or stay", () => {
    expect(refusals({ depositBps: 100 })).toEqual([DEPOSIT_LOWER_REFUSED]);
    expect(refusals({ depositBps: 4_999 })).toEqual([DEPOSIT_LOWER_REFUSED]);
    expect(refusals({ depositBps: 5_000 })).toEqual([]);
    expect(refusals({ depositBps: 7_500 })).toEqual([]);
    expect(refusals({ depositBps: 10_000 })).toEqual([]);
  });

  it("lets a raise be put back down to the usual deposit, not under it", () => {
    const raised = { ...NOW, depositBps: 10_000 };
    expect(refusals({ depositBps: 7_500 }, { before: raised })).toEqual([]);
    expect(refusals({ depositBps: NORMAL }, { before: raised })).toEqual([]);
    expect(refusals({ depositBps: NORMAL - 1 }, { before: raised })).toEqual([
      DEPOSIT_LOWER_REFUSED,
    ]);
  });

  it("keeps an admin's lower deposit as the floor: it may stay or rise, never go lower", () => {
    const low = { ...NOW, depositBps: 2_000 };
    expect(refusals({ dueDate: addDays(FIRST_DAY, -3) }, { before: low })).toEqual([]);
    expect(refusals({ depositBps: 3_000 }, { before: low })).toEqual([]);
    expect(refusals({ depositBps: 1_999 }, { before: low })).toEqual([DEPOSIT_LOWER_REFUSED]);
  });

  it("lets the balance move earlier, or later up to and including the first day", () => {
    expect(refusals({ dueDate: addDays(FIRST_DAY, -30) })).toEqual([]);
    expect(refusals({ dueDate: addDays(FIRST_DAY, -1) })).toEqual([]);
    expect(refusals({ dueDate: FIRST_DAY })).toEqual([]);
  });

  it("refuses a due date after the first day", () => {
    expect(refusals({ dueDate: addDays(FIRST_DAY, 1) })).toEqual([DUE_AFTER_TRIP_REFUSED]);
    expect(refusals({ dueDate: addDays(FIRST_DAY, 60) })).toEqual([DUE_AFTER_TRIP_REFUSED]);
  });

  it("says both when both are refused", () => {
    expect(refusals({ depositBps: 100, dueDate: addDays(FIRST_DAY, 1) })).toEqual([
      DEPOSIT_LOWER_REFUSED,
      DUE_AFTER_TRIP_REFUSED,
    ]);
  });

  it("leaves an admin's due date after the trip alone, and lets it move earlier", () => {
    const set = { depositBps: 5_000, dueDate: addDays(FIRST_DAY, 10) };
    // Changing only the deposit keeps the date as it is.
    expect(refusals({ depositBps: 6_000 }, { before: set })).toEqual([]);
    expect(refusals({ dueDate: addDays(FIRST_DAY, 5) }, { before: set })).toEqual([]);
    expect(refusals({ dueDate: addDays(FIRST_DAY, 11) }, { before: set })).toEqual([
      DUE_AFTER_TRIP_REFUSED,
    ]);
  });

  it("with no first day, lets the due date only stay or move earlier", () => {
    const noBoat = (before: ScheduleTerms, after: ScheduleTerms) =>
      scheduleRefusals({
        mayPayLater: false,
        onPayLater: false,
        firstDay: null,
        normalDepositBps: NORMAL,
        before,
        after,
      }).map((v) => v.code);
    expect(
      noBoat({ depositBps: 5_000, dueDate: null }, { depositBps: 5_000, dueDate: FIRST_DAY })
    ).toEqual(["DUE_AFTER_TRIP"]);
    expect(
      noBoat({ depositBps: 5_000, dueDate: FIRST_DAY }, { depositBps: 5_000, dueDate: null })
    ).toEqual([]);
  });

  it("refuses hard, so the change isn't offered again as a warning", () => {
    const [v] = scheduleRefusals({
      mayPayLater: false,
      onPayLater: false,
      firstDay: FIRST_DAY,
      normalDepositBps: NORMAL,
      before: NOW,
      after: { ...NOW, depositBps: 0 },
    });
    expect(v).toMatchObject({ code: "DEPOSIT_LOWER", hard: true });
  });
});

describe("a trip an admin already put on pay later (Operations)", () => {
  const onPayLater = (after: Partial<ScheduleTerms>) =>
    scheduleRefusals({
      mayPayLater: false,
      onPayLater: true,
      firstDay: FIRST_DAY,
      normalDepositBps: NORMAL,
      before: NOW,
      after: { ...NOW, ...after },
    }).map((v) => v.message);

  it("lets the due date go after the trip: it makes nothing overdue", () => {
    expect(onPayLater({ dueDate: addDays(FIRST_DAY, 21) })).toEqual([]);
  });

  it("still keeps the deposit floor", () => {
    expect(onPayLater({ depositBps: 100 })).toEqual([DEPOSIT_LOWER_REFUSED]);
  });

  it("gives the dialog no latest date, and the same deposit floor", () => {
    expect(
      scheduleLimits({
        mayPayLater: false,
        onPayLater: true,
        firstDay: FIRST_DAY,
        normalDepositBps: NORMAL,
        now: NOW,
      })
    ).toEqual({ minDepositBps: NORMAL, latestDueOn: null });
  });
});

describe("scheduleRefusals with pay later (admins)", () => {
  it("refuses nothing", () => {
    expect(
      scheduleRefusals({
        mayPayLater: true,
        onPayLater: false,
        firstDay: FIRST_DAY,
        normalDepositBps: NORMAL,
        before: NOW,
        after: { depositBps: 0, dueDate: addDays(FIRST_DAY, 90) },
      })
    ).toEqual([]);
  });

  it("is admins' and super admins', never Operations' or brokers'", () => {
    const mayPayLater = (roles: Role[]) => rolesCan(roles, { trip: ["pay-later"] });
    expect(mayPayLater(["admin"])).toBe(true);
    expect(mayPayLater(["admin", "superadmin"])).toBe(true);
    expect(mayPayLater(["ops"])).toBe(false);
    expect(mayPayLater(["broker"])).toBe(false);
    // Brokers can't change the schedule at all.
    expect(rolesCan(["broker"], { trip: ["set-schedule"] })).toBe(false);
  });
});

describe("scheduleLimits", () => {
  it("has no limits with pay later", () => {
    expect(
      scheduleLimits({
        mayPayLater: true,
        onPayLater: false,
        firstDay: FIRST_DAY,
        normalDepositBps: NORMAL,
        now: NOW,
      })
    ).toEqual({
      minDepositBps: null,
      latestDueOn: null,
    });
  });

  it("is the usual deposit (or an admin's lower one) and the first day (or an admin's later date)", () => {
    const limits = (now: ScheduleTerms) =>
      scheduleLimits({
        mayPayLater: false,
        onPayLater: false,
        firstDay: FIRST_DAY,
        normalDepositBps: NORMAL,
        now,
      });
    expect(limits(NOW)).toEqual({ minDepositBps: 5_000, latestDueOn: FIRST_DAY });
    expect(limits({ ...NOW, depositBps: 8_000 })).toEqual({
      minDepositBps: NORMAL,
      latestDueOn: FIRST_DAY,
    });
    const late = addDays(FIRST_DAY, 4);
    expect(limits({ depositBps: 2_000, dueDate: late })).toEqual({
      minDepositBps: 2_000,
      latestDueOn: late,
    });
  });

  it("agrees with scheduleRefusals on every nearby deposit and day", () => {
    for (const now of [
      NOW,
      { depositBps: 3_000, dueDate: addDays(FIRST_DAY, 3) },
      { depositBps: 9_000, dueDate: addDays(FIRST_DAY, -2) },
    ]) {
      const { minDepositBps, latestDueOn } = scheduleLimits({
        mayPayLater: false,
        onPayLater: false,
        firstDay: FIRST_DAY,
        normalDepositBps: NORMAL,
        now,
      });
      for (let bps = 0; bps <= 10_000; bps += 250) {
        const refused = scheduleRefusals({
          mayPayLater: false,
          onPayLater: false,
          firstDay: FIRST_DAY,
          normalDepositBps: NORMAL,
          before: now,
          after: { ...now, depositBps: bps },
        });
        expect(refused.length > 0).toBe(bps < minDepositBps!);
      }
      for (let d = -14; d <= 14; d += 1) {
        const dueDate = addDays(FIRST_DAY, d);
        const refused = scheduleRefusals({
          mayPayLater: false,
          onPayLater: false,
          firstDay: FIRST_DAY,
          normalDepositBps: NORMAL,
          before: now,
          after: { ...now, dueDate },
        });
        expect(refused.length > 0).toBe(dueDate > latestDueOn!);
      }
    }
  });
});

describe("movedTripRefusals", () => {
  const moved = (o: {
    mayPayLater?: boolean;
    maySetSchedule?: boolean;
    dueOn: string | null;
    before: string | null;
    after: string | null;
  }) =>
    movedTripRefusals({
      mayPayLater: o.mayPayLater ?? false,
      maySetSchedule: o.maySetSchedule ?? true,
      dueOn: o.dueOn,
      firstDayBefore: o.before,
      firstDayAfter: o.after,
    }).map((v) => v.message);
  const earlier = addDays(FIRST_DAY, -1);

  it("refuses a move that leaves the due date after the new first day", () => {
    // Due on the first day, then the trip moves a day earlier: pay later by another road.
    expect(moved({ dueOn: FIRST_DAY, before: FIRST_DAY, after: earlier })).toEqual([
      DUE_AFTER_MOVED_TRIP_REFUSED,
    ]);
    expect(
      moved({ dueOn: addDays(FIRST_DAY, -3), before: FIRST_DAY, after: addDays(FIRST_DAY, -10) })
    ).toEqual([DUE_AFTER_MOVED_TRIP_REFUSED]);
  });

  it("lets a move through when the due date is still on or before the new first day", () => {
    expect(moved({ dueOn: earlier, before: FIRST_DAY, after: earlier })).toEqual([]);
    expect(moved({ dueOn: FIRST_DAY, before: FIRST_DAY, after: addDays(FIRST_DAY, 5) })).toEqual(
      []
    );
  });

  it("tells someone who can't change the due date (a broker) to ask the KOS team", () => {
    expect(
      moved({ maySetSchedule: false, dueOn: FIRST_DAY, before: FIRST_DAY, after: earlier })
    ).toEqual([DUE_AFTER_MOVED_TRIP_ASK_TEAM]);
  });

  it("leaves an admin's date after the old first day alone, and a trip with no override", () => {
    expect(moved({ dueOn: addDays(FIRST_DAY, 4), before: FIRST_DAY, after: earlier })).toEqual([]);
    expect(moved({ dueOn: null, before: FIRST_DAY, after: earlier })).toEqual([]);
  });

  it("judges a trip that had no first day before, and not one with none after", () => {
    expect(moved({ dueOn: FIRST_DAY, before: null, after: earlier })).toEqual([
      DUE_AFTER_MOVED_TRIP_REFUSED,
    ]);
    expect(moved({ dueOn: FIRST_DAY, before: FIRST_DAY, after: null })).toEqual([]);
  });

  it("refuses nothing with pay later (admins), and refuses hard", () => {
    expect(
      moved({ mayPayLater: true, dueOn: FIRST_DAY, before: FIRST_DAY, after: earlier })
    ).toEqual([]);
    const [v] = movedTripRefusals({
      mayPayLater: false,
      maySetSchedule: true,
      dueOn: FIRST_DAY,
      firstDayBefore: FIRST_DAY,
      firstDayAfter: earlier,
    });
    expect(v).toMatchObject({ code: "DUE_AFTER_TRIP", hard: true });
  });
});
