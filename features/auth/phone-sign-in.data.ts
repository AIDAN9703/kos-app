import "server-only";

import { headers } from "next/headers";
import { z, type ZodType, type ZodTypeDef } from "zod";

import {
  completePhoneSignUpFlow,
  sendPhoneCodeFlow,
  verifyPhoneCodeFlow,
  type PhoneCodeResult,
} from "@/features/auth/use-cases";
import { auth } from "@/shared/lib/auth/auth";
import {
  CODES_PER_ADDRESS,
  codeSendKey,
  takeSend,
  TEXT_CODES_PER_CALLER,
} from "@/shared/lib/auth/code-limit";
import { verifyPhoneSignUpProof } from "@/shared/lib/auth/phone-booking-proof";
import { InvalidFields, invalidFieldsFrom, UserFacingError } from "@/shared/lib/errors";
import { formatPhoneNumberE164 } from "@/shared/lib/utils/general-utils";
import { checkRateLimit, getClientIp } from "@/shared/lib/utils/rate-limit";

/**
 * Phone sign-in doors: the booking flow's "text me a code". Each throttles,
 * validates, then makes one flow call. The code is checked with Twilio
 * exactly once (verifyPhoneCodeFlow); a known number signs straight in, a new
 * one gets a short-lived sign-up proof to finish creating the account
 * (completePhoneSignUpFlow).
 */

const TEN_MINUTES = 10 * 60 * 1000;
/** A sign-up proof's lifetime (phone-booking-proof.ts). */
const FIFTEEN_MINUTES = 15 * 60 * 1000;

/** A typed number as E.164 (+13055550100), the way verified numbers are stored. */
const phoneInput = z
  .string()
  .trim()
  .min(1, "Enter your phone number")
  .transform((phone) => formatPhoneNumberE164(phone));

const codeInput = z.object({
  phone: phoneInput,
  code: z.string().trim().min(1, "Enter your phone number and code"),
});

const filledIn = z.string().trim().min(1, "Please fill in all fields");
const signUpInput = z.object({
  proof: z.string(),
  firstName: filledIn,
  lastName: filledIn,
  email: filledIn.toLowerCase().email("Enter a valid email"),
});

/** Parsed input, or InvalidFields whose message is the first problem (it shows as a toast). */
function parse<T>(schema: ZodType<T, ZodTypeDef, unknown>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (result.success) return result.data;
  const fields = invalidFieldsFrom(result.error);
  throw new InvalidFields(fields.fieldErrors, result.error.issues[0]?.message ?? fields.message);
}

/**
 * Text a sign-in code ("Send a new code" too). SMS costs real money, so it's
 * limited per caller, then per number, in the count every server shares
 * (code-limit.ts). A caller over its limit doesn't use up the number's.
 */
export async function sendSignInCode(rawPhone: string): Promise<void> {
  const phone = parse(phoneInput, rawPhone);
  const { adapter } = await auth.$context;
  const caller = codeSendKey("phone-caller", await getClientIp());
  const allowed =
    (await takeSend(adapter, caller, TEXT_CODES_PER_CALLER)).allowed &&
    (await takeSend(adapter, codeSendKey("phone", phone), CODES_PER_ADDRESS)).allowed;
  if (!allowed) {
    throw new UserFacingError(
      "Too many verification attempts. Please try again in a few minutes.",
      409
    );
  }

  await sendPhoneCodeFlow(phone);
}

/**
 * Check the code (throttled against guessing). A number with an account
 * signs in; a new number returns the proof completeSignUp needs.
 */
export async function verifySignInCode(
  rawPhone: string,
  rawCode: string
): Promise<PhoneCodeResult> {
  const { phone, code } = parse(codeInput, { phone: rawPhone, code: rawCode });
  const attempts = checkRateLimit(`otp-check:phone:${phone}`, { limit: 8, windowMs: TEN_MINUTES });
  if (!attempts.allowed) {
    throw new UserFacingError(
      "Too many attempts. Please request a new code in a few minutes.",
      409
    );
  }

  return verifyPhoneCodeFlow({ phone, code, requestHeaders: await headers() });
}

/**
 * Create the account for a number verified moments ago, then sign it in.
 * If an account verified the number in the meantime, that account signs in.
 * Throttled per proof and per caller: the answer says whether an email
 * already has an account, so one texted code mustn't check a list of them.
 */
export async function completeSignUp(
  signUpProof: string,
  profile: { firstName: string; lastName: string; email: string }
): Promise<void> {
  const { proof, ...fields } = parse(signUpInput, { ...profile, proof: signUpProof });
  // A proof that doesn't verify can't sign anyone up (the flow refuses it too),
  // and it mustn't become a limiter key: the text is the caller's, any length.
  const proven = verifyPhoneSignUpProof(proof);
  if (!proven) throw new UserFacingError("That code has expired. Request a new one.");
  // Keyed by the proof's signed id, so re-encodings of one proof share a count.
  const ip = await getClientIp();
  const perProof = checkRateLimit(`signup-complete:proof:${proven.id}`, {
    limit: 5,
    windowMs: FIFTEEN_MINUTES,
  });
  const perIp = checkRateLimit(`signup-complete:ip:${ip}`, { limit: 10, windowMs: TEN_MINUTES });
  if (!perProof.allowed || !perIp.allowed) {
    throw new UserFacingError(
      "Too many attempts. Please request a new code in a few minutes.",
      409
    );
  }

  await completePhoneSignUpFlow({ proof, profile: fields, requestHeaders: await headers() });
}
