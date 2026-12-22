import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Queryable } from "@/database/client";
import type { Role } from "@/shared/lib/auth/permissions";

const reads = vi.hoisted(() => ({
  staffOwnerEmails: vi.fn(),
  brokerOnlyAddresses: vi.fn(),
  addressesLacking: vi.fn(),
}));
vi.mock("./queries/messages.reads", () => reads);
const { staffOwnerEmails, brokerOnlyAddresses, addressesLacking } = reads;

const { accessAlertRecipients, assigneeOrTeam, teamRecipients } = await import("./recipients");
const q = { name: "db" } as unknown as Queryable;

beforeEach(() => {
  staffOwnerEmails.mockReset();
  brokerOnlyAddresses.mockReset().mockResolvedValue(new Set());
  addressesLacking.mockReset().mockResolvedValue(new Set());
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("ADMIN_ALERT_EMAIL", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("teamRecipients", () => {
  it("is the staff owner plus ADMIN_ALERT_EMAIL, lowercased, each once", async () => {
    staffOwnerEmails.mockResolvedValue(["Broker@KOS.test"]);
    vi.stubEnv("ADMIN_ALERT_EMAIL", "ops@kos.test, broker@kos.test");
    expect(await teamRecipients(q, { tripId: "trip-1" })).toEqual([
      "broker@kos.test",
      "ops@kos.test",
    ]);
    expect(staffOwnerEmails).toHaveBeenCalledWith(q, { tripId: "trip-1" }, null);
  });

  it("asks for the staff owner without whoever made it", async () => {
    staffOwnerEmails.mockResolvedValue([]);
    vi.stubEnv("ADMIN_ALERT_EMAIL", "ops@kos.test");
    expect(await teamRecipients(q, { tripId: "trip-1" }, { except: "user-1" })).toEqual([
      "ops@kos.test",
    ]);
    expect(staffOwnerEmails).toHaveBeenCalledWith(q, { tripId: "trip-1" }, "user-1");
  });

  it("falls back to the company inbox in production only, when there's nobody else", async () => {
    staffOwnerEmails.mockResolvedValue([]);
    expect(await teamRecipients(q, { inquiryId: "inq-1" })).toEqual(["contact@kosyachts.com"]);
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(await teamRecipients(q, { inquiryId: "inq-1" })).toEqual([]);
  });

  it("leaves out a staff owner who is only a broker, unless asked for brokers", async () => {
    staffOwnerEmails.mockResolvedValue(["Broker@KOS.test"]);
    brokerOnlyAddresses.mockResolvedValue(new Set(["broker@kos.test"]));
    vi.stubEnv("ADMIN_ALERT_EMAIL", "ops@kos.test");
    expect(await teamRecipients(q, { tripId: "trip-1" })).toEqual(["ops@kos.test"]);
    expect(brokerOnlyAddresses).toHaveBeenCalledWith(q, ["broker@kos.test"]);
    expect(await teamRecipients(q, { tripId: "trip-1" }, { brokers: true })).toEqual([
      "broker@kos.test",
      "ops@kos.test",
    ]);
    // With nobody left, production still alerts the company inbox.
    vi.stubEnv("ADMIN_ALERT_EMAIL", "");
    expect(await teamRecipients(q, { tripId: "trip-1" })).toEqual(["contact@kosyachts.com"]);
  });

  it("leaves out a staff owner whose roles don't hold what the alert needs", async () => {
    staffOwnerEmails.mockResolvedValue(["Robin@KOS.test"]);
    addressesLacking.mockResolvedValue(new Set(["robin@kos.test"]));
    vi.stubEnv("ADMIN_ALERT_EMAIL", "ops@kos.test");
    const needs = { payout: ["view"] } as const;
    expect(await teamRecipients(q, { tripId: "trip-1" }, { needs: { payout: ["view"] } })).toEqual([
      "ops@kos.test",
    ]);
    expect(addressesLacking).toHaveBeenCalledWith(q, ["robin@kos.test"], needs);
    // Nothing needed: not asked, and the staff owner hears it.
    addressesLacking.mockClear();
    expect(await teamRecipients(q, { tripId: "trip-1" })).toEqual([
      "robin@kos.test",
      "ops@kos.test",
    ]);
    expect(addressesLacking).not.toHaveBeenCalled();
    // With nobody left, production still alerts the company inbox.
    vi.stubEnv("ADMIN_ALERT_EMAIL", "");
    expect(await teamRecipients(q, { tripId: "trip-1" }, { needs: { payout: ["view"] } })).toEqual([
      "contact@kosyachts.com",
    ]);
  });
});

describe("assigneeOrTeam", () => {
  it("is the trip's assignee alone when there is one, lowercased", () => {
    vi.stubEnv("ADMIN_ALERT_EMAIL", "ops@kos.test");
    expect(assigneeOrTeam(" Broker@KOS.test ")).toEqual(["broker@kos.test"]);
  });

  it("is ADMIN_ALERT_EMAIL with no assignee, else the company inbox in production only", () => {
    vi.stubEnv("ADMIN_ALERT_EMAIL", "ops@kos.test, OPS@kos.test, desk@kos.test");
    expect(assigneeOrTeam(null)).toEqual(["ops@kos.test", "desk@kos.test"]);
    vi.stubEnv("ADMIN_ALERT_EMAIL", "");
    expect(assigneeOrTeam(null)).toEqual(["contact@kosyachts.com"]);
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(assigneeOrTeam(null)).toEqual([]);
  });
});

describe("accessAlertRecipients", () => {
  const dana = { id: "user-1", name: "Dana Reyes", email: "Dana@Example.com" };
  const founders = ["robin@example.com", "Sam@Example.com", "robin@example.com"];

  it("is every super admin, the one who made it too, never ADMIN_ALERT_EMAIL", () => {
    vi.stubEnv("ADMIN_ALERT_EMAIL", "ops@kos.test");
    expect(
      accessAlertRecipients(
        { kind: "access", person: dana, before: ["admin"], after: ["ops"] },
        founders
      )
    ).toEqual({ superAdmins: ["robin@example.com", "sam@example.com"], oldAddress: null });
  });

  it("never adds the person changed, even a super admin this change took that away from", () => {
    const was: Role[] = ["admin", "superadmin"];
    const to = (kind: "access" | "deactivated" | "deleted" | "invite_withdrawn", after: Role[]) =>
      accessAlertRecipients({ kind, person: dana, before: was, after }, founders).superAdmins;
    for (const [kind, after] of [
      ["access", ["admin"]],
      ["deactivated", was],
      ["deleted", []],
      ["invite_withdrawn", []],
    ] as const) {
      expect(to(kind, [...after]), kind).toEqual(["robin@example.com", "sam@example.com"]);
    }
  });

  it("gives an email change's old address its own copy, and only that one", () => {
    const moved = { ...dana, email: "Robin@Example.com" };
    expect(
      accessAlertRecipients(
        {
          kind: "email",
          person: moved,
          before: ["admin", "superadmin"],
          after: ["admin", "superadmin"],
          oldEmailConfirmed: true,
        },
        ["robin.new@example.com", "sam@example.com"]
      )
    ).toEqual({
      superAdmins: ["robin.new@example.com", "sam@example.com"],
      oldAddress: "robin@example.com",
    });
    // Another login's email: the old address still hears, apart from the founders.
    expect(
      accessAlertRecipients(
        {
          kind: "email",
          person: dana,
          before: ["broker"],
          after: ["broker"],
          oldEmailConfirmed: true,
        },
        founders
      )
    ).toEqual({
      superAdmins: ["robin@example.com", "sam@example.com"],
      oldAddress: "dana@example.com",
    });
  });

  it("never warns an old address that was never confirmed: it may be a stranger's", () => {
    for (const oldEmailConfirmed of [false, undefined]) {
      expect(
        accessAlertRecipients(
          { kind: "email", person: dana, before: ["broker"], after: ["broker"], oldEmailConfirmed },
          founders
        )
      ).toEqual({ superAdmins: ["robin@example.com", "sam@example.com"], oldAddress: null });
    }
  });
});
