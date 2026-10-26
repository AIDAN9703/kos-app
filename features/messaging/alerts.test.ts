import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  teamRecipients: vi.fn(),
  sendMessage: vi.fn(),
  brokerOnlyAddresses: vi.fn(),
}));

vi.mock("@/database/client", () => ({ db: { name: "db" } }));
vi.mock("@/shared/lib/utils/base-url", () => ({ getBaseUrl: () => "https://kos.test" }));
vi.mock("./recipients", () => ({ teamRecipients: mocks.teamRecipients }));
vi.mock("./queries/messages.reads", () => ({ brokerOnlyAddresses: mocks.brokerOnlyAddresses }));
vi.mock("./send", () => ({ sendMessage: mocks.sendMessage }));

const { alertTeam } = await import("./alerts");

const alert = {
  kind: "not_confirmed",
  subject: "Not confirmed: KOS-1042",
  heading: "KOS-1042 starts in 30 hours",
  lines: [{ label: "Trip", value: "KOS-1042" }],
  tripId: "trip-1",
  dedupeKey: "team:not_confirmed:trip-1:2026-11-07T14:00:00.000Z",
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.brokerOnlyAddresses.mockResolvedValue(new Set());
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("alertTeam", () => {
  it("sends one message per recipient, each keyed :to:<address>, linking the trip's admin page", async () => {
    mocks.teamRecipients.mockResolvedValue(["broker@kos.test", "ops@kos.test"]);
    mocks.sendMessage.mockResolvedValue("sent");
    await expect(alertTeam(alert)).resolves.toEqual(["sent", "sent"]);

    expect(mocks.teamRecipients).toHaveBeenCalledWith(
      { name: "db" },
      { tripId: "trip-1", inquiryId: undefined }
    );
    expect(mocks.sendMessage).toHaveBeenCalledTimes(2);
    expect(mocks.sendMessage.mock.calls.map(([m]) => m.dedupeKey)).toEqual([
      `${alert.dedupeKey}:to:broker@kos.test`,
      `${alert.dedupeKey}:to:ops@kos.test`,
    ]);
    expect(mocks.sendMessage.mock.calls[0][0]).toMatchObject({
      channel: "EMAIL",
      template: "team.alert",
      audience: "team",
      to: { address: "broker@kos.test" },
      links: { tripId: "trip-1" },
      data: { ...alert, link: "https://kos.test/admin/trips/trip-1" },
    });
  });

  it("makes a path absolute and keeps a full link", async () => {
    mocks.teamRecipients.mockResolvedValue(["ops@kos.test"]);
    await alertTeam({ ...alert, link: "/admin/people/owners/o-1" });
    expect(mocks.sendMessage.mock.calls[0][0].data.link).toBe("https://kos.test/admin/people/owners/o-1");
    await alertTeam({ ...alert, link: "https://dashboard.stripe.com/x" });
    expect(mocks.sendMessage.mock.calls[1][0].data.link).toBe("https://dashboard.stripe.com/x");
    await alertTeam({ ...alert, tripId: undefined, inquiryId: "inq-1" });
    expect(mocks.sendMessage.mock.calls[2][0].data.link).toBe(
      "https://kos.test/admin/trips/leads/inq-1"
    );
  });

  it("links a broker who isn't an admin to the broker portal's trip or lead", async () => {
    mocks.teamRecipients.mockResolvedValue(["broker@kos.test", "ops@kos.test"]);
    mocks.brokerOnlyAddresses.mockResolvedValue(new Set(["broker@kos.test"]));
    await alertTeam(alert);
    expect(mocks.brokerOnlyAddresses).toHaveBeenCalledWith({ name: "db" }, [
      "broker@kos.test",
      "ops@kos.test",
    ]);
    expect(mocks.sendMessage.mock.calls.map(([m]) => m.data.link)).toEqual([
      "https://kos.test/brokers/trips/trip-1",
      "https://kos.test/admin/trips/trip-1",
    ]);
    await alertTeam({ ...alert, tripId: undefined, inquiryId: "inq-1" });
    expect(mocks.sendMessage.mock.calls[2][0].data.link).toBe(
      "https://kos.test/brokers/inquiries/inq-1"
    );
    expect(mocks.sendMessage.mock.calls[3][0].data.link).toBe(
      "https://kos.test/admin/trips/leads/inq-1"
    );
    await alertTeam({ ...alert, link: "https://kos.test/admin/boats/b-1" });
    expect(mocks.sendMessage.mock.calls[4][0].data.link).toBe("https://kos.test/admin/boats/b-1");
    // An old lead link, and the leads list, open the broker's inquiries.
    await alertTeam({ ...alert, link: "/admin/inquiries/inq-2" });
    expect(mocks.sendMessage.mock.calls[6][0].data.link).toBe("https://kos.test/brokers/inquiries/inq-2");
    await alertTeam({ ...alert, link: "/admin/trips/leads?log=true" });
    expect(mocks.sendMessage.mock.calls[8][0].data.link).toBe("https://kos.test/brokers/inquiries?log=true");
    expect(mocks.sendMessage.mock.calls[9][0].data.link).toBe("https://kos.test/admin/trips/leads?log=true");
  });

  it("sends every time without a dedupe key", async () => {
    mocks.teamRecipients.mockResolvedValue(["ops@kos.test"]);
    await alertTeam({ ...alert, dedupeKey: undefined });
    await alertTeam({ ...alert, dedupeKey: undefined });
    const [a, b] = mocks.sendMessage.mock.calls.map(([m]) => m.dedupeKey);
    expect(a).toMatch(/^team:not_confirmed:[0-9a-f-]{36}:to:ops@kos\.test$/);
    expect(a).not.toBe(b);
  });

  it("returns what each recipient's send did, so a repeat run reads as duplicates", async () => {
    mocks.teamRecipients.mockResolvedValue(["broker@kos.test", "ops@kos.test"]);
    mocks.sendMessage.mockResolvedValueOnce("redirected").mockResolvedValueOnce("duplicate");
    await expect(alertTeam(alert)).resolves.toEqual(["redirected", "duplicate"]);
    mocks.sendMessage.mockResolvedValue("duplicate");
    await expect(alertTeam(alert)).resolves.toEqual(["duplicate", "duplicate"]);
  });

  it("sends nothing, and returns no outcomes, when there's nobody to alert", async () => {
    mocks.teamRecipients.mockResolvedValue([]);
    await expect(alertTeam(alert)).resolves.toEqual([]);
    expect(mocks.sendMessage).not.toHaveBeenCalled();
  });

  it("never throws: a failure on the way is a failed outcome", async () => {
    mocks.teamRecipients.mockRejectedValue(new Error("db down"));
    await expect(alertTeam(alert)).resolves.toEqual(["failed"]);
    mocks.teamRecipients.mockResolvedValue(["broker@kos.test", "ops@kos.test"]);
    mocks.sendMessage.mockResolvedValueOnce("sent").mockRejectedValueOnce(new Error("boom"));
    await expect(alertTeam(alert)).resolves.toEqual(["sent", "failed"]);
  });
});
