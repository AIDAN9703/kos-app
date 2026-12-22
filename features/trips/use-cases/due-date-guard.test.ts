import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@/shared/lib/auth/permissions";
import { RuleError } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";
import {
  DUE_AFTER_MOVED_TRIP_ASK_TEAM,
  DUE_AFTER_MOVED_TRIP_REFUSED,
} from "../domain/schedule-limits";

/**
 * The due-date check when a trip's boats move (updateTripDetails) or one is
 * added (addTripBoat), over faked money facts: the first day is read before
 * the change and again after it, in the same transaction. Operations and
 * brokers (no trip:pay-later) are refused a move that leaves the due-date
 * override after the new first day, each in their own words; admins aren't,
 * and nothing is read for a trip with no override or one on pay later
 * already. The doors themselves run on the test branch
 * (test/db/staff-roles.test.ts).
 */
const m = vi.hoisted(() => ({
  firstDays: [] as (string | null)[],
  payLater: false,
  reads: 0,
}));

vi.mock("../queries/trip-money.reads", () => ({
  loadOneTripMoneyFacts: vi.fn(async () => {
    m.reads += 1;
    return {
      schedule: { firstStartLocalDate: m.firstDays.shift() ?? null, payLater: m.payLater },
    };
  }),
}));

const { assertDueNotAfterTrip, dueDateGuard } = await import("./due-date-guard");

const ctx = (roles: Role[]) =>
  ({
    tx: {},
    actor: { kind: "STAFF", userId: "staff-1", roles },
    now: new Date("2027-01-10T15:00:00Z"),
    after: () => undefined,
  }) as unknown as Ctx;

const FIRST_DAY = "2027-03-20";
const trip = (balanceDueOn: string | null) => ({ id: "trip-1", balanceDueOn });

/** The guard read before, the check after, with these first days. */
async function move(roles: Role[], dueOn: string | null, before: string, after: string) {
  m.firstDays = [before, after];
  const guard = await dueDateGuard(ctx(roles), trip(dueOn));
  await assertDueNotAfterTrip(ctx(roles), guard);
}

beforeEach(() => {
  m.firstDays = [];
  m.payLater = false;
  m.reads = 0;
});

describe("the due date when a trip moves or gains a boat", () => {
  it("refuses Operations a move that leaves the balance due after the new first day", async () => {
    const refused = move(["ops"], FIRST_DAY, FIRST_DAY, "2027-03-19");
    await expect(refused).rejects.toBeInstanceOf(RuleError);
    await expect(move(["ops"], FIRST_DAY, FIRST_DAY, "2027-03-19")).rejects.toThrow(
      DUE_AFTER_MOVED_TRIP_REFUSED
    );
  });

  it("refuses a broker the same move, telling them to ask the KOS team", async () => {
    // A broker changes their own trip until it's booked (trip:draft), but can't
    // change the due date (no trip:set-schedule).
    await expect(move(["broker"], FIRST_DAY, FIRST_DAY, "2027-03-19")).rejects.toThrow(
      DUE_AFTER_MOVED_TRIP_ASK_TEAM
    );
    await expect(move(["broker"], "2027-03-10", FIRST_DAY, "2027-03-15")).resolves.toBeUndefined();
  });

  it("lets Operations move it when the due date stays on or before the first day", async () => {
    await expect(move(["ops"], "2027-03-10", FIRST_DAY, "2027-03-15")).resolves.toBeUndefined();
    await expect(move(["ops"], FIRST_DAY, FIRST_DAY, "2027-03-25")).resolves.toBeUndefined();
  });

  it("leaves an admin's date after the old first day alone", async () => {
    await expect(move(["ops"], "2027-03-24", FIRST_DAY, "2027-03-19")).resolves.toBeUndefined();
  });

  it("reads nothing for an admin or a trip with no override", async () => {
    await expect(move(["admin"], FIRST_DAY, FIRST_DAY, "2027-03-19")).resolves.toBeUndefined();
    expect(m.reads).toBe(0);
    await expect(move(["ops"], null, FIRST_DAY, "2027-03-19")).resolves.toBeUndefined();
    expect(m.reads).toBe(0);
  });

  it("holds a trip on pay later to it too: pay later ends if the trip is lost", async () => {
    m.payLater = true;
    await expect(move(["ops"], FIRST_DAY, FIRST_DAY, "2027-03-19")).rejects.toThrow(
      DUE_AFTER_MOVED_TRIP_REFUSED
    );
  });
});
