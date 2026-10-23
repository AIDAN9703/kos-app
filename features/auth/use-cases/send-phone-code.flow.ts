import { UserFacingError } from "@/shared/lib/errors";
import { sendVerification } from "@/shared/lib/services/twilio.service";

/**
 * Text a sign-in code to an E.164 number (Twilio Verify). Outside production
 * nothing is sent unless ALLOW_REAL_SMS=1, and the person is told so.
 * The caller throttles first: each code costs real money.
 */
export async function sendPhoneCodeFlow(phone: string): Promise<void> {
  const result = await sendVerification(phone, "sms");
  if (!result.success) {
    throw new UserFacingError(result.error || "Failed to send verification code");
  }
}
