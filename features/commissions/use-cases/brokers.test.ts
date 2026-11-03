import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { Actor } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";

const mocks = vi.hoisted(() => ({
  insertBroker: vi.fn(),
  updateBroker: vi.fn(),
  getBroker: vi.fn(),
  logEvent: vi.fn(),
}));
vi.mock("../queries/brokers.writes", () => ({
  insertBroker: mocks.insertBroker,
  updateBroker: mocks.updateBroker,
}));
vi.mock("../queries/brokers.reads", () => ({ getBroker: mocks.getBroker }));
vi.mock("@/features/history/log", () => ({ logEvent: mocks.logEvent }));

const { createBroker } = await import("./create-broker");
const { updateBroker } = await import("./update-broker");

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
  payoutMethod: null,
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

  it("is a 404 for a broker that isn't there", async () => {
    mocks.getBroker.mockResolvedValue(null);
    await expect(updateBroker(ctx(superAdmin), { brokerId: "b-x", patch: { isTeam: true } })).rejects.toMatchObject({
      status: 404,
    });
  });
});
