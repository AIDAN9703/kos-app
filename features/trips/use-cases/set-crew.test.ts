import { beforeEach, describe, expect, it, vi } from "vitest";
import { RuleError } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";

/**
 * setCrew's check on who goes on the boat (SCHEMA-REVIEW 4.6), over faked
 * queries: the boat's crew before, and the logins read for the people added.
 */
const m = vi.hoisted(() => ({
  getTripBoats: vi.fn(),
  getWorkerFacts: vi.fn(),
  replaceCrew: vi.fn(),
  lockCrewMember: vi.fn(),
  tripEvent: vi.fn(),
}));

vi.mock("../queries/trip-boats.reads", () => ({
  getTripBoats: m.getTripBoats,
  getWorkerFacts: m.getWorkerFacts,
}));
vi.mock("../queries/trip-boats.writes", () => ({
  replaceCrew: m.replaceCrew,
  lockCrewMember: m.lockCrewMember,
}));
vi.mock("./trip-helpers", () => ({
  requireStaff: vi.fn(),
  lockTripOfBoat: vi.fn(async () => ({ trip: { id: "t1" }, boat: { id: "tb1" } })),
  assertOpenTrip: vi.fn(),
  assertOnTrip: vi.fn(),
  tripEvent: m.tripEvent,
}));

const { setCrew } = await import("./set-crew");

const ctx: Ctx = {
  tx: {} as Ctx["tx"],
  actor: { kind: "STAFF", userId: "broker-1", roles: ["broker"] },
  now: new Date("2026-10-30T15:00:00Z"),
  after: () => {},
};
const login = (
  userId: string,
  name: string,
  o: { roles?: string[]; banned?: boolean; crewStatus?: string | null } = {}
) => ({
  userId,
  name,
  roles: o.roles ?? ["crew"],
  banned: o.banned ?? false,
  crewStatus: o.crewStatus === undefined ? "ACTIVE" : o.crewStatus,
});
/** The boat's crew before the save. */
const onBoat = (...crew: string[]) =>
  m.getTripBoats.mockResolvedValue([
    { id: "tb1", crew: crew.map((userId) => ({ userId, role: null })) },
  ]);
const refusal = async (p: Promise<unknown>) => {
  const error = await p.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(RuleError);
  return error as RuleError;
};

beforeEach(() => {
  vi.clearAllMocks();
  onBoat();
});

describe("setCrew", () => {
  it("puts crew on the boat and logs it", async () => {
    m.getWorkerFacts.mockResolvedValue([login("amy", "Amy")]);
    await setCrew(ctx, { tripBoatId: "tb1", crew: [{ userId: "amy", role: " Stew " }] });
    expect(m.getWorkerFacts).toHaveBeenCalledWith(ctx.tx, ["amy"]);
    expect(m.replaceCrew).toHaveBeenCalledWith(ctx.tx, "tb1", [{ userId: "amy", role: "Stew" }]);
    expect(m.tripEvent).toHaveBeenCalledWith(
      ctx,
      "t1",
      expect.objectContaining({ summary: "Crew: 1 on board" })
    );
  });

  it("refuses a customer or a deactivated login, and saves nothing", async () => {
    m.getWorkerFacts.mockResolvedValue([
      login("amy", "Amy"),
      login("bo", "Bo", { roles: ["customer"] }),
      login("cy", "Cy", { banned: true }),
    ]);
    const error = await refusal(
      setCrew(ctx, {
        tripBoatId: "tb1",
        crew: [
          { userId: "amy", role: null },
          { userId: "bo", role: null },
          { userId: "cy", role: null },
        ],
      })
    );
    expect(error.violations.map((v) => v.code)).toEqual(["NOT_CREW", "CREW_DEACTIVATED"]);
    expect(error.message).toBe("Bo doesn't have the crew role. Cy is deactivated.");
    expect(m.replaceCrew).not.toHaveBeenCalled();
    expect(m.tripEvent).not.toHaveBeenCalled();
  });

  it("locks each person added, in id order, before reading them, and refuses one who stopped being crew", async () => {
    m.getWorkerFacts.mockResolvedValue([
      login("zoe", "Zoe"),
      login("amy", "Amy", { crewStatus: "INACTIVE" }),
    ]);
    const error = await refusal(
      setCrew(ctx, {
        tripBoatId: "tb1",
        crew: [
          { userId: "zoe", role: null },
          { userId: "amy", role: null },
        ],
      })
    );
    expect(m.lockCrewMember.mock.calls.map((c) => c[1])).toEqual(["amy", "zoe"]);
    expect(m.lockCrewMember.mock.invocationCallOrder[1]).toBeLessThan(
      m.getWorkerFacts.mock.invocationCallOrder[0]
    );
    expect(error.message).toBe("Amy isn't active crew.");
    expect(m.replaceCrew).not.toHaveBeenCalled();
  });

  it("refuses an id with no login", async () => {
    m.getWorkerFacts.mockResolvedValue([]);
    const error = await refusal(
      setCrew(ctx, { tripBoatId: "tb1", crew: [{ userId: "ghost", role: null }] })
    );
    expect(error.message).toBe("Someone on the crew list has no login.");
    expect(m.replaceCrew).not.toHaveBeenCalled();
  });

  it("checks only the people added: whoever is on already can stay or come off", async () => {
    onBoat("cy", "dee");
    m.getWorkerFacts.mockResolvedValue([login("amy", "Amy")]);
    await setCrew(ctx, {
      tripBoatId: "tb1",
      crew: [
        { userId: "cy", role: "Mate" },
        { userId: "amy", role: null },
      ],
    });
    expect(m.getWorkerFacts).toHaveBeenCalledWith(ctx.tx, ["amy"]);
    expect(m.replaceCrew).toHaveBeenCalledWith(ctx.tx, "tb1", [
      { userId: "cy", role: "Mate" },
      { userId: "amy", role: null },
    ]);

    // Clearing the crew reads no one.
    vi.clearAllMocks();
    onBoat("cy");
    await setCrew(ctx, { tripBoatId: "tb1", crew: [] });
    expect(m.getWorkerFacts).not.toHaveBeenCalled();
    expect(m.replaceCrew).toHaveBeenCalledWith(ctx.tx, "tb1", []);
  });

  it("still refuses someone listed twice, before reading anything", async () => {
    const error = await refusal(
      setCrew(ctx, {
        tripBoatId: "tb1",
        crew: [
          { userId: "amy", role: null },
          { userId: "amy", role: "Stew" },
        ],
      })
    );
    expect(error.violations.map((v) => v.code)).toEqual(["CREW_TWICE"]);
    expect(m.getTripBoats).not.toHaveBeenCalled();
  });
});
