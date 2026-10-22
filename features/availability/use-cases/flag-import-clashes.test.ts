import { beforeEach, describe, expect, it, vi } from "vitest";
import { cronActor } from "@/shared/lib/auth/actor";
import type { Ctx } from "@/shared/lib/use-case";
import type { TripImportClash } from "../queries/imported-events.reads";

vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("@/features/history/log", () => ({ logEvent: vi.fn(async () => "event-1") }));
vi.mock("@/features/messaging/alerts", () => ({ alertTeam: vi.fn(async () => undefined) }));
vi.mock("@/features/trips/queries/trips.writes", () => ({ lockTrip: vi.fn() }));
vi.mock("./log-expired-holds.flow", () => ({ logExpiredHoldsFlow: vi.fn() }));
vi.mock("../queries/imported-events.reads", async (importOriginal) => ({
  importClashKey: (await importOriginal<typeof import("../queries/imported-events.reads")>())
    .importClashKey,
  newImportClashesForBoat: vi.fn(),
}));

const { logEvent } = await import("@/features/history/log");
const { alertTeam } = await import("@/features/messaging/alerts");
const { lockTrip } = await import("@/features/trips/queries/trips.writes");
const imports = await import("../queries/imported-events.reads");
const { flagImportClashes } = await import("./flag-import-clashes");

const NOW = new Date("2026-07-01T12:00:00Z");

function clash(over: Partial<TripImportClash>): TripImportClash {
  return {
    boatId: "boat-a",
    uid: "owner-1",
    summary: "Boatsetter: Smith",
    startsAt: new Date("2026-07-10T16:00:00Z"),
    endsAt: new Date("2026-07-10T20:00:00Z"),
    tripBoatId: "tb-a",
    tripId: "trip-1",
    tripRef: "KOS-1042",
    boatName: "Sea Ray",
    timezone: "America/New_York",
    ...over,
  };
}

function makeCtx() {
  const effects: (() => Promise<unknown>)[] = [];
  const ctx = {
    tx: {} as Ctx["tx"],
    actor: cronActor("calendar-sync"),
    now: NOW,
    after: (e: () => Promise<unknown>) => void effects.push(e),
  } satisfies Ctx;
  return { ctx, effects };
}

const calls: string[] = [];

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  vi.mocked(lockTrip).mockImplementation(async (_tx, id) => {
    calls.push(`lock ${id}`);
    return { id } as never;
  });
});

describe("flagImportClashes", () => {
  it("logs each new clash on its trip boat and alerts the team once after commit", async () => {
    vi.mocked(imports.newImportClashesForBoat).mockResolvedValue([
      clash({}),
      clash({
        uid: null,
        summary: null,
        tripBoatId: "tb-b",
        tripId: "trip-2",
        tripRef: "KOS-1043",
      }),
    ]);
    const { ctx, effects } = makeCtx();
    expect(await flagImportClashes(ctx, { boatId: "boat-a" })).toEqual({ flagged: 2 });
    expect(imports.newImportClashesForBoat).toHaveBeenCalledWith(ctx.tx, "boat-a", NOW);
    expect(vi.mocked(logEvent).mock.calls.map((c) => c[1])).toEqual([
      expect.objectContaining({
        tripId: "trip-1",
        tripBoatId: "tb-a",
        boatId: "boat-a",
        type: "trip.import_clash",
        data: {
          uid: "owner-1",
          summary: "Boatsetter: Smith",
          startsAt: "2026-07-10T16:00:00.000Z",
          endsAt: "2026-07-10T20:00:00.000Z",
        },
      }),
      expect.objectContaining({ tripId: "trip-2", tripBoatId: "tb-b", type: "trip.import_clash" }),
    ]);
    expect(alertTeam).not.toHaveBeenCalled();
    for (const effect of effects) await effect();
    expect(vi.mocked(alertTeam).mock.calls.map((c) => c[0].dedupeKey)).toEqual([
      "team:import_clash:owner-1:2026-07-10T16:00:00.000Z:tb-a",
      "team:import_clash:none:2026-07-10T16:00:00.000Z:tb-b",
    ]);
    expect(vi.mocked(alertTeam).mock.calls[0][0]).toMatchObject({
      kind: "import_clash",
      tripId: "trip-1",
      link: "/admin/trips/trip-1",
      lines: expect.arrayContaining([
        { label: "Its time", value: "Jul 10, 2026 12:00 PM – Jul 10, 2026 4:00 PM" },
      ]),
    });
  });

  it("does nothing when nothing new clashes, and locks nothing", async () => {
    vi.mocked(imports.newImportClashesForBoat).mockResolvedValue([]);
    const { ctx, effects } = makeCtx();
    expect(await flagImportClashes(ctx, { boatId: "boat-a" })).toEqual({ flagged: 0 });
    expect(lockTrip).not.toHaveBeenCalled();
    expect(logEvent).not.toHaveBeenCalled();
    expect(effects).toHaveLength(0);
  });

  it("locks the clashing trips in id order, then flags only what is still new", async () => {
    const onB = clash({ tripBoatId: "tb-b", tripId: "trip-b", tripRef: "KOS-1043" });
    const onA = clash({ tripBoatId: "tb-a", tripId: "trip-a" });
    const appeared = clash({ tripBoatId: "tb-c", tripId: "trip-c", uid: "owner-9" });
    vi.mocked(imports.newImportClashesForBoat).mockImplementation(async () => {
      if (calls.length === 0) {
        calls.push("read");
        return [onB, onA, clash({ tripBoatId: "tb-a2", tripId: "trip-a", uid: "owner-2" })];
      }
      // Read again under the locks: a payment flagged trip-b's meanwhile, and a
      // clash on a trip this run hasn't locked appeared.
      calls.push("read again");
      return [onA, appeared];
    });
    const { ctx } = makeCtx();
    expect(await flagImportClashes(ctx, { boatId: "boat-a" })).toEqual({ flagged: 1 });
    expect(calls).toEqual(["read", "lock trip-a", "lock trip-b", "read again"]);
    expect(vi.mocked(logEvent).mock.calls.map((c) => c[1].tripBoatId)).toEqual(["tb-a"]);
  });
});
