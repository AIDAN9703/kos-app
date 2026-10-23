import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { checkVerification, sendSms, sendVerification } from "./twilio.service";

/**
 * Real texts go out only from production, or with ALLOW_REAL_SMS=1, and
 * Verify's sign-in codes follow the same rule: off production nothing reaches
 * Twilio, and the sign-in screen is told why.
 */

const TEXT_CODES_OFF =
  "Text codes are off outside production. Sign in with email, or set ALLOW_REAL_SMS=1.";

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("ALLOW_REAL_SMS", "");
  vi.stubEnv("TWILIO_ACCOUNT_SID", "AC_test");
  vi.stubEnv("TWILIO_AUTH_TOKEN", "token_test");
  vi.stubEnv("TWILIO_VERIFY_SERVICE_SID", "VA_test");
  vi.stubEnv("TWILIO_PHONE_NUMBER", "+13055550199");
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(
    new Response(JSON.stringify({ sid: "VE_1", status: "approved" }), { status: 201 })
  );
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "info").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Twilio Verify outside production", () => {
  it("sends no code and says why", async () => {
    expect(await sendVerification("+13055550100")).toEqual({
      success: false,
      error: TEXT_CODES_OFF,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("checks no code either", async () => {
    expect(await checkVerification("+13055550100", "123456")).toEqual({
      success: false,
      error: TEXT_CODES_OFF,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is off locally too (NODE_ENV, off Vercel)", async () => {
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("NODE_ENV", "development");
    expect((await sendVerification("+13055550100")).error).toBe(TEXT_CODES_OFF);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends with ALLOW_REAL_SMS=1", async () => {
    vi.stubEnv("ALLOW_REAL_SMS", "1");
    expect(await sendVerification("+13055550100")).toEqual({ success: true, sid: "VE_1" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain("/Verifications");
  });
});

describe("Twilio Verify in production", () => {
  beforeEach(() => vi.stubEnv("VERCEL_ENV", "production"));

  it("sends the code", async () => {
    expect(await sendVerification("+13055550100")).toEqual({ success: true, sid: "VE_1" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("checks the code", async () => {
    expect(await checkVerification("+13055550100", "123456")).toEqual({
      success: true,
      status: "approved",
    });
    expect(String(fetchMock.mock.calls[0][0])).toContain("/VerificationCheck");
  });
});

describe("plain texts", () => {
  it("are logged, not sent, outside production", async () => {
    expect(await sendSms("+13055550100", "Your trip is booked.")).toEqual({ success: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("go out in production", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    expect(await sendSms("+13055550100", "Your trip is booked.")).toEqual({ success: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
