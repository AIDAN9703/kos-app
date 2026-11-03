import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import type { Policy } from "@/shared/domain/policy";
import type { NeedsYouFacts } from "./domain/needs-you";
import { NEEDS_YOU_TYPES } from "./domain/needs-you";

/**
 * The Needs you door (GET /api/admin/notifications, Today): what a broker
 * gets back. The API is open to brokers (proxy.ts), so the door, not the
 * page, decides: only their own rows, nothing admin-only, no owner's phone.
 * Owner pay to send waits for a super admin, with no button for anyone else.
 */

const mocks = vi.hoisted(() => ({
  user: null as SessionUser | null,
  needsYouFacts: vi.fn(),
  teamBroker: false,
}));

vi.mock("@/database/client", () => ({ db: { name: "db" } }));
vi.mock("@/features/app-settings/queries/policy.reads", () => ({
  getPolicy: async () => ({ notConfirmedAlertHours: 48, quoteHoldHours: 48 }) as unknown as Policy,
}));
vi.mock("@/features/reports/queries/needs-you.reads", () => ({
  needsYouFacts: mocks.needsYouFacts,
}));
vi.mock("@/features/commissions/queries/brokers.reads", () => ({
  getBrokerOfUser: async () => ({ isTeam: mocks.teamBroker }),
}));
vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  return {
    assertCan: async () => {
      if (!mocks.user) throw new Error("Not signed in");
      return mocks.user;
    },
    can: (user: SessionUser, request: Parameters<typeof rolesCan>[1]) =>
      rolesCan(user.roles, request),
  };
});

const { getNeedsYou } = await import("./needs-you.data");

const DAY = 86_400_000;
const soon = (days: number) => new Date(Date.now() + days * DAY);

function staff(id: string, roles: Role[]): SessionUser {
  return {
    id,
    email: `${id}@kos.test`,
    name: id,
    firstName: null,
    lastName: null,
    profileImage: null,
    phoneNumber: null,
    phoneVerified: false,
    emailVerified: true,
    roles,
    isAdmin: roles.includes("admin"),
    isSuperAdmin: roles.includes("superadmin"),
    isBroker: roles.includes("broker"),
    isOwner: false,
    isCaptain: false,
    isCrew: false,
  };
}

const BROKER = staff("u-broker", ["broker"]);
const ADMIN = staff("u-admin", ["admin"]);
const SUPER_ADMIN = staff("u-super", ["admin", "superadmin"]);
const ADMIN_BROKER = staff("u-broker", ["admin", "broker"]);
const theirs = { userId: BROKER.id, name: "Ana Broker" };

/** What reads that leaked would give: the broker's boats with the owner's phone, and admin-only facts. */
function leakyFacts(): NeedsYouFacts {
  const gap = {
    tripId: "t1",
    tripRef: "KOS-1051",
    stage: "RESERVED" as const,
    boatName: "Lady Grey",
    startsAt: soon(9),
    timezone: "America/New_York",
    owner: { accountId: "o1", name: "Harbor Line", isHouse: false, phone: "+13055550142" },
    ownerOk: false,
    hasCaptain: true,
    ownerApproval: "ASK" as const,
    askedAt: null,
    dueAt: null,
    declinedAt: null,
    declineReason: null,
    dateTakenAt: null,
  };
  return {
    trips: [],
    leads: [],
    requests: [],
    gaps: [
      { ...gap, tripBoatId: "tb1", assignee: theirs },
      { ...gap, tripId: "t9", tripBoatId: "tb9", assignee: { userId: "u-luke", name: "Luke" } },
    ],
    zelle: [
      {
        tripId: "t1",
        tripRef: "KOS-1051",
        tripBoatId: "tb1",
        boatName: "Lady Grey",
        endsAt: soon(-1),
        timezone: "America/New_York",
        amountCents: 185000,
        owner: { accountId: "o1", name: "Harbor Line", zelleContact: "+13055550142" },
      },
    ],
    payoutsFailed: [],
    insurance: [{ boatId: "b1", boatName: "Lady Grey", expiresAt: soon(3) }],
    messages: [],
    stripeEvents: [],
    jobs: [{ runId: "r1", job: "tick", startedAt: soon(-0.1), failedSteps: [] }],
    lateJobs: [{ job: "daily", lastStartedAt: soon(-3), lateAt: soon(-1) }],
  };
}

beforeEach(() => {
  mocks.teamBroker = false;
  mocks.needsYouFacts.mockReset();
  mocks.needsYouFacts.mockResolvedValue(leakyFacts());
});

describe("getNeedsYou", () => {
  it("asks the reads for a broker's scope, without economics or admin-only facts", async () => {
    mocks.user = BROKER;
    await getNeedsYou();
    expect(mocks.needsYouFacts).toHaveBeenCalledWith(
      expect.anything(),
      { userId: BROKER.id, viewAll: false },
      expect.any(Date),
      expect.anything(),
      { economics: false, admin: false, cronsScheduled: false }
    );
  });

  it("gives a broker only their own rows, nothing admin-only, and no owner's phone", async () => {
    mocks.user = BROKER;
    const vm = await getNeedsYou();
    expect(vm.rows.map((r) => r.id)).toEqual(["OWNER_OK:tb1"]);
    expect(vm.rows.every((r) => r.call === null)).toBe(true);
    expect(vm.rows.some((r) => NEEDS_YOU_TYPES[r.type].adminOnly)).toBe(false);
    expect(vm.rows[0].href).toBe("/brokers/trips/t1");
    // Only their own trip counts toward Waiting on owners.
    expect(vm.waitingOnOwners).toBe(1);
  });

  it("names the owner to a team broker, and reads 'the owner' to an outside one (PORTALS 5.1)", async () => {
    mocks.user = BROKER;
    expect((await getNeedsYou()).rows[0]).toMatchObject({
      title: "Waiting on the owner's OK",
      action: { label: "Answer for the owner", ownerName: "the owner" },
    });
    mocks.teamBroker = true;
    expect((await getNeedsYou()).rows[0]).toMatchObject({
      title: "Waiting on Harbor Line's OK",
      action: { label: "Answer for Harbor Line" },
    });
  });

  it("gives an admin every row, with the owner's phone to call", async () => {
    mocks.user = ADMIN;
    const vm = await getNeedsYou();
    expect(mocks.needsYouFacts).toHaveBeenCalledWith(
      expect.anything(),
      { userId: ADMIN.id, viewAll: true },
      expect.any(Date),
      expect.anything(),
      { economics: true, admin: true, cronsScheduled: false }
    );
    expect(vm.rows.find((r) => r.id === "OWNER_OK:tb1")?.call).toBe("+13055550142");
    expect(vm.waitingOnOwners).toBe(2);
    expect(vm.rows.map((r) => r.type)).toEqual(
      expect.arrayContaining(["ZELLE_DUE", "INSURANCE_EXPIRING", "JOB_FAILED", "JOB_LATE"])
    );
  });

  it("gives an admin who is also a broker a broker's list in the broker portal", async () => {
    mocks.user = ADMIN_BROKER;
    const vm = await getNeedsYou("broker");
    expect(mocks.needsYouFacts).toHaveBeenCalledWith(
      expect.anything(),
      { userId: ADMIN_BROKER.id, viewAll: false },
      expect.any(Date),
      expect.anything(),
      { economics: false, admin: false, cronsScheduled: false }
    );
    expect(vm.rows.map((r) => r.id)).toEqual(["OWNER_OK:tb1"]);
    expect(vm.rows[0].href).toBe("/brokers/trips/t1");
    expect(vm.rows.every((r) => r.call === null)).toBe(true);
  });

  it("shows an admin the Zelle to send waiting for a super admin, and a super admin Mark sent", async () => {
    mocks.user = ADMIN;
    const zelle = (await getNeedsYou()).rows.find((r) => r.type === "ZELLE_DUE");
    expect(zelle?.action).toEqual({ do: "wait", label: "Waiting for a super admin" });
    mocks.user = SUPER_ADMIN;
    const theirs = (await getNeedsYou()).rows.find((r) => r.type === "ZELLE_DUE");
    expect(theirs?.action).toMatchObject({ do: "mark-sent", amountCents: 185000 });
  });
});
