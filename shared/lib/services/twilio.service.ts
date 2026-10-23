/**
 * Twilio API client
 * - Verify API: OTP verification codes
 * - Messages API: SMS (e.g. proposal links)
 */

import { formatPhoneNumberE164 } from "../utils/general-utils";

/** Every text ends with this. Twilio itself handles STOP and HELP replies. */
const STOP_LINE = "Reply STOP to opt out.";

/** Twilio's error for a number that replied STOP. */
const TWILIO_OPTED_OUT = 21610;

/**
 * Real texts go out only from the production deployment (the same rule as the
 * Stripe keys in shared/lib/config.ts), or anywhere with ALLOW_REAL_SMS=1.
 * Dev and preview log the text instead, so a test never texts a guest. Verify's
 * sign-in codes follow the same rule, but aren't logged: Twilio makes the code.
 * Read on every call, so a test or a redeploy changes it without a restart.
 */
const smsIsLive = () =>
  process.env.ALLOW_REAL_SMS === "1" ||
  (process.env.VERCEL_ENV
    ? process.env.VERCEL_ENV === "production"
    : process.env.NODE_ENV === "production");

/** What the sign-in screen says when Verify is off (outside production). */
const TEXT_CODES_OFF =
  "Text codes are off outside production. Sign in with email, or set ALLOW_REAL_SMS=1.";

/**
 * Send an SMS message (Twilio Messages API)
 * Requires TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER
 * Callers check the guest agreed to texts first (rule 14.1). `optedOut`:
 * the number replied STOP, so Twilio refused it.
 */
export async function sendSms(
  to: string,
  body: string
): Promise<{ success: boolean; error?: string; optedOut?: boolean }> {
  try {
    const text = body.trimEnd().endsWith(STOP_LINE) ? body : `${body.trimEnd()}\n${STOP_LINE}`;
    if (!smsIsLive()) {
      console.info(`[dev] Text not sent to ${to} (set ALLOW_REAL_SMS=1 to send):\n${text}`);
      return { success: true };
    }

    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    const fromNumber = process.env.TWILIO_PHONE_NUMBER;

    if (!accountSid || !authToken || !fromNumber) {
      console.warn(
        "Twilio SMS not configured (missing TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, or TWILIO_PHONE_NUMBER)"
      );
      return { success: false, error: "SMS not configured" };
    }

    const formattedTo = formatPhoneNumberE164(to);
    if (!formattedTo) {
      return { success: false, error: "Invalid phone number" };
    }

    const auth = Buffer.from(`${accountSid}:${authToken}`).toString("base64");
    const response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization: `Basic ${auth}`,
        },
        body: new URLSearchParams({
          To: formattedTo,
          From: fromNumber,
          Body: text,
        }).toString(),
      }
    );

    const data = await response.json();
    if (response.ok) {
      return { success: true };
    }
    if (data.code === TWILIO_OPTED_OUT) {
      return { success: false, optedOut: true, error: "This number opted out of texts" };
    }
    console.error("Twilio SMS error:", data);
    return { success: false, error: data.message || "Failed to send SMS" };
  } catch (error) {
    console.error("Error sending SMS:", error);
    return { success: false, error: "Failed to send SMS" };
  }
}

/**
 * Sends a verification code to the provided phone number. Outside production
 * without ALLOW_REAL_SMS=1 nothing is sent, and the error says so (smsIsLive).
 *
 * @param phoneNumber - The phone number to send the verification code to
 * @param channel - The channel to use for verification (sms, call, email, whatsapp)
 * @returns A promise that resolves to the Twilio API response
 */
export const sendVerification = async (
  phoneNumber: string,
  channel: "sms" | "call" | "email" | "whatsapp" = "sms"
): Promise<{ success: boolean; error?: string; sid?: string }> => {
  try {
    if (!smsIsLive()) {
      console.info(
        `[dev] Verification code not sent to ${phoneNumber} (set ALLOW_REAL_SMS=1 to send)`
      );
      return { success: false, error: TEXT_CODES_OFF };
    }
    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    const serviceSid = process.env.TWILIO_VERIFY_SERVICE_SID;

    // Format the phone number to E.164 format
    const formattedPhoneNumber = formatPhoneNumberE164(phoneNumber);

    // Create Basic Auth header
    const auth = Buffer.from(`${accountSid}:${authToken}`).toString("base64");

    const response = await fetch(
      `https://verify.twilio.com/v2/Services/${serviceSid}/Verifications`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization: `Basic ${auth}`,
        },
        body: new URLSearchParams({
          To: formattedPhoneNumber,
          Channel: channel,
        }).toString(),
      }
    );

    const data = await response.json();

    if (response.ok) {
      return {
        success: true,
        sid: data.sid,
      };
    } else {
      console.error("Twilio API error:", data);
      return {
        success: false,
        error: data.message || "Failed to send verification code",
      };
    }
  } catch (error) {
    console.error("Error sending verification:", error);
    return {
      success: false,
      error: "Failed to send verification code",
    };
  }
};

/**
 * Checks a verification code against the code sent to the provided phone number.
 * Off wherever sendVerification is: no code went out, so none is checked.
 *
 * @param phoneNumber - The phone number the verification code was sent to
 * @param code - The verification code to check
 * @returns A promise that resolves to the Twilio API response
 */
export const checkVerification = async (
  phoneNumber: string,
  code: string
): Promise<{ success: boolean; status?: string; error?: string }> => {
  try {
    if (!smsIsLive()) return { success: false, error: TEXT_CODES_OFF };
    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    const serviceSid = process.env.TWILIO_VERIFY_SERVICE_SID;

    // Format the phone number to E.164 format
    const formattedPhoneNumber = formatPhoneNumberE164(phoneNumber);

    // Create Basic Auth header
    const auth = Buffer.from(`${accountSid}:${authToken}`).toString("base64");

    const response = await fetch(
      `https://verify.twilio.com/v2/Services/${serviceSid}/VerificationCheck`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization: `Basic ${auth}`,
        },
        body: new URLSearchParams({
          To: formattedPhoneNumber,
          Code: code,
        }).toString(),
      }
    );

    const data = await response.json();

    if (response.ok) {
      return {
        success: data.status === "approved",
        status: data.status,
      };
    } else {
      console.error("Twilio API error:", data);
      return {
        success: false,
        error: data.message || "Failed to check verification code",
      };
    }
  } catch (error) {
    console.error("Error checking verification:", error);
    return {
      success: false,
      error: "Failed to check verification code",
    };
  }
};
