import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A deleted guest's Resend contact, with Resend stood in: when it goes, and when it's left alone. */
const contacts = vi.hoisted(() => ({ get: vi.fn(), remove: vi.fn() }));

vi.mock("@/shared/lib/services/resend.client", () => ({ getResend: () => ({ contacts }) }));

const { forgetInResendFlow } = await import("./forget-in-resend.flow");

const robin = { resendContactId: "rc_1", email: "robin@example.com" };
const found = (unsubscribed: boolean, email = "robin@example.com") => ({
  data: { id: "rc_1", email, unsubscribed },
  error: null,
});
const failed = (name: string, statusCode: number) => ({
  data: null,
  error: { name, statusCode, message: `${name}.` },
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.stubEnv("VERCEL_ENV", "production");
  contacts.get.mockResolvedValue(found(false));
  contacts.remove.mockResolvedValue({ data: { deleted: true }, error: null });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("forgetInResendFlow", () => {
  it("removes the contact on the live site", async () => {
    await forgetInResendFlow(robin);
    expect(contacts.remove.mock.calls).toEqual([[{ id: "rc_1" }]]);
  });

  it("never touches a real person's contact off the live site, only a test address's", async () => {
    for (const env of ["preview", "development", ""]) {
      vi.stubEnv("VERCEL_ENV", env);
      await forgetInResendFlow(robin);
      await forgetInResendFlow({ ...robin, email: null });
    }
    expect(contacts.get).not.toHaveBeenCalled();

    // Given a test address here, but the id is still the live contact's: a real person's.
    const tester = { ...robin, email: "delivered+robin@resend.dev" };
    await forgetInResendFlow(tester);
    expect(contacts.get).toHaveBeenCalledTimes(1);
    expect(contacts.remove).not.toHaveBeenCalled();

    contacts.get.mockResolvedValue(found(false, tester.email));
    const work = forgetInResendFlow(tester);
    await vi.runAllTimersAsync();
    await work;
    expect(contacts.remove.mock.calls).toEqual([[{ id: "rc_1" }]]);
  });

  it("leaves one Resend has as unsubscribed, which keeps them from being emailed", async () => {
    contacts.get.mockResolvedValue(found(true));
    await forgetInResendFlow(robin);
    expect(contacts.remove).not.toHaveBeenCalled();
  });

  it("is done when Resend has no such contact", async () => {
    contacts.get.mockResolvedValue(failed("not_found", 404));
    await forgetInResendFlow(robin);
    expect(contacts.get).toHaveBeenCalledTimes(1);
    expect(contacts.remove).not.toHaveBeenCalled();
  });

  it("tries again when Resend is busy", async () => {
    contacts.get.mockResolvedValueOnce(failed("rate_limit_exceeded", 429));
    contacts.remove.mockResolvedValueOnce(failed("application_error", 500));
    const work = forgetInResendFlow(robin);
    await vi.runAllTimersAsync();
    await work;
    expect(contacts.get).toHaveBeenCalledTimes(3);
    expect(contacts.remove).toHaveBeenCalledTimes(2);
  });

  it("names the contact, never the address, when Resend keeps refusing", async () => {
    contacts.remove.mockResolvedValue(failed("restricted_api_key", 401));
    const work = forgetInResendFlow(robin).then(
      () => null,
      (e: Error) => e.message
    );
    await vi.runAllTimersAsync();
    expect(await work).toBe(
      "Resend still has a deleted guest's contact (rc_1): restricted_api_key."
    );
    expect(contacts.remove).toHaveBeenCalledTimes(3);
  });
});
