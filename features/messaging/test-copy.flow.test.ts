import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  deliverEmail: vi.fn(),
  env: { production: false, allowRealEmail: false, allowRealSms: false, adminAlertEmail: null },
}));
vi.mock("server-only", () => ({}));
vi.mock("@/shared/lib/services/email-transport", () => ({
  deliverEmail: m.deliverEmail,
  MAIL_FROM: "KOS Yachts <hello@example.com>",
}));
vi.mock("./env", () => ({ messagingEnv: () => m.env }));

import { sendTestCopyFlow } from "./test-copy.flow";

beforeEach(() => {
  m.deliverEmail.mockReset().mockResolvedValue({ id: "1" });
  m.env = { production: false, allowRealEmail: false, allowRealSms: false, adminAlertEmail: null };
});

describe("sendTestCopyFlow (Settings > Automated emails)", () => {
  it("sends the sample to a test inbox, marked as a test", async () => {
    await sendTestCopyFlow({ template: "guest.trip_details", to: "delivered@resend.dev" });
    expect(m.deliverEmail).toHaveBeenCalledOnce();
    const sent = m.deliverEmail.mock.calls[0][0];
    expect(sent.to).toBe("delivered@resend.dev");
    expect(sent.subject).toMatch(/^\[Test\] /);
    expect(sent.idempotencyKey).toMatch(/^test-copy:/);
  });

  it("carries the file the email says is attached", async () => {
    await sendTestCopyFlow({ template: "captain.trip_assigned", to: "delivered@resend.dev" });
    expect(m.deliverEmail.mock.calls[0][0].attachments).toHaveLength(1);
  });

  it("refuses a real person's address off the live site, and sends nothing", async () => {
    await expect(
      sendTestCopyFlow({ template: "guest.trip_details", to: "maria@example.com" })
    ).rejects.toThrow("Test emails from this test site can only be sent to the team alert inbox");
    expect(m.deliverEmail).not.toHaveBeenCalled();
  });

  it("sends to the typed address on the live site", async () => {
    m.env = { ...m.env, production: true };
    await sendTestCopyFlow({ template: "guest.trip_details", to: "sam@example.com" });
    expect(m.deliverEmail.mock.calls[0][0].to).toBe("sam@example.com");
  });

  it("says so plainly when the email service refuses it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.deliverEmail.mockRejectedValue(new Error("422"));
    await expect(
      sendTestCopyFlow({ template: "guest.trip_details", to: "delivered@resend.dev" })
    ).rejects.toThrow("The email service rejected the test.");
  });
});
