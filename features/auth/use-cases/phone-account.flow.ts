import { APIError } from "better-auth/api";

import { DEACTIVATED_MESSAGE, isDeactivatedCode } from "@/features/auth/deactivated";
import { linkCustomerToUser } from "@/features/customers/use-cases";
import { userService } from "@/features/users/user.service";
import { systemActor } from "@/shared/lib/auth/actor";
import { auth } from "@/shared/lib/auth/auth";
import { createPhoneBookingProof } from "@/shared/lib/auth/phone-booking-proof";
import { UserFacingError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";

/**
 * The steps both phone sign-in flows share. Phone numbers aren't unique and
 * anyone can type any number into a profile, so only an account that has
 * VERIFIED the number is ever signed in, and a number verified on two
 * accounts is refused rather than guessed.
 */

/** The one account that verified this number, or null; refuses a shared number. */
export async function verifiedAccountFor(phone: string): Promise<{ id: string } | null> {
  const accounts = await userService.findVerifiedPhoneAccounts(phone);
  if (accounts.length > 1) {
    throw new UserFacingError(
      "This number is on more than one account. Sign in with your email instead.",
      409
    );
  }
  return accounts[0] ?? null;
}

/**
 * Sign in the account that verified this number, then link its customer. A
 * deactivated account is told so, in the words every way in uses.
 */
export async function signInVerifiedAccount(
  userId: string,
  phone: string,
  requestHeaders: Headers
): Promise<void> {
  try {
    await auth.api.signInPhoneBooking({
      body: { proof: createPhoneBookingProof(userId, phone) },
      headers: requestHeaders,
    });
  } catch (error) {
    if (error instanceof APIError && isDeactivatedCode(error.body?.code)) {
      throw new UserFacingError(DEACTIVATED_MESSAGE, 403);
    }
    console.error("Phone sign-in failed:", error);
    throw new UserFacingError("Could not sign you in. Try email instead.");
  }
  await linkCustomer(userId);
}

/**
 * The account's customer, linked by its verified email (rule 2.2). A phone
 * alone never links one: numbers are shared and typed by hand, so a texted
 * code proves the phone, not whose trips they are. Never fails the sign-in.
 */
export async function linkCustomer(userId: string): Promise<void> {
  try {
    await runUseCase(linkCustomerToUser, { userId }, systemActor("phone sign-in"));
  } catch (error) {
    console.error("Linking the customer after a phone sign-in failed:", error);
  }
}
