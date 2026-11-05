import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { Actor } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";

const mocks = vi.hoisted(() => ({
  insertBroker: vi.fn(),
  updateBroker: vi.fn(),
  getBroker: vi.fn(),
  loginIsAdmin: vi.fn(),
  findBrokerByUser: vi.fn(),
  getUserContact: vi.fn(),
  brokerHasClients: vi.fn(),
  logEvent: vi.fn(),
}));
vi.mock("../queries/brokers.writes", () => ({
  insertBroker: mocks.insertBroker,
  updateBroker: mocks.updateBroker,
  lockBrokerForUser: vi.fn(),
  reactivateBroker: vi.fn(),
}));
vi.mock("../queries/brokers.reads", () => ({
  getBroker: mocks.getBroker,
  loginIsAdmin: mocks.loginIsAdmin,
  findBrokerByUser: mocks.findBrokerByUser,
  getUserContact: mocks.getUserContact,
}));
vi.mock("@/features/customers/queries/customers.reads", () => ({
  brokerHasClients: mocks.brokerHasClients,
}));
vi.mock("@/features/history/log", () => ({ logEvent: mocks.logEvent }));

const { createBroker } = await import("./create-broker");
const { updateBroker } = await import("./update-broker");
const { ensureBrokerForUser } = await import("./ensure-broker-for-user");

const tx = { name: "tx" } as unknown as Tx;
const now = new Date("2026-11-05T15:00:00Z");
const ctx = (actor: Actor): Ctx => ({ tx, actor, now, after: () => {} });
const superAdmin: Actor = { kind: "STAFF", userId: "admin-1", roles: ["admin", "superadmin"] };
const admin: Actor = { kind: "STAFF", userId: "admin-2", roles: ["admin"] };
const broker: Actor = { kind: "STAFF", userId: "broker-1", roles: ["broker"] };

const record = (over: Record<string, unknown> = {}) => ({
  id: "b-1",
  userId: null,
  name: "Coastline Concierge",
  email: null,
  phone: null,
  isTeam: false,
  defaultCommissionBps: null,
  zelleContact: null,
  isActive: true,
  notes: null,
  createdAt: now,
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.insertBroker.mockResolvedValue({ id: "b-new" });
});

describe("createBroker (a broker with no login)", () => {
  it("stores the record with a tidy email and phone and the rate", async () => {
    const out = await createBroker(ctx(superAdmin), {
      name: "  Coastline Concierge ",
      email: " Bookings@Coastline.Example ",
      phone: "(954) 555-0185",
      isTeam: false,
      defaultCommissionBps: 1250,
      notes: "  ",
    });
    expect(out).toEqual({ brokerId: "b-new" });
    expect(mocks.insertBroker).toHaveBeenCalledWith(tx, {
      name: "Coastline Concierge",
      email: "bookings@coastline.example",
      phone: "+19545550185",
      isTeam: false,
      defaultCommissionBps: 1250,
      notes: null,
      createdAt: now,
      updatedAt: now,
    });
  });

  it("needs a name and a phone that parses", async () => {
    const base = { email: null, phone: null, isTeam: false, defaultCommissionBps: null, notes: null };
    await expect(createBroker(ctx(superAdmin), { ...base, name: " " })).rejects.toBeInstanceOf(InvalidFields);
    await expect(createBroker(ctx(superAdmin), { ...base, name: "Dana", phone: "123" })).rejects.toBeInstanceOf(
      InvalidFields
    );
    expect(mocks.insertBroker).not.toHaveBeenCalled();
  });

  it("is for super admins only (commission:manage)", async () => {
    for (const actor of [broker, admin]) {
      await expect(
        createBroker(ctx(actor), {
          name: "Dana",
          email: null,
          phone: null,
          isTeam: false,
          defaultCommissionBps: null,
          notes: null,
        })
      ).rejects.toBeInstanceOf(AccessDenied);
    }
  });
});

describe("updateBroker", () => {
  it("changes only the fields given", async () => {
    mocks.getBroker.mockResolvedValue(record());
    await updateBroker(ctx(superAdmin), { brokerId: "b-1", patch: { defaultCommissionBps: 1000, isTeam: true } });
    expect(mocks.updateBroker).toHaveBeenCalledWith(tx, "b-1", { isTeam: true, defaultCommissionBps: 1000 });
  });

  it("logs what changed on the broker's timeline, and nothing when nothing did", async () => {
    mocks.getBroker.mockResolvedValue(record());
    await updateBroker(ctx(superAdmin), { brokerId: "b-1", patch: { defaultCommissionBps: 1000, isTeam: false } });
    expect(mocks.logEvent).toHaveBeenCalledWith(expect.anything(), {
      subjectUserId: "admin-1",
      type: "broker.changed",
      summary: "Broker changed on Coastline Concierge: rate set to 10%",
      before: { defaultCommissionBps: null },
      after: { defaultCommissionBps: 1000 },
      data: { brokerId: "b-1" },
    });
    mocks.logEvent.mockClear();
    await updateBroker(ctx(superAdmin), { brokerId: "b-1", patch: { isTeam: false } });
    expect(mocks.logEvent).not.toHaveBeenCalled();

    mocks.getBroker.mockResolvedValue(record({ userId: "u-1" }));
    await updateBroker(ctx(superAdmin), { brokerId: "b-1", patch: { isTeam: true } });
    expect(mocks.logEvent).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ subjectUserId: "u-1" }));
  });

  it("clears the rate with null", async () => {
    mocks.getBroker.mockResolvedValue(record({ defaultCommissionBps: 1000 }));
    await updateBroker(ctx(superAdmin), { brokerId: "b-1", patch: { defaultCommissionBps: null } });
    expect(mocks.updateBroker).toHaveBeenCalledWith(tx, "b-1", { defaultCommissionBps: null });
  });

  it("keeps the login's name and contact for a broker who signs in", async () => {
    mocks.getBroker.mockResolvedValue(record({ userId: "u-1" }));
    await expect(updateBroker(ctx(superAdmin), { brokerId: "b-1", patch: { name: "New" } })).rejects.toBeInstanceOf(
      InvalidFields
    );
    await updateBroker(ctx(superAdmin), { brokerId: "b-1", patch: { defaultCommissionBps: 800 } });
    expect(mocks.updateBroker).toHaveBeenCalledTimes(1);
  });

  it("keeps a broker with clients outside: the team has none", async () => {
    mocks.getBroker.mockResolvedValue(record({ userId: "u-1" }));
    mocks.brokerHasClients.mockResolvedValue(true);
    await expect(updateBroker(ctx(superAdmin), { brokerId: "b-1", patch: { isTeam: true } })).rejects.toBeInstanceOf(
      InvalidFields
    );
    expect(mocks.brokerHasClients).toHaveBeenCalledWith(tx, "b-1");
    expect(mocks.updateBroker).not.toHaveBeenCalled();
  });

  it("keeps an admin's record on the team: admins never earn", async () => {
    mocks.getBroker.mockResolvedValue(record({ userId: "admin-2", isTeam: true }));
    mocks.loginIsAdmin.mockResolvedValue(true);
    await expect(updateBroker(ctx(superAdmin), { brokerId: "b-1", patch: { isTeam: false } })).rejects.toBeInstanceOf(
      InvalidFields
    );
    expect(mocks.loginIsAdmin).toHaveBeenCalledWith(tx, "admin-2");
    expect(mocks.updateBroker).not.toHaveBeenCalled();
    mocks.loginIsAdmin.mockResolvedValue(false);
    await updateBroker(ctx(superAdmin), { brokerId: "b-1", patch: { isTeam: false } });
    expect(mocks.updateBroker).toHaveBeenCalledWith(tx, "b-1", { isTeam: false });
  });

  it("is a 404 for a broker that isn't there", async () => {
    mocks.getBroker.mockResolvedValue(null);
    await expect(updateBroker(ctx(superAdmin), { brokerId: "b-x", patch: { isTeam: true } })).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe("ensureBrokerForUser (the broker role was granted)", () => {
  const contact = { name: "Dana Reyes", firstName: "Dana", lastName: "Reyes", email: "Dana@Example.com", phone: null };

  it("makes an outside record for a broker, and a team record for an admin", async () => {
    mocks.findBrokerByUser.mockResolvedValue(null);
    mocks.getUserContact.mockResolvedValue(contact);
    mocks.loginIsAdmin.mockResolvedValue(false);
    await ensureBrokerForUser(ctx(superAdmin), { userId: "u-1" });
    expect(mocks.insertBroker).toHaveBeenLastCalledWith(tx, expect.objectContaining({ userId: "u-1", isTeam: false }));
    mocks.loginIsAdmin.mockResolvedValue(true);
    await ensureBrokerForUser(ctx(superAdmin), { userId: "u-2" });
    expect(mocks.insertBroker).toHaveBeenLastCalledWith(tx, expect.objectContaining({ userId: "u-2", isTeam: true }));
  });

  it("keeps the record a login already has", async () => {
    mocks.findBrokerByUser.mockResolvedValue({ id: "b-1", isActive: false });
    expect(await ensureBrokerForUser(ctx(superAdmin), { userId: "u-1" })).toEqual({ brokerId: "b-1" });
    expect(mocks.insertBroker).not.toHaveBeenCalled();
  });
});
