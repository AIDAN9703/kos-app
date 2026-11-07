import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { Actor } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError, InvalidFields } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";

const mocks = vi.hoisted(() => ({
  insertBroker: vi.fn(),
  updateBroker: vi.fn(),
  linkBrokerToUser: vi.fn(),
  lockBroker: vi.fn(),
  removeBroker: vi.fn(),
  getBroker: vi.fn(),
  loginIsAdmin: vi.fn(),
  findBrokerByUser: vi.fn(),
  findLoginlessBrokerByEmail: vi.fn(),
  getUserContact: vi.fn(),
  brokerHistory: vi.fn(),
  recordRoleChange: vi.fn(),
  logEvent: vi.fn(),
}));
vi.mock("../queries/brokers.writes", () => ({
  insertBroker: mocks.insertBroker,
  updateBroker: mocks.updateBroker,
  linkBrokerToUser: mocks.linkBrokerToUser,
  lockBroker: mocks.lockBroker,
  removeBroker: mocks.removeBroker,
  lockBrokerForUser: vi.fn(),
  reactivateBroker: vi.fn(),
}));
vi.mock("../queries/brokers.reads", () => ({
  getBroker: mocks.getBroker,
  loginIsAdmin: mocks.loginIsAdmin,
  findBrokerByUser: mocks.findBrokerByUser,
  findLoginlessBrokerByEmail: mocks.findLoginlessBrokerByEmail,
  getUserContact: mocks.getUserContact,
  brokerHistory: mocks.brokerHistory,
}));
vi.mock("@/features/users/use-cases/record-role-change", () => ({
  recordRoleChange: mocks.recordRoleChange,
}));
vi.mock("@/features/history/log", () => ({ logEvent: mocks.logEvent }));

const { updateBroker } = await import("./update-broker");
const { ensureBrokerForUser } = await import("./ensure-broker-for-user");
const { addBrokerLogin } = await import("./add-broker-login");
const { setBrokerActive } = await import("./set-broker-active");
const { deleteBroker } = await import("./delete-broker");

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

describe("updateBroker", () => {
  it("changes only the fields given", async () => {
    mocks.getBroker.mockResolvedValue(record());
    await updateBroker(ctx(superAdmin), { brokerId: "b-1", patch: { defaultCommissionBps: 1000 } });
    expect(mocks.updateBroker).toHaveBeenCalledWith(tx, "b-1", { defaultCommissionBps: 1000 });
  });

  it("logs what changed on the broker's timeline, and nothing when nothing did", async () => {
    mocks.getBroker.mockResolvedValue(record());
    await updateBroker(ctx(superAdmin), { brokerId: "b-1", patch: { defaultCommissionBps: 1000 } });
    expect(mocks.logEvent).toHaveBeenCalledWith(expect.anything(), {
      subjectUserId: "admin-1",
      type: "broker.changed",
      summary: "Broker changed on Coastline Concierge: rate set to 10%",
      before: { defaultCommissionBps: null },
      after: { defaultCommissionBps: 1000 },
      data: { brokerId: "b-1" },
    });
    mocks.logEvent.mockClear();
    await updateBroker(ctx(superAdmin), { brokerId: "b-1", patch: { defaultCommissionBps: null } });
    expect(mocks.logEvent).not.toHaveBeenCalled();

    mocks.getBroker.mockResolvedValue(record({ userId: "u-1" }));
    await updateBroker(ctx(superAdmin), { brokerId: "b-1", patch: { defaultCommissionBps: 800 } });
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

  it("sets the Zelle of a broker who signs in, and logs it on their login with the values", async () => {
    mocks.getBroker.mockResolvedValue(record({ userId: "u-1" }));
    await updateBroker(ctx(superAdmin), { brokerId: "b-1", patch: { zelleContact: "+13055550142" } });
    expect(mocks.updateBroker).toHaveBeenCalledWith(tx, "b-1", { zelleContact: "+13055550142" });
    expect(mocks.logEvent).toHaveBeenCalledWith(expect.anything(), {
      subjectUserId: "u-1",
      type: "broker.changed",
      summary: "Broker changed on Coastline Concierge: Zelle set",
      before: { zelleContact: null },
      after: { zelleContact: "+13055550142" },
      data: { brokerId: "b-1" },
    });
  });

  it("is for super admins only, and a 404 for a broker that isn't there", async () => {
    for (const actor of [admin, broker]) {
      await expect(
        updateBroker(ctx(actor), { brokerId: "b-1", patch: { defaultCommissionBps: 1000 } })
      ).rejects.toBeInstanceOf(AccessDenied);
    }
    mocks.getBroker.mockResolvedValue(null);
    await expect(
      updateBroker(ctx(superAdmin), { brokerId: "b-x", patch: { defaultCommissionBps: 1000 } })
    ).rejects.toMatchObject({ status: 404 });
    expect(mocks.updateBroker).not.toHaveBeenCalled();
  });
});

describe("ensureBrokerForUser (the broker role was granted)", () => {
  const contact = {
    name: "Dana Reyes",
    firstName: "Dana",
    lastName: "Reyes",
    email: "Dana@Example.com",
    emailVerified: true,
    phone: null,
  };
  const earlierRecord = record({
    id: "b-old",
    name: "Coastline Concierge",
    email: "dana@example.com",
    phone: "+13055550142",
    isActive: false,
  });

  it("makes an outside record for a broker, and a team record for an admin", async () => {
    mocks.findBrokerByUser.mockResolvedValue(null);
    mocks.findLoginlessBrokerByEmail.mockResolvedValue(null);
    mocks.getUserContact.mockResolvedValue(contact);
    mocks.loginIsAdmin.mockResolvedValue(false);
    expect(await ensureBrokerForUser(ctx(superAdmin), { userId: "u-1" })).toEqual({
      brokerId: "b-new",
      reused: false,
      earlier: null,
    });
    expect(mocks.insertBroker).toHaveBeenLastCalledWith(
      tx,
      expect.objectContaining({ userId: "u-1", isTeam: false, email: "dana@example.com" })
    );
    mocks.loginIsAdmin.mockResolvedValue(true);
    await ensureBrokerForUser(ctx(superAdmin), { userId: "u-2" });
    expect(mocks.insertBroker).toHaveBeenLastCalledWith(tx, expect.objectContaining({ userId: "u-2", isTeam: true }));
  });

  it("keeps the record a login already has", async () => {
    mocks.findBrokerByUser.mockResolvedValue({ id: "b-1", isActive: false });
    expect(await ensureBrokerForUser(ctx(superAdmin), { userId: "u-1" })).toEqual({
      brokerId: "b-1",
      reused: false,
      earlier: null,
    });
    expect(mocks.insertBroker).not.toHaveBeenCalled();
    expect(mocks.findLoginlessBrokerByEmail).not.toHaveBeenCalled();
  });

  it("takes over an outside record with no login and the same email, named as the login", async () => {
    mocks.findBrokerByUser.mockResolvedValue(null);
    mocks.getUserContact.mockResolvedValue(contact);
    mocks.loginIsAdmin.mockResolvedValue(false);
    mocks.findLoginlessBrokerByEmail.mockResolvedValue({ id: "b-old" });
    mocks.getBroker.mockResolvedValue(earlierRecord);
    mocks.linkBrokerToUser.mockResolvedValue(true);
    expect(await ensureBrokerForUser(ctx(superAdmin), { userId: "u-1" })).toEqual({
      brokerId: "b-old",
      reused: true,
      earlier: {
        name: "Coastline Concierge",
        email: "dana@example.com",
        phone: "+13055550142",
        isActive: false,
      },
    });
    expect(mocks.findLoginlessBrokerByEmail).toHaveBeenCalledWith(tx, "dana@example.com");
    expect(mocks.linkBrokerToUser).toHaveBeenCalledWith(tx, "b-old", "u-1", {
      name: "Dana Reyes",
      email: "dana@example.com",
      phone: null,
    });
    expect(mocks.insertBroker).not.toHaveBeenCalled();
  });

  it("takes over none for a login whose email isn't confirmed, unless a super admin typed it (Add person)", async () => {
    mocks.findBrokerByUser.mockResolvedValue(null);
    mocks.getUserContact.mockResolvedValue({ ...contact, emailVerified: false });
    mocks.loginIsAdmin.mockResolvedValue(false);
    mocks.findLoginlessBrokerByEmail.mockResolvedValue({ id: "b-old" });
    mocks.getBroker.mockResolvedValue(earlierRecord);
    mocks.linkBrokerToUser.mockResolvedValue(true);
    expect(await ensureBrokerForUser(ctx(superAdmin), { userId: "u-1" })).toEqual({
      brokerId: "b-new",
      reused: false,
      earlier: null,
    });
    expect(mocks.findLoginlessBrokerByEmail).not.toHaveBeenCalled();
    expect(mocks.linkBrokerToUser).not.toHaveBeenCalled();

    expect(
      await ensureBrokerForUser(ctx(superAdmin), { userId: "u-1", takeOverByEmail: true })
    ).toMatchObject({ brokerId: "b-old", reused: true });
  });

  it("makes a new record when the one found was taken first, and an admin takes over none", async () => {
    mocks.findBrokerByUser.mockResolvedValue(null);
    mocks.getUserContact.mockResolvedValue(contact);
    mocks.loginIsAdmin.mockResolvedValue(false);
    mocks.findLoginlessBrokerByEmail.mockResolvedValue({ id: "b-old" });
    mocks.getBroker.mockResolvedValue(earlierRecord);
    mocks.linkBrokerToUser.mockResolvedValue(false);
    expect(await ensureBrokerForUser(ctx(superAdmin), { userId: "u-1" })).toEqual({
      brokerId: "b-new",
      reused: false,
      earlier: null,
    });

    mocks.loginIsAdmin.mockResolvedValue(true);
    mocks.findLoginlessBrokerByEmail.mockClear();
    await ensureBrokerForUser(ctx(superAdmin), { userId: "u-2" });
    expect(mocks.findLoginlessBrokerByEmail).not.toHaveBeenCalled();
  });
});

describe("addBrokerLogin (Add person > Broker)", () => {
  beforeEach(() => {
    mocks.findBrokerByUser.mockResolvedValue(null);
    mocks.getUserContact.mockResolvedValue({
      name: "Dana Reyes",
      firstName: "Dana",
      lastName: "Reyes",
      email: "dana@example.com",
      // Made a moment ago: not confirmed until they sign in.
      emailVerified: false,
      phone: null,
    });
    mocks.loginIsAdmin.mockResolvedValue(false);
    mocks.findLoginlessBrokerByEmail.mockResolvedValue(null);
  });

  it("makes the record, logs the roles change, sets the rate and logs it once on the login", async () => {
    mocks.getBroker.mockResolvedValue(record({ id: "b-new", userId: "u-1", name: "Dana Reyes" }));
    expect(await addBrokerLogin(ctx(superAdmin), { userId: "u-1", rateBps: 1000 })).toEqual({
      brokerId: "b-new",
      reused: false,
    });
    expect(mocks.recordRoleChange).toHaveBeenCalledWith(expect.anything(), {
      userId: "u-1",
      before: [],
      after: ["broker"],
    });
    expect(mocks.updateBroker).toHaveBeenCalledWith(tx, "b-new", { defaultCommissionBps: 1000 });
    expect(mocks.logEvent).toHaveBeenCalledTimes(1);
    expect(mocks.logEvent).toHaveBeenCalledWith(expect.anything(), {
      subjectUserId: "u-1",
      type: "broker.changed",
      summary: "Broker added at 10%",
      before: { defaultCommissionBps: null },
      after: { defaultCommissionBps: 1000 },
      data: { brokerId: "b-new" },
    });
  });

  it("takes over the earlier record the super admin typed the email of, and logs its rate and what changed on it", async () => {
    mocks.findLoginlessBrokerByEmail.mockResolvedValue({ id: "b-old" });
    mocks.linkBrokerToUser.mockResolvedValue(true);
    const earlier = { id: "b-old", defaultCommissionBps: 800, email: "dana@example.com" };
    mocks.getBroker
      .mockResolvedValueOnce(record({ ...earlier, isActive: false, phone: "+13055550142" }))
      .mockResolvedValueOnce(
        record({ ...earlier, userId: "u-1", name: "Dana Reyes", phone: "+13055550142" })
      );
    expect(await addBrokerLogin(ctx(superAdmin), { userId: "u-1", rateBps: 1250 })).toEqual({
      brokerId: "b-old",
      reused: true,
    });
    expect(mocks.logEvent).toHaveBeenCalledWith(expect.anything(), {
      subjectUserId: "u-1",
      type: "broker.changed",
      summary: "Broker added at 12.5%, with their earlier broker record (rate was 8%)",
      // The phone and email were already so: not changes.
      before: { isActive: false, defaultCommissionBps: 800, name: "Coastline Concierge" },
      after: { isActive: true, defaultCommissionBps: 1250, name: "Dana Reyes" },
      data: { brokerId: "b-old" },
    });
  });

  it("is for super admins only", async () => {
    for (const actor of [admin, broker]) {
      await expect(addBrokerLogin(ctx(actor), { userId: "u-1", rateBps: 1000 })).rejects.toThrow(
        "Only a super admin can add a broker."
      );
    }
    expect(mocks.insertBroker).not.toHaveBeenCalled();
    expect(mocks.recordRoleChange).not.toHaveBeenCalled();
  });
});

describe("setBrokerActive (a record with no login)", () => {
  it("deactivates and reactivates it, logged on the admin with before and after", async () => {
    mocks.lockBroker.mockResolvedValue(record());
    await setBrokerActive(ctx(superAdmin), { brokerId: "b-1", active: false });
    expect(mocks.updateBroker).toHaveBeenCalledWith(tx, "b-1", { isActive: false });
    expect(mocks.logEvent).toHaveBeenCalledWith(expect.anything(), {
      subjectUserId: "admin-1",
      type: "broker.changed",
      summary: "Broker changed on Coastline Concierge: deactivated",
      before: { isActive: true },
      after: { isActive: false },
      data: { brokerId: "b-1" },
    });

    vi.clearAllMocks();
    mocks.lockBroker.mockResolvedValue(record({ isActive: false }));
    await setBrokerActive(ctx(superAdmin), { brokerId: "b-1", active: true });
    expect(mocks.updateBroker).toHaveBeenCalledWith(tx, "b-1", { isActive: true });
  });

  it("does nothing when it's already so, and refuses a record with a login or an admin", async () => {
    mocks.lockBroker.mockResolvedValue(record());
    await setBrokerActive(ctx(superAdmin), { brokerId: "b-1", active: true });
    expect(mocks.updateBroker).not.toHaveBeenCalled();
    expect(mocks.logEvent).not.toHaveBeenCalled();

    mocks.lockBroker.mockResolvedValue(record({ userId: "u-1" }));
    await expect(setBrokerActive(ctx(superAdmin), { brokerId: "b-1", active: false })).rejects.toThrow(
      "They sign in: deactivate their login instead."
    );
    await expect(setBrokerActive(ctx(admin), { brokerId: "b-1", active: false })).rejects.toBeInstanceOf(
      AccessDenied
    );
    expect(mocks.updateBroker).not.toHaveBeenCalled();
  });
});

describe("deleteBroker (a record with no login)", () => {
  it("deletes an empty one and logs person.deleted on the admin, name only", async () => {
    mocks.lockBroker.mockResolvedValue(record());
    mocks.brokerHistory.mockResolvedValue({ commissions: 0, clients: 0 });
    expect(await deleteBroker(ctx(superAdmin), { brokerId: "b-1" })).toEqual({ name: "Coastline Concierge" });
    expect(mocks.removeBroker).toHaveBeenCalledWith(tx, "b-1");
    expect(mocks.logEvent).toHaveBeenCalledWith(expect.anything(), {
      subjectUserId: "admin-1",
      type: "person.deleted",
      summary: "Deleted Coastline Concierge",
      data: { kind: "broker", brokerId: "b-1", name: "Coastline Concierge" },
    });
  });

  it("keeps one with a login, commissions or clients, and refuses an admin", async () => {
    mocks.lockBroker.mockResolvedValue(record({ userId: "u-1" }));
    await expect(deleteBroker(ctx(superAdmin), { brokerId: "b-1" })).rejects.toThrow(
      "They sign in: delete their login instead."
    );
    mocks.lockBroker.mockResolvedValue(record());
    mocks.brokerHistory.mockResolvedValue({ commissions: 1, clients: 0 });
    await expect(deleteBroker(ctx(superAdmin), { brokerId: "b-1" })).rejects.toBeInstanceOf(ConflictError);
    mocks.brokerHistory.mockResolvedValue({ commissions: 0, clients: 2 });
    await expect(deleteBroker(ctx(superAdmin), { brokerId: "b-1" })).rejects.toThrow(
      "They have clients: move or unlink them first."
    );
    await expect(deleteBroker(ctx(admin), { brokerId: "b-1" })).rejects.toBeInstanceOf(AccessDenied);
    expect(mocks.removeBroker).not.toHaveBeenCalled();
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });
});
