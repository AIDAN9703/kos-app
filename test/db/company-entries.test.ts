import { and, asc, eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { companyEntries, companyRecurrings, events } from "@/database/schema";
import {
  companyEntrySums,
  listCompanyEntries,
  listCompanyRecurrings,
} from "@/features/money/queries/company-entries.reads";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { localMonth, shiftMonth, teamToday, TEAM_TIMEZONE } from "@/shared/domain/local-time";
import { periodRange } from "@/shared/domain/period";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { inTransaction } from "@/shared/lib/use-case";
import { makeStaff, sessionOf } from "./setup";

/**
 * Other income and overhead through the Money doors, on the test branch. Only the staff
 * session the doors check is a stand-in. Other files never write these tables, but a branch
 * may be run twice, so sums are compared before and after.
 * - An entry adds to its day's sums; its void takes it back out, the list hides both, and a
 *   second void writes nothing.
 * - A new monthly amount ends the old row at the month and starts another there; a month
 *   before it started is refused; ending it twice is a no-op.
 * - The CHECKs refuse a category of the other kind, and only a super admin enters any of it.
 */

const request = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  const { AccessDenied: Denied } = await import("@/shared/lib/errors");
  return {
    assertCan: async (asked: Parameters<typeof rolesCan>[1]) => {
      if (!request.user) throw new Denied("Not authenticated", 401);
      if (!rolesCan(request.user.roles, asked)) throw new Denied();
      return request.user;
    },
    can: (user: SessionUser, asked: Parameters<typeof rolesCan>[1]) => rolesCan(user.roles, asked),
  };
});

const money = await import("@/features/money/money.data");

async function signInAsFounder(): Promise<string> {
  const { userId } = await makeStaff(["admin", "superadmin"]);
  request.user = sessionOf(userId, ["admin", "superadmin"]);
  return userId;
}

const thisMonth = () => localMonth(new Date(), TEAM_TIMEZONE);
const sumOf = async (category: string, month: string) =>
  (await companyEntrySums(db, periodRange({ kind: "month", month }))).find(
    (l) => l.category === category
  )?.cents ?? 0;

/** The CHECK a write broke (pg's error, or the query error wrapping it); null when it went in. */
function constraintOf(write: Promise<unknown>): Promise<string | null | undefined> {
  return write.then(
    () => null,
    (e: { constraint?: string; cause?: { constraint?: string } }) =>
      e.constraint ?? e.cause?.constraint
  );
}

async function eventsAbout(userId: string, type: string) {
  return db
    .select()
    .from(events)
    .where(and(eq(events.subjectUserId, userId), eq(events.type, type)));
}

describe("company entries", () => {
  it("adds an entry, voids it once, and the sum and the list leave it out", async () => {
    const userId = await signInAsFounder();
    const today = teamToday(new Date());
    const month = thisMonth();
    const before = await sumOf("SOFTWARE", month);

    const { id } = await money.addCompanyEntry({
      kind: "EXPENSE",
      category: "SOFTWARE",
      label: "  Booking software  ",
      amountCents: 12_345,
      everyMonth: false,
      on: today,
    });
    const [row] = await db.select().from(companyEntries).where(eq(companyEntries.id, id));
    expect(row).toMatchObject({
      label: "Booking software",
      amountCents: 12_345,
      occurredOn: today,
      createdByUserId: userId,
    });
    expect(await sumOf("SOFTWARE", month)).toBe(before + 12_345);
    // All time and the next month both bound the sum.
    expect(
      (await companyEntrySums(db, periodRange({ kind: "all" }))).find(
        (l) => l.category === "SOFTWARE"
      )?.cents
    ).toBeGreaterThanOrEqual(12_345);
    expect(await sumOf("SOFTWARE", shiftMonth(month, 1))).toBe(0);
    const listed = await listCompanyEntries(db, periodRange({ kind: "month", month }));
    expect(listed.find((e) => e.id === id)).toMatchObject({
      createdByName: expect.stringMatching(/^Staff /),
    });
    expect(await eventsAbout(userId, EVENT_TYPES.COMPANY_ENTRY_ADDED)).toMatchObject([
      { data: { companyEntryId: id } },
    ]);

    await money.voidCompanyEntry({ entryId: id, reason: "Entered by mistake" });
    await money.voidCompanyEntry({ entryId: id, reason: "Clicked twice" });
    const pair = await db.select().from(companyEntries).where(eq(companyEntries.voidsEntryId, id));
    expect(pair).toMatchObject([
      { amountCents: -12_345, occurredOn: today, voidReason: "Entered by mistake" },
    ]);
    expect(await sumOf("SOFTWARE", month)).toBe(before);
    const after = await listCompanyEntries(db, periodRange({ kind: "month", month }));
    expect(after.map((e) => e.id)).not.toContain(id);
    expect(after.map((e) => e.id)).not.toContain(pair[0].id);
    expect(await eventsAbout(userId, EVENT_TYPES.COMPANY_ENTRY_VOIDED)).toMatchObject([
      { data: { companyEntryId: id, voidEntryId: pair[0].id } },
    ]);

    // Voiding the void writes nothing; an entry that isn't there is a 404.
    await money.voidCompanyEntry({ entryId: pair[0].id, reason: "Undo the undo" });
    expect(
      await db.select().from(companyEntries).where(eq(companyEntries.voidsEntryId, pair[0].id))
    ).toEqual([]);
    await expect(
      money.voidCompanyEntry({ entryId: crypto.randomUUID(), reason: "x" })
    ).rejects.toMatchObject({ status: 404 });
  });

  it("changes a monthly amount from a month, refuses one before it started, and ends it once", async () => {
    const userId = await signInAsFounder();
    const month = thisMonth();
    const started = shiftMonth(month, -2);

    const { id } = await money.addCompanyEntry({
      kind: "INCOME",
      category: "YACHT_MANAGEMENT",
      label: "Management retainer",
      amountCents: 50_000,
      everyMonth: true,
      on: `${started}-15`,
    });
    const first = (await listCompanyRecurrings(db)).find((r) => r.id === id);
    expect(first).toMatchObject({ startsOn: `${started}-01`, endsOn: null, monthlyCents: 50_000 });

    await expect(
      money.changeCompanyRecurring({
        id,
        fromMonth: shiftMonth(started, -1),
        monthlyCents: 60_000,
      })
    ).rejects.toThrow(`pick that month or later.`);

    await money.changeCompanyRecurring({ id, fromMonth: month, monthlyCents: 60_000 });
    const [old, next] = await db
      .select()
      .from(companyRecurrings)
      .where(eq(companyRecurrings.createdByUserId, userId))
      .orderBy(asc(companyRecurrings.startsOn));
    expect(old.id).toBe(id);
    expect(old.endsOn).toBe(`${month}-01`);
    expect(old.updatedAt.getTime()).toBeGreaterThan(old.createdAt.getTime());
    expect(next).toMatchObject({
      kind: "INCOME",
      category: "YACHT_MANAGEMENT",
      monthlyCents: 60_000,
      endsOn: null,
    });
    expect(await eventsAbout(userId, EVENT_TYPES.COMPANY_RECURRING_CHANGED)).toMatchObject([
      {
        before: { monthlyCents: 50_000, endsOn: null },
        after: { monthlyCents: 60_000, endsOn: `${month}-01` },
        data: { companyRecurringId: id, nextCompanyRecurringId: next.id },
      },
    ]);

    // Ending the old row again is a no-op; the new one ends from its own first month.
    await money.changeCompanyRecurring({ id, fromMonth: month, monthlyCents: null });
    await money.changeCompanyRecurring({ id: next.id, fromMonth: month, monthlyCents: null });
    const [ended] = await db
      .select()
      .from(companyRecurrings)
      .where(eq(companyRecurrings.id, next.id));
    expect(ended.endsOn).toBe(ended.startsOn);
    expect(await eventsAbout(userId, EVENT_TYPES.COMPANY_RECURRING_CHANGED)).toHaveLength(2);
  });

  it("refuses a category of the other kind, a day to come, and anyone but a super admin", async () => {
    const userId = await signInAsFounder();
    const today = teamToday(new Date());
    const entry = {
      kind: "INCOME",
      category: "RENT",
      label: "Wrong kind",
      amountCents: 100,
      everyMonth: false,
      on: today,
    };
    await expect(money.addCompanyEntry(entry)).rejects.toMatchObject({
      fieldErrors: { category: ["Pick a category."] },
    });

    // The CHECKs hold even when the code is bypassed.
    const wrongKind = { kind: "INCOME", category: "RENT", label: "Wrong kind" } as const;
    expect(
      await constraintOf(
        inTransaction((tx) =>
          tx.insert(companyEntries).values({ ...wrongKind, amountCents: 100, occurredOn: today })
        )
      )
    ).toBe("company_entry_category_valid");
    expect(
      await constraintOf(
        inTransaction((tx) =>
          tx
            .insert(companyRecurrings)
            .values({ ...wrongKind, monthlyCents: 100, startsOn: `${thisMonth()}-01` })
        )
      )
    ).toBe("company_recurring_category_valid");

    await expect(
      money.addCompanyEntry({ ...entry, kind: "EXPENSE", on: shiftMonth(thisMonth(), 1) + "-02" })
    ).rejects.toMatchObject({ fieldErrors: { on: ["That day hasn't happened yet"] } });

    const { userId: adminId } = await makeStaff(["admin"]);
    request.user = sessionOf(adminId, ["admin"]);
    await expect(money.addCompanyEntry({ ...entry, kind: "EXPENSE" })).rejects.toMatchObject({
      status: 403,
    });
    expect(await eventsAbout(userId, EVENT_TYPES.COMPANY_ENTRY_ADDED)).toEqual([]);
  });
});
