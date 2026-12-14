import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { Actor } from "@/shared/lib/auth/actor";
import { AccessDenied, RuleError } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";

const mocks = vi.hoisted(() => ({
  insertCompanyEntry: vi.fn(),
  insertCompanyEntryVoid: vi.fn(),
  insertCompanyRecurring: vi.fn(),
  endCompanyRecurring: vi.fn(),
  getCompanyEntry: vi.fn(),
  getCompanyRecurring: vi.fn(),
  logEvent: vi.fn(),
}));
vi.mock("../queries/company-entries.writes", () => ({
  insertCompanyEntry: mocks.insertCompanyEntry,
  insertCompanyEntryVoid: mocks.insertCompanyEntryVoid,
  insertCompanyRecurring: mocks.insertCompanyRecurring,
  endCompanyRecurring: mocks.endCompanyRecurring,
}));
vi.mock("../queries/company-entries.reads", () => ({
  getCompanyEntry: mocks.getCompanyEntry,
  getCompanyRecurring: mocks.getCompanyRecurring,
}));
vi.mock("@/features/history/log", () => ({ logEvent: mocks.logEvent }));

const { addCompanyEntry, voidCompanyEntry, changeCompanyRecurring } = await import(".");

const tx = { name: "tx" } as unknown as Tx;
// 2026-11-18, 9 PM in Miami: already the 19th in UTC.
const NOW = new Date("2026-11-19T02:00:00Z");
const ctx = (actor: Actor): Ctx => ({ tx, actor, now: NOW, after: () => {} });
const superAdmin: Actor = { kind: "STAFF", userId: "luke", roles: ["admin", "superadmin"] };
const admin: Actor = { kind: "STAFF", userId: "amy", roles: ["admin"] };
const cron: Actor = { kind: "CRON", job: "daily" };

const rent = {
  kind: "EXPENSE",
  category: "RENT",
  label: "Dock office rent",
  amountCents: 200_000,
} as const;
const rentRow = {
  id: "rec-1",
  kind: "EXPENSE",
  category: "RENT",
  label: "Dock office rent",
  monthlyCents: 200_000,
  startsOn: "2026-03-01",
  endsOn: null,
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.insertCompanyEntry.mockResolvedValue({ id: "entry-1" });
  mocks.insertCompanyRecurring.mockResolvedValue({ id: "rec-2" });
});

describe("addCompanyEntry", () => {
  it("enters a one-off amount on its day, by the super admin", async () => {
    expect(
      await addCompanyEntry(ctx(superAdmin), { ...rent, everyMonth: false, on: "2026-11-03" })
    ).toEqual({
      id: "entry-1",
    });
    expect(mocks.insertCompanyEntry).toHaveBeenCalledWith(tx, {
      kind: "EXPENSE",
      category: "RENT",
      label: "Dock office rent",
      createdByUserId: "luke",
      amountCents: 200_000,
      occurredOn: "2026-11-03",
    });
    expect(mocks.logEvent).toHaveBeenCalledWith(expect.anything(), {
      subjectUserId: "luke",
      type: "company.entry_added",
      summary: "Overhead added: Dock office rent, $2,000.00 on Tue, Nov 3",
      data: { companyEntryId: "entry-1" },
    });
  });

  it("starts a monthly amount on the 1st of the day's month", async () => {
    await addCompanyEntry(ctx(superAdmin), { ...rent, everyMonth: true, on: "2026-11-18" });
    expect(mocks.insertCompanyRecurring).toHaveBeenCalledWith(tx, {
      kind: "EXPENSE",
      category: "RENT",
      label: "Dock office rent",
      createdByUserId: "luke",
      monthlyCents: 200_000,
      startsOn: "2026-11-01",
    });
    expect(mocks.logEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        summary: "Overhead added: Dock office rent, $2,000.00 every month from November 2026",
        data: { companyRecurringId: "rec-2" },
      })
    );
  });

  it("refuses a day still to come on the team's calendar", async () => {
    const tomorrow = addCompanyEntry(ctx(superAdmin), {
      ...rent,
      everyMonth: true,
      on: "2026-11-19",
    });
    await expect(tomorrow).rejects.toThrow(RuleError);
    await expect(tomorrow).rejects.toThrow("That day hasn't happened yet.");
    expect(mocks.insertCompanyRecurring).not.toHaveBeenCalled();
  });

  it("is a super admin's: an admin and an actor with no user are refused", async () => {
    const input = { ...rent, everyMonth: false, on: "2026-11-03" };
    await expect(addCompanyEntry(ctx(admin), input)).rejects.toThrow(AccessDenied);
    await expect(addCompanyEntry(ctx(cron), input)).rejects.toThrow(AccessDenied);
    expect(mocks.insertCompanyEntry).not.toHaveBeenCalled();
  });
});

describe("voidCompanyEntry", () => {
  const entry = { id: "entry-1", ...rent, occurredOn: "2026-11-03", voidsEntryId: null };

  it("writes the void and says what was removed", async () => {
    mocks.getCompanyEntry.mockResolvedValue(entry);
    mocks.insertCompanyEntryVoid.mockResolvedValue({ id: "void-1" });
    await voidCompanyEntry(ctx(superAdmin), { entryId: "entry-1", reason: "Entered by mistake" });
    expect(mocks.insertCompanyEntryVoid).toHaveBeenCalledWith(tx, {
      entryId: "entry-1",
      reason: "Entered by mistake",
      createdByUserId: "luke",
    });
    expect(mocks.logEvent).toHaveBeenCalledWith(expect.anything(), {
      subjectUserId: "luke",
      type: "company.entry_voided",
      summary: "Overhead removed: Dock office rent, $2,000.00 (Entered by mistake)",
      data: { companyEntryId: "entry-1", voidEntryId: "void-1" },
    });
  });

  it("does nothing the second time", async () => {
    mocks.getCompanyEntry.mockResolvedValue(entry);
    mocks.insertCompanyEntryVoid.mockResolvedValue(null);
    await voidCompanyEntry(ctx(superAdmin), { entryId: "entry-1", reason: "Entered by mistake" });
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });

  it("is a 404 for an entry that isn't there", async () => {
    mocks.getCompanyEntry.mockResolvedValue(null);
    await expect(
      voidCompanyEntry(ctx(superAdmin), { entryId: "nope", reason: "x" })
    ).rejects.toMatchObject({
      status: 404,
    });
    expect(mocks.insertCompanyEntryVoid).not.toHaveBeenCalled();
  });

  it("is a super admin's", async () => {
    await expect(voidCompanyEntry(ctx(admin), { entryId: "entry-1", reason: "x" })).rejects.toThrow(
      AccessDenied
    );
    expect(mocks.getCompanyEntry).not.toHaveBeenCalled();
  });
});

describe("changeCompanyRecurring", () => {
  it("ends the amount at the month and starts the new one there", async () => {
    mocks.endCompanyRecurring.mockResolvedValue({ ...rentRow, endsOn: "2026-11-01" });
    await changeCompanyRecurring(ctx(superAdmin), {
      id: "rec-1",
      fromMonth: "2026-11",
      monthlyCents: 250_000,
    });
    expect(mocks.endCompanyRecurring).toHaveBeenCalledWith(tx, "rec-1", "2026-11-01");
    expect(mocks.insertCompanyRecurring).toHaveBeenCalledWith(tx, {
      kind: "EXPENSE",
      category: "RENT",
      label: "Dock office rent",
      monthlyCents: 250_000,
      startsOn: "2026-11-01",
      createdByUserId: "luke",
    });
    expect(mocks.logEvent).toHaveBeenCalledWith(expect.anything(), {
      subjectUserId: "luke",
      type: "company.recurring_changed",
      summary:
        "Overhead changed: Dock office rent, $2,000.00 → $2,500.00 a month from November 2026",
      before: { monthlyCents: 200_000, endsOn: null },
      after: { monthlyCents: 250_000, endsOn: "2026-11-01" },
      data: { companyRecurringId: "rec-1", nextCompanyRecurringId: "rec-2" },
    });
  });

  it("only ends it with no new amount", async () => {
    mocks.endCompanyRecurring.mockResolvedValue({ ...rentRow, endsOn: "2026-12-01" });
    await changeCompanyRecurring(ctx(superAdmin), {
      id: "rec-1",
      fromMonth: "2026-12",
      monthlyCents: null,
    });
    expect(mocks.insertCompanyRecurring).not.toHaveBeenCalled();
    expect(mocks.logEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        summary: "Overhead ended: Dock office rent, from December 2026",
        after: { monthlyCents: null, endsOn: "2026-12-01" },
        data: { companyRecurringId: "rec-1", nextCompanyRecurringId: null },
      })
    );
  });

  it("refuses a month before it started", async () => {
    mocks.endCompanyRecurring.mockResolvedValue(null);
    mocks.getCompanyRecurring.mockResolvedValue(rentRow);
    const early = changeCompanyRecurring(ctx(superAdmin), {
      id: "rec-1",
      fromMonth: "2026-02",
      monthlyCents: null,
    });
    await expect(early).rejects.toThrow(RuleError);
    await expect(early).rejects.toThrow("It started in March 2026: pick that month or later.");
  });

  it("says a later first month starts, not started", async () => {
    mocks.endCompanyRecurring.mockResolvedValue(null);
    mocks.getCompanyRecurring.mockResolvedValue({ ...rentRow, startsOn: "2027-01-01" });
    await expect(
      changeCompanyRecurring(ctx(superAdmin), {
        id: "rec-1",
        fromMonth: "2026-12",
        monthlyCents: null,
      })
    ).rejects.toThrow("It starts in January 2027: pick that month or later.");
  });

  it("does nothing when the same end is asked again", async () => {
    mocks.endCompanyRecurring.mockResolvedValue(null);
    mocks.getCompanyRecurring.mockResolvedValue({ ...rentRow, endsOn: "2026-11-01" });
    await changeCompanyRecurring(ctx(superAdmin), {
      id: "rec-1",
      fromMonth: "2026-11",
      monthlyCents: 250_000,
    });
    expect(mocks.insertCompanyRecurring).not.toHaveBeenCalled();
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });

  it("refuses another month for one that already has an end, rather than drop it", async () => {
    mocks.endCompanyRecurring.mockResolvedValue(null);
    mocks.getCompanyRecurring.mockResolvedValue({ ...rentRow, endsOn: "2027-02-01" });
    const change = changeCompanyRecurring(ctx(superAdmin), {
      id: "rec-1",
      fromMonth: "2026-12",
      monthlyCents: 260_000,
    });
    await expect(change).rejects.toThrow(RuleError);
    await expect(change).rejects.toThrow("It already has an end, from February 2027.");
    expect(mocks.insertCompanyRecurring).not.toHaveBeenCalled();
  });

  it("is a 404 for one that isn't there, and a super admin's", async () => {
    mocks.endCompanyRecurring.mockResolvedValue(null);
    mocks.getCompanyRecurring.mockResolvedValue(null);
    const input = { id: "nope", fromMonth: "2026-11", monthlyCents: null };
    await expect(changeCompanyRecurring(ctx(superAdmin), input)).rejects.toMatchObject({
      status: 404,
    });
    await expect(changeCompanyRecurring(ctx(admin), input)).rejects.toThrow(AccessDenied);
  });
});
