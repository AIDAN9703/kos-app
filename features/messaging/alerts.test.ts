import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ teamRecipients: vi.fn(), sendMessage: vi.fn() }));

vi.mock("@/database/client", () => ({ db: { name: "db" } }));
vi.mock("@/shared/lib/utils/base-url", () => ({ getBaseUrl: () => "https://kos.test" }));
vi.mock("./recipients", () => ({ teamRecipients: mocks.teamRecipients }));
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
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("alertTeam", () => {
  it("sends one message per recipient, each keyed :to:<address>, linking the trip's admin page", async () => {
    mocks.teamRecipients.mockResolvedValue(["broker@kos.test", "ops@kos.test"]);
    await alertTeam(alert);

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
    await alertTeam({ ...alert, link: "/admin/owners/o-1" });
    expect(mocks.sendMessage.mock.calls[0][0].data.link).toBe("https://kos.test/admin/owners/o-1");
    await alertTeam({ ...alert, link: "https://dashboard.stripe.com/x" });
    expect(mocks.sendMessage.mock.calls[1][0].data.link).toBe("https://dashboard.stripe.com/x");
    await alertTeam({ ...alert, tripId: undefined, inquiryId: "inq-1" });
    expect(mocks.sendMessage.mock.calls[2][0].data.link).toBe(
      "https://kos.test/admin/inquiries/inq-1"
    );
  });

  it("sends every time without a dedupe key", async () => {
    mocks.teamRecipients.mockResolvedValue(["ops@kos.test"]);
    await alertTeam({ ...alert, dedupeKey: undefined });
    await alertTeam({ ...alert, dedupeKey: undefined });
    const [a, b] = mocks.sendMessage.mock.calls.map(([m]) => m.dedupeKey);
    expect(a).toMatch(/^team:not_confirmed:[0-9a-f-]{36}:to:ops@kos\.test$/);
    expect(a).not.toBe(b);
  });

  it("sends nothing when there's nobody to alert", async () => {
    mocks.teamRecipients.mockResolvedValue([]);
    await alertTeam(alert);
    expect(mocks.sendMessage).not.toHaveBeenCalled();
  });

  it("never throws", async () => {
    mocks.teamRecipients.mockRejectedValue(new Error("db down"));
    await expect(alertTeam(alert)).resolves.toBeUndefined();
  });
});
