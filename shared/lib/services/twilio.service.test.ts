import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { checkVerification, offerTextsAreSetUp, sendSms, sendVerification } from "./twilio.service";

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

  describe("in production", () => {
    const answer = (body: object, status: number) =>
      fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));
    const posted = () =>
      Object.fromEntries(new URLSearchParams(String(fetchMock.mock.calls[0][1].body)));

    beforeEach(() => {
      vi.stubEnv("VERCEL_ENV", "production");
      vi.stubEnv("TWILIO_MESSAGING_SERVICE_SID", "");
      vi.spyOn(console, "error").mockImplementation(() => {});
      vi.spyOn(console, "warn").mockImplementation(() => {});
      answer({ sid: "SM_1" }, 201);
    });

    it("go out from the number, and say Twilio's id", async () => {
      expect(await sendSms("305-555-0100", "Your trip is booked.")).toEqual({
        success: true,
        sid: "SM_1",
      });
      expect(posted()).toEqual({
        To: "+13055550100",
        From: "+13055550199",
        Body: "Your trip is booked.\nReply STOP to opt out.",
      });
    });

    it("go out through the messaging service once there is one, with or without a number", async () => {
      vi.stubEnv("TWILIO_MESSAGING_SERVICE_SID", "MG_test");
      vi.stubEnv("TWILIO_PHONE_NUMBER", "");
      expect((await sendSms("+13055550100", "Hi")).success).toBe(true);
      expect(posted()).toMatchObject({ MessagingServiceSid: "MG_test" });
      expect(posted()).not.toHaveProperty("From");
    });

    it("need one of the two", async () => {
      vi.stubEnv("TWILIO_PHONE_NUMBER", "");
      expect(await sendSms("+13055550100", "Hi")).toEqual({
        success: false,
        error: "SMS not configured",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("say where to report back, and when to give up", async () => {
      const statusCallback = "https://www.example.com/api/webhook/twilio/status?m=msg-1";
      await sendSms("+13055550100", "Hi", { statusCallback, validSeconds: 900 });
      expect(posted()).toMatchObject({ StatusCallback: statusCallback, ValidityPeriod: "900" });
      fetchMock.mockClear();
      answer({ sid: "SM_2" }, 201);
      await sendSms("+13055550100", "Hi");
      expect(posted()).not.toHaveProperty("StatusCallback");
      expect(posted()).not.toHaveProperty("ValidityPeriod");
    });

    it("may have gone out after a server error, except a 503, which turned them away", async () => {
      answer({}, 500);
      expect(await sendSms("+13055550100", "Hi")).toMatchObject({ success: false, unknown: true });
      answer({ message: "Service unavailable" }, 503);
      expect(await sendSms("+13055550100", "Hi")).toEqual({
        success: false,
        error: "Service unavailable",
      });
    });

    it("tell a STOP and a refusal apart from an answer that never came", async () => {
      answer({ code: 21610 }, 400);
      expect(await sendSms("+13055550100", "Hi")).toMatchObject({ optedOut: true });
      answer({ code: 21614, message: "Not a mobile number" }, 400);
      expect(await sendSms("+13055550100", "Hi")).toEqual({
        success: false,
        badNumber: true,
        error: "Not a mobile number",
      });
      answer({ code: 20003, message: "Authenticate" }, 401);
      expect(await sendSms("+13055550100", "Hi")).toEqual({
        success: false,
        error: "Authenticate",
      });
      fetchMock.mockRejectedValue(new Error("socket hang up"));
      expect(await sendSms("+13055550100", "Hi")).toMatchObject({ success: false, unknown: true });
    });
  });
});

describe("offers by text", () => {
  it("need the messaging service: a number on its own isn't registered for them", () => {
    vi.stubEnv("TWILIO_MESSAGING_SERVICE_SID", "");
    expect(offerTextsAreSetUp()).toBe(false);
    vi.stubEnv("TWILIO_MESSAGING_SERVICE_SID", "MG_test");
    expect(offerTextsAreSetUp()).toBe(true);
    vi.stubEnv("TWILIO_AUTH_TOKEN", "");
    expect(offerTextsAreSetUp()).toBe(false);
  });
});
