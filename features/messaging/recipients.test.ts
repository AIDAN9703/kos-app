import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Queryable } from "@/database/client";

const reads = vi.hoisted(() => ({ staffOwnerEmails: vi.fn(), brokerOnlyAddresses: vi.fn() }));
vi.mock("./queries/messages.reads", () => reads);
const { staffOwnerEmails, brokerOnlyAddresses } = reads;

const { teamRecipients } = await import("./recipients");
const q = { name: "db" } as unknown as Queryable;

beforeEach(() => {
  staffOwnerEmails.mockReset();
  brokerOnlyAddresses.mockReset().mockResolvedValue(new Set());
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
});
