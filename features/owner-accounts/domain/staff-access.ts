import { normalizeEmail, normalizePhone } from "@/shared/domain/contact";
import { holdsAdminPortal, type PermissionRequest, type Role } from "@/shared/lib/auth/permissions";
import { isPlaceholderEmail } from "@/shared/lib/utils/people-display";
import type { OwnerAccountRole } from "../owner-accounts.types";

/**
 * What the KOS team needs for an owner's money and an owner's team (staff
 * roles spec, "Money behind money permissions" 1, 2 and 5). Admins and
 * super admins hold every one, so nothing changes for them; Operations
 * (owner:edit, for the owner's contact details) and Finance (owner:view)
 * hold neither the team nor the moves. Pure: the doors, the use cases and
 * the pages share these.
 */

/** An owner's money: owner pay, nets, payouts, paid out and held, the statement. */
export const OWNER_MONEY: PermissionRequest = {
  trip: ["view-economics"],
  payout: ["view"],
};

/**
 * "Open as owner" (PORTALS 9.7): the owner's portal as its Owner sees it,
 * money included, so it needs the money permissions as well as owner:view.
 * Checked when it starts and on every request that reads its cookie.
 */
export const OPEN_AS_OWNER: PermissionRequest = {
  owner: ["view"],
  trip: ["view-economics"],
  payout: ["view"],
};

/**
 * Moving who is paid for trips: a boat moved to another owner with trips
 * that carry owner pay, every move from the owner page, and any "filed under
 * the wrong owner" correction (it moves past trips and pulls back money the
 * old owner holds). owner:move-boats: admins and super admins.
 */
export const MOVE_OWNER_PAY: PermissionRequest = { owner: ["move-boats"] };

/** The owner page's Move boats here and Move to another owner (moveBoatsToOwner). */
export const MOVE_BOATS: PermissionRequest = { owner: ["edit", "move-boats"] };

/**
 * Making someone an Owner or taking one out, putting a staff login in an
 * owner at all, and, while nobody is in an owner's Owner role, changing
 * where its pay mail goes (its contact, its texts). Also the logins of
 * people on an owner's team (loginLockedFor).
 */
export const OWNER_MEMBERS: PermissionRequest = { owner: ["members"] };

/**
 * Who is on an owner's team, from the staff side: invite anyone, send an
 * invite again or cancel it, change a member's role, take one out, and
 * delete an owner (its members go with it). Owner:edit alone (Operations)
 * changes an owner's contact details, never its team.
 */
export const OWNER_TEAM: PermissionRequest = { owner: ["edit", "members"] };

/**
 * Whether this invite or role change needs owner:members: the Owner role
 * sees the owner's money in the portal, and a login that opens the admin
 * portal never joins an owner without it (any role). `loginRoles` is the
 * invited or changed person's login's roles, null when there's no login yet.
 */
export function membershipNeedsOwnerMembers(p: {
  role: OwnerAccountRole;
  loginRoles: readonly Role[] | null;
}): boolean {
  return p.role === "OWNER" || (p.loginRoles !== null && holdsAdminPortal(p.loginRoles));
}

/**
 * Whether an invite or a change to a member needs owner:members: making
 * them an Owner, or any role for a login that opens the admin portal
 * (membershipNeedsOwnerMembers), or taking an Owner out of the role (to
 * another role, or out of the owner: `to` null). `from` is null for an
 * invite. The owner's pay emails go to its Owners, and to its contact once
 * none is left (contactGetsOwnerPay), so taking one out routes its money.
 */
export function memberChangeNeedsOwnerMembers(p: {
  from: OwnerAccountRole | null;
  to: OwnerAccountRole | null;
  loginRoles: readonly Role[] | null;
}): boolean {
  if (p.from === "OWNER" && p.to !== "OWNER") return true;
  return p.to !== null && membershipNeedsOwnerMembers({ role: p.to, loginRoles: p.loginRoles });
}

/**
 * Whether the owner's contact email and phone get its pay: "paid" emails,
 * monthly statements, and asks and texts that show the pay. They do while
 * no one in the Owner role can be emailed (ownerPayRecipients and
 * pickOwnerRecipients fall back to the contact; a stand-in @kos.placeholder
 * address reaches nobody). `ownerRoleEmails`: the login emails of the
 * owner's members in the Owner role. Then setting or changing the contact,
 * or turning texts on, decides who gets the owner's money mail, so it needs
 * owner:members, as making someone an Owner does.
 */
export function contactGetsOwnerPay(ownerRoleEmails: readonly (string | null)[]): boolean {
  return !ownerRoleEmails.some((raw) => {
    const email = normalizeEmail(raw);
    return email !== null && !isPlaceholderEmail(email);
  });
}

/** One change to an owner's contact email or phone, as stored before and as sent. */
export interface OwnerContactChange {
  field: "email" | "phone";
  from: string | null;
  to: string | null;
}

/**
 * What a save changes of the owner's contact email and phone, compared the
 * way mail and texts use them (normalizeEmail, normalizePhone): the same
 * address in other capitals, or the same number written another way, isn't
 * a change. A field the form leaves out (undefined) doesn't change.
 */
export function ownerContactChanges(
  stored: { contactEmail: string | null; contactPhone: string | null },
  sent: { contactEmail?: string | null; contactPhone?: string | null }
): OwnerContactChange[] {
  const changes: OwnerContactChange[] = [];
  if (
    sent.contactEmail !== undefined &&
    normalizeEmail(stored.contactEmail) !== normalizeEmail(sent.contactEmail)
  ) {
    changes.push({ field: "email", from: stored.contactEmail, to: sent.contactEmail || null });
  }
  if (
    sent.contactPhone !== undefined &&
    normalizePhone(stored.contactPhone) !== normalizePhone(sent.contactPhone)
  ) {
    changes.push({ field: "phone", from: stored.contactPhone, to: sent.contactPhone || null });
  }
  return changes;
}

/** A trip boat's owner pay moves with it: one that has an amount set. */
export function carriesOwnerPay(tripBoat: { ownerPayCents: number | null }): boolean {
  return (tripBoat.ownerPayCents ?? 0) > 0;
}
