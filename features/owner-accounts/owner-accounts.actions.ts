"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { actionError } from "@/shared/lib/utils/action-helpers";
import type { ActionResponse } from "@/shared/lib/types/types";
import * as inviteSignIn from "./invite-sign-in.data";
import * as ownersData from "./owner-accounts.data";

/**
 * Owners and their people: thin wrappers over owner-accounts.data.ts, which
 * checks who's asking. How owners are paid has its actions in
 * features/owner-payouts/owner-payouts.actions.ts.
 */

/** Owner changes show in the Directory (the owner face), the boats list and the owner portal. */
function refresh() {
  revalidatePath("/admin/directory", "layout");
  revalidatePath("/admin/boats", "layout");
  revalidatePath("/owner", "layout");
}

async function run<T>(
  work: () => Promise<T>,
  fallback: string,
  message?: string | ((result: T) => string)
): Promise<ActionResponse<T>> {
  try {
    const data = await work();
    refresh();
    return {
      success: true,
      data,
      message: typeof message === "function" ? message(data) : message,
    };
  } catch (error) {
    unstable_rethrow(error);
    return actionError(error, fallback);
  }
}

const inviteMessage = (sent: boolean) =>
  sent ? "Invite sent." : "Invite saved, but the email didn't send. Try Resend.";

// ── Admin ───────────────────────────────────────────────────────────────────

export async function createOwnerAccountAction(input: unknown) {
  return run(
    () => ownersData.createOwnerAccount(input),
    "Couldn't create the owner.",
    ({ invited }) => (invited === null ? "Owner created." : `Owner created. ${inviteMessage(invited)}`)
  );
}

export async function updateOwnerAccountAction(accountId: string, input: unknown) {
  return run(
    () => ownersData.updateOwnerAccount(accountId, input),
    "Couldn't save the owner.",
    "Saved."
  );
}

export async function setOwnerTextsAgreedAction(accountId: string, input: unknown) {
  return run(
    () => ownersData.setOwnerTextsAgreed(accountId, input),
    "Couldn't save that.",
    "Saved."
  );
}

export async function deleteOwnerAccountAction(accountId: string) {
  return run(
    () => ownersData.deleteOwnerAccount(accountId),
    "Couldn't delete the owner.",
    "Owner deleted."
  );
}

export async function moveBoatsToOwnerAction(accountId: string, input: unknown) {
  return run(
    () => ownersData.moveBoatsToOwner(accountId, input),
    "Couldn't move the boats.",
    ({ movedTrips }) =>
      movedTrips === 0
        ? "Moved. No trips moved with it."
        : `Moved, with ${movedTrips} ${movedTrips === 1 ? "trip" : "trips"}.`
  );
}

/** The Set owner sheet (PORTALS 9.8). */
export async function setBoatOwnerAction(input: unknown) {
  return run(
    () => ownersData.setBoatOwner(input),
    "Couldn't set the owner.",
    ({ movedTrips, invited }) =>
      [
        movedTrips === 0 ? "Owner set." : `Owner set, with ${movedTrips} ${movedTrips === 1 ? "trip" : "trips"}.`,
        invited === null ? null : inviteMessage(invited),
      ]
        .filter(Boolean)
        .join(" ")
  );
}

export async function inviteToOwnerAction(accountId: string, input: unknown) {
  return run(
    () => ownersData.inviteToOwner(accountId, input),
    "Couldn't send the invite.",
    inviteMessage
  );
}

export async function resendOwnerInviteAction(accountId: string, inviteId: string) {
  return run(
    () => ownersData.resendOwnerInvite(accountId, inviteId),
    "Couldn't resend the invite.",
    inviteMessage
  );
}

export async function cancelOwnerInviteAction(accountId: string, inviteId: string) {
  return run(
    () => ownersData.cancelOwnerInvite(accountId, inviteId),
    "Couldn't cancel the invite.",
    "Invite cancelled."
  );
}

export async function setOwnerMemberRoleAction(accountId: string, memberId: string, role: string) {
  return run(
    () => ownersData.setOwnerMemberRole(accountId, memberId, role),
    "Couldn't change the role.",
    "Role changed."
  );
}

export async function removeOwnerMemberAction(accountId: string, memberId: string) {
  return run(
    () => ownersData.removeOwnerMember(accountId, memberId),
    "Couldn't remove them.",
    "Removed."
  );
}

// ── Owner portal ────────────────────────────────────────────────────────────

export async function switchMyOwnerAction(accountId: string) {
  return run(() => ownersData.switchMyOwner(accountId), "Couldn't switch owners.");
}

export async function inviteToMyOwnerAction(input: unknown) {
  return run(() => ownersData.inviteToMyOwner(input), "Couldn't send the invite.", inviteMessage);
}

export async function resendMyInviteAction(inviteId: string) {
  return run(
    () => ownersData.resendMyInvite(inviteId),
    "Couldn't resend the invite.",
    inviteMessage
  );
}

export async function cancelMyInviteAction(inviteId: string) {
  return run(
    () => ownersData.cancelMyInvite(inviteId),
    "Couldn't cancel the invite.",
    "Invite cancelled."
  );
}

export async function setMyMemberRoleAction(memberId: string, role: string) {
  return run(
    () => ownersData.setMyMemberRole(memberId, role),
    "Couldn't change the role.",
    "Role changed."
  );
}

export async function removeMyMemberAction(memberId: string) {
  return run(() => ownersData.removeMyMember(memberId), "Couldn't remove them.", "Removed.");
}

// ── Invites ─────────────────────────────────────────────────────────────────

/** Signing in from the invite page changes no owner, so nothing is refreshed. */
async function signIn(work: () => Promise<void>, fallback: string): Promise<ActionResponse<null>> {
  try {
    await work();
    return { success: true, data: null };
  } catch (error) {
    unstable_rethrow(error);
    return actionError(error, fallback);
  }
}

export async function sendInviteCodeAction(token: string) {
  return signIn(() => inviteSignIn.sendInviteCode(token), "We couldn't send a code.");
}

export async function signInWithInviteCodeAction(token: string, code: string) {
  return signIn(() => inviteSignIn.signInWithInviteCode(token, code), "We couldn't sign you in.");
}

export async function signUpFromInviteAction(token: string, input: unknown) {
  return signIn(() => inviteSignIn.signUpFromInvite(token, input), "Couldn't create your account.");
}

export async function acceptOwnerInviteAction(token: string) {
  return run(
    () => ownersData.acceptOwnerInvite(token),
    "Couldn't accept the invite.",
    "You're in."
  );
}
