import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccessDenied, UserFacingError } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";

/**
 * Stop being a captain or crew, the trips part (takeOffUpcoming), over faked
 * queries: which boats come back from listUpcomingJobBoats is the SQL's job
 * (test/db/crew-jobs.test.ts). Here: the lock order, acting on what's read
 * again under the locks, and the profile set INACTIVE.
 */
const m = vi.hoisted(() => ({
  calls: [] as string[],
  listed: [] as { tripId: string; tripNumber: number; tripBoatId: string }[][],
  crew: new Map<string, { userId: string; role: string | null }[]>(),
}));

vi.mock("../queries/trip-boats.reads", () => ({
  listUpcomingJobBoats: vi.fn(async () => {
    m.calls.push("list");
    return (m.listed.shift() ?? []).map((b) => ({
      ...b,
      boatName: "Boat",
      startsAt: new Date("2026-11-12T15:00:00Z"),
      timezone: "America/New_York",
    }));
  }),
  getTripBoats: vi.fn(async (_tx: unknown, tripId: string) =>
    [...m.crew].map(([id, crew]) => ({ id, tripId, crew }))
  ),
}));
vi.mock("../queries/trip-boats.writes", () => ({
  lockTripBoats: vi.fn(async (_tx: unknown, tripId: string) => {
    m.calls.push(`lock boats ${tripId}`);
    return ["a", "b", "c"].map((n) => ({
      id: `${tripId}-${n}`,
      tripId,
      captainUserId: "cap",
      captainCostCents: 35_000,
    }));
  }),
  lockCaptain: vi.fn(async (_tx: unknown, userId: string) =>
    m.calls.push(`lock captain ${userId}`)
  ),
  lockCrewMember: vi.fn(async (_tx: unknown, userId: string) =>
    m.calls.push(`lock crew ${userId}`)
  ),
  replaceCrew: vi.fn(async (_tx: unknown, id: string, crew: { userId: string }[]) =>
    m.calls.push(`crew ${id}: ${crew.map((c) => c.userId).join(",")}`)
  ),
}));
vi.mock("../queries/trips.writes", () => ({
  lockTrip: vi.fn(async (_tx: unknown, id: string) => {
    m.calls.push(`lock trip ${id}`);
    return { id };
  }),
}));
vi.mock("./assign-captain", () => ({
  takeCaptainOff: vi.fn(async (_ctx: unknown, trip: { id: string }, boat: { id: string }) =>
    m.calls.push(`captain off ${trip.id} ${boat.id}`)
  ),
}));
vi.mock("./trip-helpers", () => ({
  requireStaff: vi.fn((ctx: Ctx) => {
    if (ctx.actor.kind !== "STAFF") throw new AccessDenied("Only staff can do that.");
  }),
  tripEvent: vi.fn(async (_ctx: unknown, tripId: string, e: { summary: string }) =>
    m.calls.push(`event ${tripId}: ${e.summary}`)
  ),
}));
vi.mock("@/features/profiles/queries/profiles.writes", () => ({
  setJobStatus: vi.fn(async (_tx: unknown, userId: string, job: string, status: string) =>
    m.calls.push(`${job} ${userId} ${status}`)
  ),
}));

const { takeOffUpcoming } = await import("./take-off-upcoming");

const ctx: Ctx = {
  tx: {} as Ctx["tx"],
  actor: { kind: "STAFF", userId: "admin-1", roles: ["admin"] },
  now: new Date("2026-11-06T15:00:00Z"),
  after: () => {},
};
const boat = (tripId: string, tripNumber: number, n: string) => ({
  tripId,
  tripNumber,
  tripBoatId: `${tripId}-${n}`,
});

beforeEach(() => {
  m.calls = [];
  m.listed = [];
  m.crew = new Map();
});

describe("takeOffUpcoming", () => {
  it("locks the trips in id order, each with its boats, then the captain, and acts on what it reads again", async () => {
    const first = [boat("t2", 1007, "a"), boat("t1", 1006, "a"), boat("t2", 1007, "b")];
    // Under the locks, KOS-1007's second boat is no longer theirs.
    const again = [boat("t1", 1006, "a"), boat("t2", 1007, "a")];
    m.listed = [first, again];
    await expect(takeOffUpcoming(ctx, { userId: "cap", job: "captain" })).resolves.toEqual({
      trips: [1006, 1007],
    });
    expect(m.calls).toEqual([
      "list",
      "lock trip t1",
      "lock boats t1",
      "lock trip t2",
      "lock boats t2",
      "lock captain cap",
      "list",
      "captain off t1 t1-a",
      "captain off t2 t2-a",
      "captain cap INACTIVE",
    ]);
  });

  it("with no upcoming trips, only sets the profile INACTIVE", async () => {
    await expect(takeOffUpcoming(ctx, { userId: "cap", job: "captain" })).resolves.toEqual({
      trips: [],
    });
    expect(m.calls).toEqual(["list", "lock captain cap", "list", "captain cap INACTIVE"]);
  });

  it("fails, changing nothing, when they were put on a trip it didn't lock", async () => {
    m.listed = [[boat("t1", 1006, "a")], [boat("t1", 1006, "a"), boat("t0", 1005, "a")]];
    const error = await takeOffUpcoming(ctx, { userId: "cap", job: "captain" }).catch(
      (e: unknown) => e
    );
    expect(error).toBeInstanceOf(UserFacingError);
    expect((error as UserFacingError).message).toBe(
      "They were just put on another trip: try again."
    );
    expect(m.calls.some((c) => c.startsWith("captain off") || c.endsWith("INACTIVE"))).toBe(false);
  });

  it("takes crew off the boat's list, keeps the rest of the crew, and logs it as setCrew does", async () => {
    m.listed = [
      [boat("t1", 1006, "a"), boat("t1", 1006, "b")],
      [boat("t1", 1006, "a"), boat("t1", 1006, "b")],
    ];
    m.crew.set("t1-a", [
      { userId: "deckhand", role: "Stew" },
      { userId: "amy", role: null },
    ]);
    m.crew.set("t1-b", [{ userId: "deckhand", role: null }]);
    await expect(takeOffUpcoming(ctx, { userId: "deckhand", job: "crew" })).resolves.toEqual({
      trips: [1006],
    });
    expect(m.calls).toEqual([
      "list",
      "lock trip t1",
      "lock boats t1",
      "lock crew deckhand",
      "list",
      "crew t1-a: amy",
      "event t1: Crew: 1 on board",
      "crew t1-b: ",
      "event t1: Crew cleared",
      "crew deckhand INACTIVE",
    ]);
  });

  it("is staff's only", async () => {
    await expect(
      takeOffUpcoming(
        { ...ctx, actor: { kind: "GUEST", userId: "g1" } as unknown as Ctx["actor"] },
        { userId: "cap", job: "captain" }
      )
    ).rejects.toBeInstanceOf(AccessDenied);
    expect(m.calls).toEqual([]);
  });
});
