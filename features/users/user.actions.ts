"use server";

import { revalidatePath } from "next/cache";

import * as users from "@/features/users/user.data";
import type { AssignableRole } from "@/features/users/user-roles.constants";
import type { CreateUserInput, UpdateUserDetailsInput } from "@/features/users/user.validation";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";

/**
 * User server actions (admins). Thin wrappers over user.data.ts, which checks
 * the permission and validates the input; these refresh the pages and report
 * the outcome.
 */

type Done = ActionResponse<null>;

/** A person's page may sit at their customer id, so every People page is refreshed. */
function refreshPeople() {
  revalidatePath("/admin/people", "layout");
}

async function run(work: () => Promise<void>, message: string, fallback: string): Promise<Done> {
  try {
    await work();
    refreshPeople();
    return { success: true, data: null, message };
  } catch (error) {
    return actionError(error, fallback);
  }
}

export async function createUser(input: CreateUserInput): Promise<ActionResponse<{ id: string }>> {
  try {
    const { id, accessIncomplete } = await users.createUser(input);
    refreshPeople();
    return {
      success: true,
      data: { id },
      message: accessIncomplete
        ? "Added and emailed a link to choose a password, but their access didn't finish saving. Open their page and save their access again."
        : "Added. We emailed them a link to choose a password.",
    };
  } catch (error) {
    return actionError(error, "Couldn't add them.");
  }
}

export async function updateUserDetails(userId: string, input: UpdateUserDetailsInput): Promise<Done> {
  return run(
    () => users.updateUserDetails(userId, input),
    input.email
      ? "Saved. The new email shows Unverified until they confirm it with a code."
      : "Saved.",
    "Couldn't save that change."
  );
}

export async function setUserAccess(userId: string, roles: AssignableRole[]): Promise<Done> {
  return run(() => users.setUserAccess(userId, roles), "Access updated.", "Couldn't change their access.");
}

export async function sendUserPasswordEmail(userId: string): Promise<Done> {
  return run(() => users.sendUserPasswordEmail(userId), "Password email sent.", "Couldn't send the email.");
}

export async function setUserDeactivated(userId: string, deactivated: boolean): Promise<Done> {
  return run(
    () => users.setUserDeactivated(userId, deactivated),
    deactivated ? "Deactivated. They've been signed out." : "Reactivated.",
    deactivated ? "Couldn't deactivate them." : "Couldn't reactivate them."
  );
}

export async function deleteUser(userId: string): Promise<Done> {
  try {
    await users.deleteUser(userId);
    refreshPeople();
    return { success: true, data: null, message: "Deleted." };
  } catch (error) {
    return actionError(error, "Couldn't delete them.");
  }
}
