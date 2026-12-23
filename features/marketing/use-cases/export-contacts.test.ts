import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import { systemActor, type Actor } from "@/shared/lib/auth/actor";
import { AccessDenied, UserFacingError } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";

/**
 * The Mailing list's download, with the contact read and the history log stood
 * in: who may take it, what it reads, and what the history line keeps (how
 * many, which filter, never an address).
 */
const m = vi.hoisted(() => ({
  rows: [] as { email: string }[],
  read: vi.fn(),
  events: [] as Record<string, unknown>[],
}));

vi.mock("../queries/contacts.reads", () => ({
  contactsForExport: async (q: unknown, f: unknown) => {
    m.read(q, f);
    return m.rows;
  },
}));
vi.mock("@/features/history/log", () => ({
  logEvent: async (_ctx: unknown, e: Record<string, unknown>) => {
    m.events.push(e);
    return "event-1";
  },
}));
vi.mock("../queries/campaigns.reads", () => ({ getCampaign: async () => null }));
vi.mock("../queries/campaigns.writes", () => ({}));

const { EXPORT_MAX, exportMailingList } = await import("./export-contacts");

const now = new Date("2026-12-22T17:00:00Z");
const tx = { name: "tx" } as unknown as Tx;
const marketing: Actor = { kind: "STAFF", userId: "staff-robin", roles: ["marketing"] };
const ops: Actor = { kind: "STAFF", userId: "staff-dana", roles: ["ops"] };
const ctx = (actor: Actor = marketing): Ctx => ({ tx, actor, now, after: () => {} });

const rowsOf = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ email: `guest${i}@guests.test` }));

beforeEach(() => {
  m.rows = rowsOf(3);
  m.read.mockClear();
  m.events = [];
});

describe("exportMailingList", () => {
  it("reads the screen's filter, one past the most a file holds", async () => {
    const filter = {
      text: "robin",
      source: "import:Boat show",
      filter: "subscribed" as const,
      testAddressesOnly: true,
    };
    expect(await exportMailingList(ctx(), filter)).toHaveLength(3);
    expect(m.read).toHaveBeenCalledWith(tx, { ...filter, max: EXPORT_MAX });
  });

  it("logs who downloaded how many with which filter, on the staff member, and no address", async () => {
    await exportMailingList(ctx(), {
      text: "robin@guests.test",
      source: "staff",
      filter: "unsubscribed",
      testAddressesOnly: false,
    });
    expect(m.events).toEqual([
      {
        subjectUserId: "staff-robin",
        type: "marketing.list_exported",
        summary: "Downloaded the mailing list: 3 people",
        data: {
          rows: 3,
          filter: {
            search: "ro…@guests.test",
            list: "Guests added by staff",
            show: "unsubscribed",
          },
        },
      },
    ]);
    expect(JSON.stringify(m.events)).not.toContain("guest0@");
    expect(JSON.stringify(m.events)).not.toContain("robin@guests.test");
  });

  it("keeps a search with no address in it, and an empty filter as none", async () => {
    m.rows = rowsOf(1);
    await exportMailingList(ctx(), { text: " Shore ", testAddressesOnly: false });
    expect(m.events[0]).toMatchObject({
      summary: "Downloaded the mailing list: 1 person",
      data: { rows: 1, filter: { search: "Shore", list: null, show: null } },
    });
  });

  it("refuses more than one file holds, saying how to narrow it, and logs nothing", async () => {
    m.rows = rowsOf(EXPORT_MAX + 1);
    const refused = exportMailingList(ctx(), { testAddressesOnly: false });
    await expect(refused).rejects.toBeInstanceOf(UserFacingError);
    await expect(refused).rejects.toThrow(
      "That's more than 15,000 people, too many for one file. Pick a list first, then download each."
    );
    expect(m.events).toEqual([]);
  });

  it("is the marketing level's, and a staff member's", async () => {
    await expect(exportMailingList(ctx(ops), { testAddressesOnly: false })).rejects.toBeInstanceOf(
      AccessDenied
    );
    await expect(
      exportMailingList(ctx(systemActor("test")), { testAddressesOnly: false })
    ).rejects.toBeInstanceOf(AccessDenied);
    expect(m.read).not.toHaveBeenCalled();
    expect(m.events).toEqual([]);
  });
});
