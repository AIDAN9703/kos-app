import "server-only";

import { cache } from "react";
import { APIError } from "better-auth/api";
import { z } from "zod";

import { db } from "@/database/client";
import { accountDetailsSchema, type AccountDetailsInput } from "@/features/auth/auth.validation";
import { profileUpdateSchema, type ProfileFormValues } from "@/features/profile/profile.validation";
import { findCustomerByUser, getCustomer } from "@/features/customers/queries/customers.reads";
import {
  findOrCreateCustomer,
  linkCustomerToUser,
  nameCustomerFromAccount,
  phoneCustomerFromAccount,
  recordConsent,
} from "@/features/customers/use-cases";
import {
  newsSwitchIsOn,
  PROFILE_CONSENT_SOURCE,
  worksWithKos,
} from "@/features/marketing/domain/mailable";
import { offerTextsSwitchAgreement } from "@/features/marketing/domain/text-words";
import { isSameNumber } from "@/features/marketing/domain/textable";
import { marketingStanding } from "@/features/marketing/queries/contacts.reads";
import * as profileService from "@/features/profile/profile.service";
import type {
  AccountUser,
  CaptainAssignment,
  CaptainSummary,
  ContactPreferences,
} from "@/features/profile/profile.types";
import { openBillingPortalFlow } from "@/features/profile/use-cases";
import { missingDetails } from "@/shared/lib/auth/account-details";
import { guestActor } from "@/shared/lib/auth/actor";
import { auth } from "@/shared/lib/auth/auth";
import { displayName, type SessionUser } from "@/shared/lib/auth/session-user";
import { runUseCase } from "@/shared/lib/use-case";
import {
  AccessDenied,
  InvalidFields,
  invalidFieldsFrom,
  UserFacingError,
} from "@/shared/lib/errors";
import { assertSignedIn, authRequestHeaders, hasRole } from "@/shared/lib/utils/auth-utils";
import {
  formatPhoneNumberE164,
  formatPhoneNumberForDisplay,
} from "@/shared/lib/utils/general-utils";
import { passwordSchema } from "@/shared/lib/validation/common";

/**
 * Profile data layer: the signed-in person's own account, how they hear from
 * KOS, and (for captains and crew) assignments. Every function reads the person from
 * the session, never an id from the browser, so nobody can reach another
 * account's rows. Trips are features/trips/my-trips.data.ts.
 */

// ============================================================================
// READS
// ============================================================================

/** The signed-in person's account. Read once per request: the layout and the page both ask. */
export const getMyAccount = cache(async (): Promise<AccountUser | null> => {
  const me = await assertSignedIn();
  return profileService.getAccount(me.id);
});

/** The News switch for someone with no customer record yet: nothing said, so on unless they work with KOS. */
const NOTHING_SAID = {
  marketingConsentAt: null,
  marketingConsentSource: null,
  marketingUnsubscribedAt: null,
};

/**
 * How the person hears from KOS, from their customer record: texts about
 * their trips (rule 14.1) and offers by text (14.9), both off until they turn
 * them on, and marketing email (14.2), which is on until they turn it off.
 * For someone who works with KOS (staff, a captain, crew, an owner, a broker)
 * it is off until they turn it on. An address nobody has confirmed has no
 * switch yet: nothing could be saved, on or off. A broker's own client has
 * none, for email or text: KOS sends them no offers, whatever it said.
 */
export async function getMyContactPreferences(): Promise<ContactPreferences> {
  const me = await assertSignedIn();
  const customer = await findCustomerByUser(db, me.id);
  const works = worksWithKos(me);
  if (!customer) {
    return {
      texts: false,
      textsStopped: false,
      marketing: me.emailVerified && newsSwitchIsOn({ ...NOTHING_SAID, worksWithKos: works }),
      newsRow: me.emailVerified ? "SWITCH" : "CONFIRM_EMAIL",
      offerTexts: false,
      offerTextsPhone: formatPhoneNumberForDisplay(me.phoneNumber) || null,
    };
  }
  const standing = await marketingStanding(db, customer.id);
  const marketing = newsSwitchIsOn({
    ...customer,
    worksWithKos: standing?.worksWithKos ?? works,
  });
  return {
    texts: customer.smsConsentAt !== null && customer.smsOptedOutAt === null,
    textsStopped: customer.smsOptedOutAt !== null,
    marketing,
    newsRow: customer.brokerId === null ? "SWITCH" : "NONE",
    offerTexts:
      customer.marketingSmsConsentAt !== null &&
      customer.smsOptedOutAt === null &&
      isSameNumber(customer.marketingSmsConsentPhone, customer.phone),
    offerTextsPhone: formatPhoneNumberForDisplay(customer.phone ?? me.phoneNumber) || null,
  };
}

/** A captain's upcoming assignments and record. */
export async function getMyCaptainSummary(): Promise<CaptainSummary | null> {
  const me = await assertSignedIn();
  if (!hasRole(me, "captain")) throw new AccessDenied();
  return profileService.getCaptainSummary(me.id);
}

/** The booked trips a crew member is on, from now (the crew page). */
export async function getMyCrewTrips(): Promise<CaptainAssignment[]> {
  const me = await assertSignedIn();
  if (!hasRole(me, "crew")) throw new AccessDenied();
  return profileService.getCrewTrips(me.id);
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

/**
 * Update any subset of the editable account fields. The merged record is
 * validated as a whole (so a required name can't be blanked), but only the
 * keys that were passed are written. The email isn't one: the profile
 * changes it with codes from the browser (EmailChangeField, Better Auth's
 * emailOTP change-email), which confirm the new address first.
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
    city: current.city,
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
  if ("phoneNumber" in patch) {
    const next = patch.phoneNumber as string | null;
    const removedNothing = !next && !current.phoneNumber;
    if (!removedNothing && !isSameNumber(next, current.phoneNumber)) patch.phoneVerified = false;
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

  // Their customer record was named when the account was made, perhaps only
  // from the start of their email: it takes the name they've now given.
  if (typeof patch.name === "string") {
    await runUseCase(
      nameCustomerFromAccount,
      { userId: me.id, name: patch.name, email: current.email },
      guestActor(me)
    );
  }
}

/**
 * "Complete your account" and the booking page's "Your details": the name and
 * phone number the account still lacks (missingDetails), and only those. What
 * the account already has is left alone: changing a number is the profile's
 * own step, since it un-proves it and text sign-in goes by it. The guest's
 * customer record takes the name while its own is a stand-in (updateMyAccount)
 * and the number while it has none (phoneCustomerFromAccount), so the team has
 * both before the first trip.
 */
export async function finishMyDetails(input: AccountDetailsInput): Promise<void> {
  const me = await assertSignedIn();
  const current = await profileService.getAccount(me.id);
  if (!current) throw new UserFacingError("Account not found", 404);
  const missing = missingDetails(current);
  if (!missing) return;

  const parsed = accountDetailsSchema
    .pick({
      ...(missing.name ? { firstName: true as const, lastName: true as const } : {}),
      ...(missing.phone ? { phoneNumber: true as const } : {}),
    })
    .safeParse(input ?? {});
  if (!parsed.success) throw invalidFieldsFrom(parsed.error);
  await updateMyAccount(parsed.data);

  const customer = missing.phone ? await findCustomerByUser(db, me.id) : null;
  if (customer) {
    await runUseCase(phoneCustomerFromAccount, { userId: me.id, customer }, guestActor(me));
  }
}

const contactPreferencesSchema = z
  .object({ texts: z.boolean(), marketing: z.boolean(), offerTexts: z.boolean() })
  .partial()
  .refine((v) => Object.values(v).some((on) => on !== undefined), "Nothing to change.");

export type ContactPreferencesInput = z.infer<typeof contactPreferencesSchema>;

/**
 * Turn texts, marketing email or offers by text on or off. Consent lives on
 * the person's customer record, with when and how it was given (rules 14.1,
 * 14.2, 14.9); a verified account without one gets it now. Turning News on is the person's
 * own act: it lifts an earlier unsubscribe, and puts someone who works with
 * KOS on the list (PROFILE_CONSENT_SOURCE). Turning it off unsubscribes them.
 * Marketing reaches Resend on the next sync. A STOP reply can only be undone
 * by texting START.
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
    parsed.data.offerTexts === false ? { kind: "SMS_MARKETING" as const, given: false } : null,
  ].filter((c): c is NonNullable<typeof c> => c !== null);
  for (const change of changes) {
    await runUseCase(
      recordConsent,
      { customerId, ...change, source: PROFILE_CONSENT_SOURCE },
      actor
    );
  }
  if (parsed.data.offerTexts) await turnOnOfferTexts(me, customerId);
}

/**
 * A yes to offers by text, for the number the switch shows: the one KOS has for them, else their
 * account's, which their customer record then takes (findOrCreateCustomer fills its blanks).
 */
async function turnOnOfferTexts(me: SessionUser, customerId: string): Promise<void> {
  const phone = (await getCustomer(db, customerId))?.phone ?? me.phoneNumber;
  if (!phone) throw new UserFacingError("Add a mobile number to your profile.");
  await runUseCase(
    findOrCreateCustomer,
    {
      userId: me.id,
      name: me.name,
      phone,
      source: "account",
      offerTextsConsent: {
        given: true,
        source: PROFILE_CONSENT_SOURCE,
        agreedTo: offerTextsSwitchAgreement(formatPhoneNumberForDisplay(phone)),
      },
    },
    guestActor(me)
  );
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
 * cards (openBillingPortalFlow). Returns its URL.
 */
export async function openMyBillingPortal(): Promise<string> {
  const me = await assertSignedIn("Sign in to see your payments.");
  return openBillingPortalFlow(me.id);
}
