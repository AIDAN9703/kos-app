import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccessChange } from "./access-change";

/**
 * alertAccessChange: one team email per super admin (read from the logins,
 * never ADMIN_ALERT_EMAIL), the old address's own copy on an email change,
 * nothing for a change that isn't a staff or broker login's, and never a
 * throw, so the access change it follows always stands.
 */

const mocks = vi.hoisted(() => ({
  superAdminEmails: vi.fn(),
  sendMessage: vi.fn(),
}));

vi.mock("@/database/client", () => ({ db: { name: "db" } }));
vi.mock("@/shared/lib/utils/base-url", () => ({ getBaseUrl: () => "https://kos.test" }));
vi.mock("./queries/messages.reads", () => ({ superAdminEmails: mocks.superAdminEmails }));
vi.mock("./send", () => ({ sendMessage: mocks.sendMessage }));

const { alertAccessChange } = await import("./access-alerts");

const change = (over: Partial<AccessChange> = {}): AccessChange => ({
  kind: "access",
  person: { id: "user-1", name: "Dana Reyes", email: "dana@example.com" },
  by: { name: "Robin Diaz", email: "robin@example.com" },
  before: ["admin"],
  after: ["ops"],
  at: new Date("2026-12-22T20:05:00Z"),
  ...over,
});

const sent = () =>
  mocks.sendMessage.mock.calls.map(([m]) => ({
    to: m.to.address,
    key: m.dedupeKey,
    subject: m.data.subject,
  }));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.superAdminEmails.mockResolvedValue(["robin@example.com", "sam@example.com"]);
  mocks.sendMessage.mockResolvedValue("sent");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  // Set, and still nobody there is emailed: the super admins come from the logins.
  vi.stubEnv("ADMIN_ALERT_EMAIL", "ops@kos.test");
});
afterEach(() => vi.unstubAllEnvs());

describe("alertAccessChange", () => {
  it("emails every super admin as team mail, each its own row, linking Workspace members", async () => {
    await expect(alertAccessChange(change())).resolves.toEqual(["sent", "sent"]);
    expect(mocks.superAdminEmails).toHaveBeenCalledWith({ name: "db" });
    const rows = sent();
    expect(rows.map((r) => r.to)).toEqual(["robin@example.com", "sam@example.com"]);
    expect(rows[0].key).toMatch(/^team:access_changed:user-1:[0-9a-f-]{36}:to:robin@example\.com$/);
    expect(rows[1].key.replace(/:to:.*$/, "")).toBe(rows[0].key.replace(/:to:.*$/, ""));
    expect(mocks.sendMessage.mock.calls[0][0]).toMatchObject({
      channel: "EMAIL",
      template: "team.alert",
      audience: "team",
      links: {},
      data: {
        kind: "access_changed",
        subject: "Access change: Dana Reyes changed from Admin to Operations",
        link: "https://kos.test/admin/settings/members",
      },
    });
  });

  it("sends the old address its own copy on an email change, when it was confirmed", async () => {
    await alertAccessChange(
      change({
        kind: "email",
        after: ["admin"],
        newEmail: "dana.r@example.com",
        oldEmailConfirmed: true,
      })
    );
    expect(sent()).toEqual([
      expect.objectContaining({ to: "robin@example.com" }),
      expect.objectContaining({ to: "sam@example.com" }),
      expect.objectContaining({
        to: "dana@example.com",
        subject: "Your KOS Yachts sign-in email was changed",
      }),
    ]);
    expect(mocks.sendMessage.mock.calls[2][0]).toMatchObject({
      audience: "team",
      to: { address: "dana@example.com", name: "Dana Reyes" },
    });
    expect(mocks.sendMessage.mock.calls[2][0].data.link).toBeUndefined();
  });

  it("warns only the founders when the old address was never confirmed", async () => {
    await alertAccessChange(
      change({ kind: "email", after: ["admin"], newEmail: "dana.r@example.com" })
    );
    expect(sent()).toEqual([
      expect.objectContaining({ to: "robin@example.com" }),
      expect.objectContaining({ to: "sam@example.com" }),
    ]);
  });

  it("sends nothing for a guest's login or a save that changed nothing", async () => {
    await expect(
      alertAccessChange(change({ kind: "deleted", before: ["customer"], after: [] }))
    ).resolves.toEqual([]);
    await expect(alertAccessChange(change({ after: ["admin"] }))).resolves.toEqual([]);
    expect(mocks.superAdminEmails).not.toHaveBeenCalled();
    expect(mocks.sendMessage).not.toHaveBeenCalled();
  });

  it("never throws: a failed read or send is logged and ends the list with failed", async () => {
    mocks.superAdminEmails.mockRejectedValueOnce(new Error("database down"));
    await expect(alertAccessChange(change())).resolves.toEqual(["failed"]);
    mocks.sendMessage.mockResolvedValueOnce("sent").mockRejectedValueOnce(new Error("boom"));
    await expect(alertAccessChange(change())).resolves.toEqual(["sent", "failed"]);
    expect(console.error).toHaveBeenCalledTimes(2);
  });

  it("logs it when there's nobody to tell", async () => {
    mocks.superAdminEmails.mockResolvedValue([]);
    await expect(alertAccessChange(change())).resolves.toEqual([]);
    expect(console.warn).toHaveBeenCalledTimes(1);
  });
});
