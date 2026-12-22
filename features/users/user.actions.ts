"use server";

import { revalidatePath } from "next/cache";

import type { InviteToTeamResult, TeamEmail } from "@/features/team/team.types";
import * as users from "@/features/users/user.data";
import type { PasswordEmail } from "@/features/users/sign-in-state";
import type { TeamAccess } from "@/features/users/user-roles.constants";
import type {
  CreateUserInput,
  InviteToTeamInput,
  UpdateUserDetailsInput,
} from "@/features/users/user.validation";
import type { ActionResponse } from "@/shared/lib/types/types";
import { actionError } from "@/shared/lib/utils/action-helpers";

/**
 * User server actions (admins). Thin wrappers over user.data.ts, which checks
 * the permission and validates the input; these refresh the pages and report
 * the outcome.
 */

type Done = ActionResponse<null>;

/**
 * A person's page may sit at their customer id, so every Directory page is
 * refreshed, and Settings > Workspace members, which lists the staff
 * logins, and the Mailing list, whose rows name guests (a deleted login
 * takes its row).
 */
function refreshPeople() {
  revalidatePath("/admin/directory", "layout");
  revalidatePath("/admin/settings/members");
  revalidatePath("/admin/marketing/mailing-list");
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

/** Add person > Captain or Crew: their page opens next, for their profile. */
export async function createUser(input: CreateUserInput): Promise<ActionResponse<{ id: string }>> {
  try {
    const { id } = await users.createUser(input);
    refreshPeople();
    return {
      success: true,
      data: { id },
      message: "Added. Their set-up email goes once you save their profile.",
    };
  } catch (error) {
    return actionError(error, "Couldn't add them.");
  }
}

export async function updateUserDetails(
  userId: string,
  input: UpdateUserDetailsInput
): Promise<Done> {
  return run(
    () => users.updateUserDetails(userId, input),
    input.email
      ? "Saved. The new email shows Unverified until they confirm it with a code."
      : "Saved.",
    "Couldn't save that change."
  );
}

/** "…, but the email didn't go" when the set-up email failed; what was sent otherwise. */
function emailWords(email: TeamEmail, done: string, sent: string): string {
  if (email === "failed") return `${done}, but the email didn't go. Use Resend invite.`;
  return email === "sent" ? `${done}. ${sent}` : `${done}.`;
}

/**
 * Settings > Workspace members > Invite member. `exists` changes nothing and
 * says nothing: the sheet asks first.
 */
export async function inviteToTeam(
  input: InviteToTeamInput
): Promise<ActionResponse<InviteToTeamResult>> {
  try {
    const result = await users.inviteToTeam(input);
    if (result.outcome === "exists") return { success: true, data: result };
    refreshPeople();
    const message =
      result.outcome === "invited"
        ? emailWords(
            result.email,
            "Invited",
            `We emailed ${input.firstName.trim() || "them"} how to sign in.`
          ) + (result.accessIncomplete ? " The line in their history didn't save." : "")
        : emailWords(
            result.email,
            `Done. ${result.name} can open the admin now`,
            "We emailed them how to sign in."
          );
    return { success: true, data: result, message };
  } catch (error) {
    return actionError(error, "Couldn't send the invite.");
  }
}

/** Settings > Workspace members' Manage sheet, and Add to workspace (null: No admin access). */
export async function setTeamAccess(userId: string, access: TeamAccess | null): Promise<Done> {
  try {
    const result = await users.setTeamAccess(userId, access);
    refreshPeople();
    const message = result.left
      ? "No longer a workspace member. They keep their KOS account."
      : result.joined
        ? emailWords(
            result.email,
            `Done. ${result.name} can open the admin now`,
            "We emailed them how to sign in."
          )
        : "Access updated.";
    return {
      success: true,
      data: null,
      message: result.brokerOff ? `${message} Broker is off.` : message,
    };
  } catch (error) {
    return actionError(error, "Couldn't change their access.");
  }
}

/** The person page's Access row: Broker on or off. */
export async function setBrokerAccess(userId: string, on: boolean): Promise<Done> {
  return run(
    () => users.setBrokerAccess(userId, on),
    on ? "Broker turned on." : "Broker turned off.",
    "Couldn't change their access."
  );
}

/** Settings > Workspace members' Withdraw: the invite's login is deleted. */
export async function withdrawTeamInvite(userId: string): Promise<Done> {
  return run(
    () => users.withdrawTeamInvite(userId),
    "Invite withdrawn.",
    "Couldn't withdraw the invite."
  );
}

const PASSWORD_EMAIL_SENT: Record<PasswordEmail, string> = {
  setup: "Set-up email sent.",
  "choose-password": "Sent them a link to choose a password.",
  reset: "Password reset email sent.",
};

export async function sendUserPasswordEmail(userId: string): Promise<Done> {
  try {
    const sent = await users.sendUserPasswordEmail(userId);
    return { success: true, data: null, message: PASSWORD_EMAIL_SENT[sent] };
  } catch (error) {
    return actionError(error, "Couldn't send the email.");
  }
}

/**
 * Settings > Workspace members' Resend invite: the same door, said in the button's own
 * words. Someone who signed in meanwhile is sent what their login gets now.
 */
export async function resendTeamInvite(userId: string): Promise<Done> {
  try {
    const sent = await users.sendUserPasswordEmail(userId);
    return {
      success: true,
      data: null,
      message: sent === "setup" ? "Invite sent again." : PASSWORD_EMAIL_SENT[sent],
    };
  } catch (error) {
    return actionError(error, "Couldn't send the invite again.");
  }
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
