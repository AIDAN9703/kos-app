import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Queryable } from "@/database/client";

const staffOwnerEmails = vi.hoisted(() => vi.fn());
vi.mock("./queries/messages.reads", () => ({ staffOwnerEmails }));

const { teamRecipients } = await import("./recipients");
const q = { name: "db" } as unknown as Queryable;

beforeEach(() => {
  staffOwnerEmails.mockReset();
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
    expect(staffOwnerEmails).toHaveBeenCalledWith(q, { tripId: "trip-1" });
  });

  it("falls back to the company inbox in production only, when there's nobody else", async () => {
    staffOwnerEmails.mockResolvedValue([]);
    expect(await teamRecipients(q, { inquiryId: "inq-1" })).toEqual(["contact@kosyachts.com"]);
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(await teamRecipients(q, { inquiryId: "inq-1" })).toEqual([]);
  });
});
