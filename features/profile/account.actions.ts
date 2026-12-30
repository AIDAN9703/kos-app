"use server";

import { revalidatePath } from "next/cache";

import type { AccountDetailsInput } from "@/features/auth/auth.validation";
import type { ProfileFormValues } from "@/features/profile/profile.validation";
import * as profile from "@/features/profile/profile.data";
import type { ActionResult } from "@/features/profile/profile.types";
import { actionError } from "@/shared/lib/utils/action-helpers";

/**
 * Changes a signed-in person makes to their own account. Thin wrappers over
 * profile.data.ts, which takes the person from the session and returns field
 * errors the inline editors show next to each field.
 */

/** Refresh every profile page: the identity card in the layout shows name and photo. */
function revalidateProfile() {
  revalidatePath("/profile", "layout");
}

export async function updateAccountDetails(
  input: Partial<ProfileFormValues>
): Promise<ActionResult> {
  try {
    await profile.updateMyAccount(input);
    revalidateProfile();
    return { success: true, data: null };
  } catch (error) {
    return actionError(error, "We couldn't save that. Please try again.");
  }
}

/** The name and phone number an account still lacks, given once (finishMyDetails). */
export async function completeAccountDetails(input: AccountDetailsInput): Promise<ActionResult> {
  try {
    await profile.finishMyDetails(input);
    revalidateProfile();
    return { success: true, data: null };
  } catch (error) {
    return actionError(error, "We couldn't save that. Please try again.");
  }
}

/** Texts about trips and marketing email: consent on the person's customer record. */
export async function updateContactPreferences(
  input: profile.ContactPreferencesInput
): Promise<ActionResult> {
  try {
    await profile.updateMyContactPreferences(input);
    revalidatePath("/profile/settings");
    return { success: true, data: null };
  } catch (error) {
    return actionError(error, "We couldn't save that. Please try again.");
  }
}

export async function changePassword(input: profile.ChangePasswordInput): Promise<ActionResult> {
  try {
    await profile.changeMyPassword(input);
    // A first password changes what the page says about Google, too.
    revalidatePath("/profile/settings");
    return { success: true, data: null };
  } catch (error) {
    return actionError(error, "We couldn't update your password. Please try again.");
  }
}
