import "server-only";

import { APIError } from "better-auth/api";
import { z } from "zod";

import { db } from "@/database/client";
import { profileUpdateSchema, type ProfileFormValues } from "@/features/_validation/validations";
import { findCustomerByUser } from "@/features/customers/queries/customers.reads";
import { linkCustomerToUser, recordConsent } from "@/features/customers/use-cases";
import * as profileService from "@/features/profile/profile.service";
import type {
  AccountUser,
  CaptainSummary,
  ContactPreferences,
} from "@/features/profile/profile.types";
import { guestActor } from "@/shared/lib/auth/actor";
import { auth } from "@/shared/lib/auth/auth";
import { displayName } from "@/shared/lib/auth/session-user";
import { getStripe } from "@/shared/lib/services/stripe.service";
import { runUseCase } from "@/shared/lib/use-case";
import {
  AccessDenied,
  InvalidFields,
  invalidFieldsFrom,
  UserFacingError,
} from "@/shared/lib/errors";
import { assertSignedIn, authRequestHeaders, hasRole } from "@/shared/lib/utils/auth-utils";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import { formatPhoneNumberE164 } from "@/shared/lib/utils/general-utils";
import { emailSchema, passwordSchema } from "@/shared/lib/validation/common";

/**
 * Profile data layer: the signed-in person's own account, how they hear from
 * KOS, and (for captains) assignments. Every function reads the person from
 * the session, never an id from the browser, so nobody can reach another
 * account's rows. Trips are features/trips/my-trips.data.ts.
 */

// ============================================================================
// READS
// ============================================================================

export async function getMyAccount(): Promise<AccountUser | null> {
  const me = await assertSignedIn();
  return profileService.getAccount(me.id);
}

/**
 * How the person hears from KOS, from their customer record: texts about
 * their trips (rule 14.1) and marketing email (14.2).
 */
export async function getMyContactPreferences(): Promise<ContactPreferences> {
  const me = await assertSignedIn();
  const customer = await findCustomerByUser(db, me.id);
  if (!customer) return { texts: false, textsStopped: false, marketing: false, hasCustomer: false };
  const marketing =
    customer.marketingConsentAt !== null &&
    (customer.marketingUnsubscribedAt === null ||
      customer.marketingUnsubscribedAt < customer.marketingConsentAt);
  return {
    texts: customer.smsConsentAt !== null && customer.smsOptedOutAt === null,
    textsStopped: customer.smsOptedOutAt !== null,
    marketing,
    hasCustomer: true,
  };
}

/** A captain's upcoming assignments and record. */
export async function getMyCaptainSummary(): Promise<CaptainSummary | null> {
  const me = await assertSignedIn();
  if (!hasRole(me, "captain")) throw new AccessDenied();
  return profileService.getCaptainSummary(me.id);
}

/** How the person can sign in, and on how many devices they're signed in. */
export async function getMySignIn(): Promise<{
  hasPassword: boolean;
  googleAccountId: string | null;
  deviceCount: number;
}> {
  const me = await assertSignedIn();
  // Counted directly: Better Auth's listSessions refuses sessions older than a day.
  // authRequestHeaders: after a password change replaced the session cookie,
  // the re-render's headers() still carries the old one.
  const [methods, deviceCount] = await Promise.all([
    auth.api.listUserAccounts({ headers: await authRequestHeaders() }),
    profileService.countActiveSessions(me.id),
  ]);
  return {
    hasPassword: methods.some((method) => method.providerId === "credential"),
    googleAccountId: methods.find((method) => method.providerId === "google")?.id ?? null,
    deviceCount,
  };
}

// ============================================================================
// ACCOUNT CHANGES
// ============================================================================

/** Same number regardless of formatting ("305-555-0100" vs "+13055550100"). */
function samePhone(a: string | null | undefined, b: string | null | undefined): boolean {
  return (a ? formatPhoneNumberE164(a) : null) === (b ? formatPhoneNumberE164(b) : null);
}

/**
 * Update any subset of the editable account fields. The merged record is
 * validated as a whole (so a required name can't be blanked), but only the
 * keys that were passed are written. Email changes go through
 * requestMyEmailChange, which confirms the new address first.
 */
export async function updateMyAccount(input: Partial<ProfileFormValues>): Promise<void> {
  const me = await assertSignedIn();
  const { email: _ignoredEmail, ...changes } = input;

  const current = await profileService.getAccount(me.id);
  if (!current) throw new UserFacingError("Account not found", 404);

  const parsed = profileUpdateSchema.safeParse({
    firstName: current.firstName,
    lastName: current.lastName,
    email: current.email,
    phoneNumber: current.phoneNumber,
    bio: current.bio,
    address: current.address,
    city: current.city,
    state: current.state,
    country: current.country,
    postalCode: current.postalCode,
    profileImage: current.profileImage,
    ...changes,
  });
  if (!parsed.success) throw invalidFieldsFrom(parsed.error);

  // Only what the caller sent; empty strings clear optional columns. Phones
  // are stored as +1XXXXXXXXXX: phone sign-in and booking matching look them
  // up that way.
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(changes) as (keyof ProfileFormValues)[]) {
    const value = parsed.data[key];
    patch[key] =
      value === "" ? null : key === "phoneNumber" && value ? formatPhoneNumberE164(value) : value;
  }
  if (Object.keys(patch).length === 0) return;

  // A new phone is unproven until it's verified again. Keeping the old flag
  // would let someone switch to another person's number and claim their
  // guest bookings.
  if (
    "phoneNumber" in patch &&
    !samePhone(patch.phoneNumber as string | null, current.phoneNumber)
  ) {
    patch.phoneVerified = false;
  }
  // The display name follows first + last name.
  if ("firstName" in patch || "lastName" in patch) {
    patch.name = displayName(
      "firstName" in patch ? (patch.firstName as string | null) : current.firstName,
      "lastName" in patch ? (patch.lastName as string | null) : current.lastName,
      current.email
    );
  }
  await profileService.updateAccount(me.id, patch);
}

/**
 * Change the sign-in email the safe way (Better Auth's change-email flow):
 * nothing changes until the person opens a link sent to the NEW address, and
 * a verified account first approves from its CURRENT address. An address that
 * already has an account gets the same answer, so this can't be used to
 * discover who has an account. Returns what to tell the person.
 */
export async function requestMyEmailChange(input: Partial<ProfileFormValues>): Promise<string> {
  const me = await assertSignedIn();
  const parsed = emailSchema.safeParse(input.email?.trim() ?? "");
  if (!parsed.success) {
    throw new InvalidFields({ email: [parsed.error.issues[0]?.message ?? "Enter a valid email"] });
  }
  const newEmail = parsed.data.toLowerCase();
  if (newEmail === me.email) return "That's already your email.";

  try {
    await auth.api.changeEmail({
      body: { newEmail, callbackURL: "/profile/settings?verified=1" },
      headers: await authRequestHeaders(),
    });
  } catch (error) {
    if (error instanceof APIError && error.body?.message)
      throw new UserFacingError(error.body.message);
    throw error;
  }
  return me.emailVerified
    ? `To keep your account safe, approve the change from your current email first. Then confirm ${newEmail}.`
    : `We sent a link to ${newEmail}. Your email changes once you open it.`;
}

const contactPreferencesSchema = z
  .object({ texts: z.boolean(), marketing: z.boolean() })
  .partial()
  .refine((v) => v.texts !== undefined || v.marketing !== undefined, "Nothing to change.");

export type ContactPreferencesInput = z.infer<typeof contactPreferencesSchema>;

/**
 * Turn texts or marketing email on or off. Consent lives on the person's
 * customer record, with when and how it was given (rules 14.1, 14.2); a
 * verified account without one gets it now. Marketing reaches Resend on the
 * next sync. A STOP reply can only be undone by texting START.
 */
export async function updateMyContactPreferences(input: ContactPreferencesInput): Promise<void> {
  const me = await assertSignedIn();
  const parsed = contactPreferencesSchema.safeParse(input);
  if (!parsed.success) throw new UserFacingError("That setting isn't valid.");
  const actor = guestActor(me);
  let customerId = (await findCustomerByUser(db, me.id))?.id ?? null;
  if (!customerId && me.emailVerified) {
    customerId = (await runUseCase(linkCustomerToUser, { userId: me.id }, actor)).customerId;
  }
  if (!customerId) {
    throw new UserFacingError("Verify your email first, so we know where to reach you.");
  }
  const changes = [
    parsed.data.texts === undefined ? null : { kind: "SMS" as const, given: parsed.data.texts },
    parsed.data.marketing === undefined
      ? null
      : { kind: "MARKETING_EMAIL" as const, given: parsed.data.marketing },
  ].filter((c): c is NonNullable<typeof c> => c !== null);
  for (const change of changes) {
    await runUseCase(recordConsent, { customerId, ...change, source: "profile settings" }, actor);
  }
}

const changePasswordSchema = z.object({
  // Empty when the account has no password yet (Google or phone sign-up).
  currentPassword: z.string().optional(),
  newPassword: passwordSchema,
});

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

/**
 * Change the password, or set a first one for accounts that sign in with
 * Google or a texted code. Changing it signs out every other device.
 */
export async function changeMyPassword(input: ChangePasswordInput): Promise<void> {
  await assertSignedIn();
  const parsed = changePasswordSchema.safeParse(input);
  if (!parsed.success) throw invalidFieldsFrom(parsed.error);

  const requestHeaders = await authRequestHeaders();
  const methods = await auth.api.listUserAccounts({ headers: requestHeaders });
  const hasPassword = methods.some((method) => method.providerId === "credential");
  const { currentPassword, newPassword } = parsed.data;
  if (hasPassword && !currentPassword) {
    throw new InvalidFields({ currentPassword: ["Enter your current password"] });
  }

  try {
    if (hasPassword) {
      await auth.api.changePassword({
        body: { currentPassword: currentPassword!, newPassword, revokeOtherSessions: true },
        headers: requestHeaders,
      });
    } else {
      await auth.api.setPassword({ body: { newPassword }, headers: requestHeaders });
    }
  } catch (error) {
    if (error instanceof APIError && error.body?.code === "INVALID_PASSWORD") {
      throw new InvalidFields(
        { currentPassword: ["That current password isn't right."] },
        "That current password isn't right."
      );
    }
    if (error instanceof APIError && error.body?.message)
      throw new UserFacingError(error.body.message);
    throw error;
  }
}

// ============================================================================
// RECEIPTS
// ============================================================================

/**
 * A Stripe billing portal session for the person's card payments and saved
 * cards. Only for someone who has paid by card: the Stripe customer is the
 * one their checkouts used (customer.stripe_customer_id). Returns its URL.
 */
export async function openMyBillingPortal(): Promise<string> {
  const me = await assertSignedIn("Sign in to see your payments.");
  const customer = await findCustomerByUser(db, me.id);
  if (!customer?.stripeCustomerId) {
    throw new UserFacingError(
      "You haven't paid by card yet. Every receipt is also emailed to you.",
      404
    );
  }
  const portal = await getStripe().billingPortal.sessions.create({
    customer: customer.stripeCustomerId,
    return_url: `${getBaseUrl()}/profile/trips`,
  });
  return portal.url;
}
