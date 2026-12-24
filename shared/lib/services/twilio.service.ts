/**
 * Twilio API client
 * - Verify API: OTP verification codes
 * - Messages API: SMS (e.g. proposal links)
 */

import { formatPhoneNumberE164 } from "../utils/general-utils";
import { withStopLine } from "@/shared/domain/sms";
import { isProductionDeployment } from "@/shared/lib/config";

/** Twilio's error for a number that replied STOP. */
const TWILIO_OPTED_OUT = 21610;

/** Refusals about the number itself: not a number, not a mobile one, not one we may text. */
const BAD_NUMBER = new Set([21211, 21217, 21265, 21408, 21421, 21612, 21614]);

/** How long one text may take to hand over before the answer counts as lost. */
const SEND_TIMEOUT_MS = 15_000;

/**
 * Real texts go out only from the production deployment (the same rule as the
 * Stripe keys in shared/lib/config.ts), or anywhere with ALLOW_REAL_SMS=1.
 * Dev and preview log the text instead, so a test never texts a guest. Verify's
 * sign-in codes follow the same rule, but aren't logged: Twilio makes the code.
 * Read on every call, so a test or a redeploy changes it without a restart.
 */
const smsIsLive = () => process.env.ALLOW_REAL_SMS === "1" || isProductionDeployment();

/** What the sign-in screen says when Verify is off (outside production). */
const TEXT_CODES_OFF =
  "Text codes are off outside production. Sign in with email, or set ALLOW_REAL_SMS=1.";

export interface SmsResult {
  success: boolean;
  /** Twilio's id for the text: the status it reports later names it. */
  sid?: string;
  error?: string;
  /** The number replied STOP, so Twilio refused it. */
  optedOut?: boolean;
  /** Twilio's answer never came: the text may have gone out, so it isn't sent again. */
  unknown?: boolean;
  /** The number can't get texts, so another try would fail too. */
  badNumber?: boolean;
}

export interface SmsOptions {
  /** Where Twilio reports what became of it (app/api/webhook/twilio/status). */
  statusCallback?: string;
  /** Twilio gives up on it after this long, so a delayed one doesn't arrive at night. */
  validSeconds?: number;
}

/**
 * Whether offers can go by text: only through the messaging service, whose registration covers
 * them. A number on its own (TWILIO_PHONE_NUMBER) doesn't count.
 */
export function offerTextsAreSetUp(): boolean {
  const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_MESSAGING_SERVICE_SID } = process.env;
  return Boolean(TWILIO_ACCOUNT_SID && TWILIO_AUTH_TOKEN && TWILIO_MESSAGING_SERVICE_SID);
}

/**
 * Send an SMS message (Twilio Messages API)
 * Requires TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN, and who it's from: the messaging
 * service whose registration covers the number (TWILIO_MESSAGING_SERVICE_SID), else the
 * number itself (TWILIO_PHONE_NUMBER).
 * Callers check the guest agreed to texts first (rule 14.1).
 */
export async function sendSms(
  to: string,
  body: string,
  options: SmsOptions = {}
): Promise<SmsResult> {
  let handedOver = false;
  try {
    const text = withStopLine(body);
    if (!smsIsLive()) {
      console.info(`[dev] Text not sent to ${to} (set ALLOW_REAL_SMS=1 to send):\n${text}`);
      return { success: true };
    }

    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    const service = process.env.TWILIO_MESSAGING_SERVICE_SID;
    const fromNumber = process.env.TWILIO_PHONE_NUMBER;

    if (!accountSid || !authToken || !(service || fromNumber)) {
      console.warn(
        "Twilio SMS not configured (missing TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, or both TWILIO_MESSAGING_SERVICE_SID and TWILIO_PHONE_NUMBER)"
      );
      return { success: false, error: "SMS not configured" };
    }

    const formattedTo = formatPhoneNumberE164(to);
    if (!formattedTo) {
      return { success: false, error: "Invalid phone number" };
    }

    const auth = Buffer.from(`${accountSid}:${authToken}`).toString("base64");
    handedOver = true;
    const response = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
      {
        method: "POST",
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization: `Basic ${auth}`,
        },
        body: new URLSearchParams({
          To: formattedTo,
          ...(service ? { MessagingServiceSid: service } : { From: fromNumber ?? "" }),
          Body: text,
          ...(options.statusCallback ? { StatusCallback: options.statusCallback } : {}),
          ...(options.validSeconds ? { ValidityPeriod: String(options.validSeconds) } : {}),
        }).toString(),
      }
    );

    // 503 is Twilio turning it away; any other 5xx may have come after it was taken.
    if (response.status >= 500 && response.status !== 503) throw new Error(`Twilio ${response.status}`);
    const data = await response.json();
    if (response.ok) {
      return { success: true, sid: data.sid };
    }
    if (data.code === TWILIO_OPTED_OUT) {
      return { success: false, optedOut: true, error: "This number opted out of texts" };
    }
    if (BAD_NUMBER.has(data.code)) {
      return { success: false, badNumber: true, error: data.message || "Not a mobile number" };
    }
    console.error("Twilio SMS error:", data);
    return { success: false, error: data.message || "Failed to send SMS" };
  } catch (error) {
    console.error("Error sending SMS:", error);
    return handedOver
      ? { success: false, unknown: true, error: "Twilio didn't answer: the text may have gone out" }
      : { success: false, error: "Failed to send SMS" };
  }
}

/**
 * Texts a verification code to the provided phone number. Outside production
 * without ALLOW_REAL_SMS=1 nothing is sent, and the error says so (smsIsLive).
 *
 * @param phoneNumber - The phone number to send the verification code to
 * @returns A promise that resolves to the Twilio API response
 */
export const sendVerification = async (
  phoneNumber: string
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
          Channel: "sms",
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
