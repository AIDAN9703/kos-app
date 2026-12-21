import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { db } from "@/database/client";
import { sendNow } from "@/features/messaging/send";
import { getPayoutAccount } from "@/features/owner-payouts/queries/payouts.reads";
import * as payoutUseCases from "@/features/owner-payouts/use-cases";
import { staffActor } from "@/shared/lib/auth/actor";
import { EDIT_MARGIN, SEE_PAYOUTS } from "@/shared/lib/auth/money-access";
import { AccessDenied, parseOrThrow, UserFacingError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { holdsAdminPortal, rolesCan, type Role } from "@/shared/lib/auth/permissions";
import {
  assertCan,
  assertSignedIn,
  can,
  getSession,
  type SessionUser,
} from "@/shared/lib/utils/auth-utils";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import { isUuid } from "@/shared/lib/utils/general-utils";
import {
  contactGetsOwnerPay,
  memberChangeNeedsOwnerMembers,
  MOVE_BOATS,
  OWNER_MEMBERS,
  OWNER_TEAM,
  ownerContactChanges,
  type OwnerContactChange,
} from "./domain/staff-access";
import { assertMyOwnerRole, getMyOwnerContext, isMyOwner } from "./owner-access";
import { OWNER_ACCOUNT_COOKIE } from "./owner-accounts.constants";
import * as accountsService from "./owner-accounts.service";
import type {
  MovableBoat,
  OwnerAccountDetail,
  OwnerAccountOption,
  OwnerAccountRole,
  OwnerInvitePreview,
  OwnerTeam,
} from "./owner-accounts.types";
import {
  inviteSchema,
  moveBoatsSchema,
  newOwnerSchema,
  ownerAccountSchema,
  ownerRoleSchema,
  setBoatOwnerSchema,
  textsAgreedSchema,
} from "./owner-accounts.validation";
import * as accountUseCases from "./use-cases";
import type { OwnerTeamChange } from "./use-cases";

/**
 * Owners (owner accounts). Staff with owner:view see every owner, and
 * owner:edit changes them. Making someone an Owner (they see the owner's
 * money), taking someone out of the Owner role, or putting a login that
 * opens the admin portal in an owner at all, also needs owner:members, and
 * is logged on the owner (recordOwnerTeamChange). While nobody is in the
 * Owner role, the owner's contact email and phone get its pay emails and
 * texts, so setting or changing them then, or turning texts on, needs
 * owner:members too; every contact change is logged on the owner
 * (recordOwnerContactChange). How they're paid (the Zelle) is saved only for
 * a viewer with payout:view.
 * Moving boats between owners moves who is paid, so it needs owner:move-boats
 * too (MOVE_BOATS, from the owner page and the Set owner sheet alike; the use
 * cases check it again). In
 * the owner portal, people manage their own owner, and only its Owners invite
 * people or change roles; a login that opens the admin portal joins one only
 * with owner:members. How an owner is paid lives in features/owner-payouts
 * (owner-payouts.data.ts).
 */

function id(value: string, what: string): string {
  if (!isUuid(value)) throw new UserFacingError(`${what} not found`, 404);
  return value;
}

/** The portal opens on this owner next time. */
async function rememberOwner(accountId: string): Promise<void> {
  (await cookies()).set(OWNER_ACCOUNT_COOKIE, accountId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}

const fullName = (u: SessionUser) =>
  [u.firstName, u.lastName].filter(Boolean).join(" ") || u.name || u.email;

/** Emails an invite. False when the email couldn't be sent (the invite stays open). */
async function sendInvite(params: {
  accountId: string;
  email: string;
  role: OwnerAccountRole;
  inviter: SessionUser;
  /** Staff inviting on KOS's behalf; an owner inviting their team otherwise. */
  fromKos: boolean;
}): Promise<boolean> {
  const account = await getPayoutAccount(db, params.accountId);
  if (!account) throw new UserFacingError("Owner not found", 404);
  // KOS fleet has no owner portal: its boats are run from the admin.
  if (account.isHouse) {
    throw new UserFacingError(
      "KOS fleet has no owner portal. Set up the boat's real owner, move the boat to them, then invite them there."
    );
  }
  const { token, expiresAt } = await accountsService.createInvite({
    accountId: params.accountId,
    email: params.email,
    role: params.role,
    invitedByUserId: params.inviter.id,
  });
  const accountName = (await accountsService.getAccountName(params.accountId)) ?? "your boats";
  return sendNow({
    channel: "EMAIL",
    template: "owner.invite",
    data: {
      accountName,
      invitedBy: params.fromKos ? "KOS Yachts" : fullName(params.inviter),
      role: params.role,
      acceptUrl: `${getBaseUrl()}/owner-invite/${token}`,
      expiresAt: expiresAt.toISOString(),
    },
    to: { address: params.email },
    audience: "owner",
    links: { ownerAccountId: params.accountId },
  });
}

/** Whether the Zelle typed on the owner form differs from the saved one (false when the form leaves it out). */
async function zelleChanged(
  accountId: string,
  zelleContact: string | null | undefined
): Promise<boolean> {
  if (zelleContact === undefined) return false;
  const account = await getPayoutAccount(db, accountId);
  return account !== null && (account.zelleContact ?? null) !== (zelleContact ?? null);
}

/** Saves the Zelle staff typed, through the payout use case. */
async function saveZelle(
  me: SessionUser,
  accountId: string,
  zelleContact: string | null
): Promise<void> {
  await runUseCase(
    payoutUseCases.saveZelle,
    { ownerAccountId: accountId, zelleContact },
    staffActor(me)
  );
}

/**
 * Refuses an invite, role change or removal `me` may not make
 * (memberChangeNeedsOwnerMembers): the Owner role, taking someone out of it,
 * or any role for a login that opens the admin portal, needs owner:members.
 * `from` is null for an invite, `to` null for a removal. Returns whether it
 * was needed, for the log.
 */
function assertMayPlaceMember(
  me: SessionUser,
  p: {
    from: OwnerAccountRole | null;
    to: OwnerAccountRole | null;
    loginRoles: readonly Role[] | null;
  }
): boolean {
  const needed = memberChangeNeedsOwnerMembers(p);
  if (needed && !can(me, OWNER_MEMBERS)) {
    throw new AccessDenied(
      p.to === "OWNER"
        ? "Only an admin can make someone an Owner: Owners see the owner's money."
        : p.from === "OWNER"
          ? "Only an admin can take someone out of the Owner role: the owner's pay emails go to its Owners."
          : "Only an admin can add someone on the KOS team to an owner."
    );
  }
  return needed;
}

/** assertMayPlaceMember for an invite: the login with that email, if there is one. */
async function assertMayInvite(
  me: SessionUser,
  p: { email: string; role: OwnerAccountRole }
): Promise<boolean> {
  return assertMayPlaceMember(me, {
    from: null,
    to: p.role,
    loginRoles: await accountsService.loginRolesByEmail(p.email),
  });
}

/**
 * Refuses a change to where the owner's pay mail goes that `me` may not make:
 * while the contact gets the owner's pay (contactGetsOwnerPay: nobody in the
 * Owner role yet), setting or changing its email or phone, or turning texts
 * on, needs owner:members. Returns whether it was needed, for the log.
 */
function assertMayRoutePay(
  me: SessionUser,
  contactGetsPay: boolean,
  what: "contact" | "texts" = "contact"
): boolean {
  if (contactGetsPay && !can(me, OWNER_MEMBERS)) {
    throw new AccessDenied(
      what === "texts"
        ? "Only an admin can turn texts on until someone joins as this owner's Owner: the texts show the owner's pay."
        : "Only an admin can set this owner's contact email or phone until someone joins as their Owner: the owner's pay emails and texts go to it."
    );
  }
  return contactGetsPay;
}

/** Where the owner's pay mail goes now; a missing owner is a 404. */
async function payRoutingOf(ownerAccountId: string) {
  const routing = await accountsService.getPayRouting(ownerAccountId);
  if (!routing) throw new UserFacingError("Owner not found", 404);
  return routing;
}

/** The contact changes on the owner's timeline, with who made them. */
async function logContactChange(
  me: SessionUser,
  ownerAccountId: string,
  changes: OwnerContactChange[],
  needsMembers: boolean
): Promise<void> {
  if (changes.length === 0) return;
  await runUseCase(
    accountUseCases.recordOwnerContactChange,
    { ownerAccountId, changes, needsMembers },
    staffActor(me)
  );
}

/** A new owner's contact as changes from nothing: nobody is in its Owner role yet. */
const NO_CONTACT = { contactEmail: null, contactPhone: null };

/** The change on the owner's timeline, with who made it. */
async function logTeamChange(
  me: SessionUser,
  ownerAccountId: string,
  change: OwnerTeamChange,
  needsMembers: boolean
): Promise<void> {
  await runUseCase(
    accountUseCases.recordOwnerTeamChange,
    { ownerAccountId, change, needsMembers },
    staffActor(me)
  );
}

// ── Admin ───────────────────────────────────────────────────────────────────

/** For pickers (the boat form's owner field too). */
export async function listOwnerAccountOptions(): Promise<OwnerAccountOption[]> {
  await assertCan({ owner: ["view"] });
  return accountsService.listAccountOptions();
}

/** An owner for its admin page; how they're paid only for a viewer with payout:view. */
async function readOwnerAccount(accountId: string): Promise<OwnerAccountDetail | null> {
  const me = await assertCan({ owner: ["view"] });
  const account = isUuid(accountId) ? await accountsService.getAccountForAdmin(accountId) : null;
  if (!account || can(me, SEE_PAYOUTS)) return account;
  return { ...account, payoutSetup: null };
}

/** One read per request: the page and its tab title share it. */
export const getOwnerAccount = cache(readOwnerAccount);

/**
 * The New owner sheet's save: the owner, their Zelle if typed (for a viewer
 * with payout:view; left out for anyone else), then the invite to their
 * contact email when it's asked for. A new owner has nobody in the Owner
 * role, so its contact gets its pay: giving it one needs owner:members
 * (assertMayRoutePay), and is logged. `invited` is null when none was asked
 * for, else whether the email went.
 */
export async function createOwnerAccount(
  input: unknown
): Promise<{ ownerAccountId: string; invited: boolean | null }> {
  const me = await assertCan({ owner: ["edit"] });
  const { zelleContact: sentZelle, invite, ...details } = parseOrThrow(newOwnerSchema, input);
  const zelleContact = can(me, SEE_PAYOUTS) ? sentZelle : undefined;
  const contact = ownerContactChanges(NO_CONTACT, details);
  // Checked before anything is saved: the contact gets their pay, and the invite makes them the Owner.
  const routesPay = assertMayRoutePay(me, contact.length > 0);
  const inviteEmail = invite ? details.contactEmail : null;
  const needsMembers = inviteEmail
    ? await assertMayInvite(me, { email: inviteEmail, role: "OWNER" })
    : false;
  const ownerAccountId = await accountsService.createAccount(details);
  if (await zelleChanged(ownerAccountId, zelleContact)) {
    await saveZelle(me, ownerAccountId, zelleContact ?? null);
  }
  await logContactChange(me, ownerAccountId, contact, routesPay);
  let invited: boolean | null = null;
  if (inviteEmail) {
    invited = await sendInvite({
      accountId: ownerAccountId,
      email: inviteEmail,
      role: "OWNER",
      inviter: me,
      fromKos: true,
    });
    await logTeamChange(
      me,
      ownerAccountId,
      { kind: "invited", email: inviteEmail, role: "OWNER" },
      needsMembers
    );
  }
  return { ownerAccountId, invited };
}

/**
 * A new Zelle saves for anyone with owner:edit who sees how owners are paid
 * (payout:view); nothing is paid to it until a super admin approves it
 * (B39). Without payout:view the Zelle sent is left out, and the stored one
 * stays. A new contact email or phone is logged on the owner; while nobody
 * is in its Owner role the contact gets the owner's pay, so changing it
 * then needs owner:members (assertMayRoutePay).
 */
export async function updateOwnerAccount(accountId: string, input: unknown): Promise<void> {
  const me = await assertCan({ owner: ["edit"] });
  const ownerId = id(accountId, "Owner");
  const { zelleContact: sent, ...details } = parseOrThrow(ownerAccountSchema, input);
  const zelleContact = can(me, SEE_PAYOUTS) ? sent : undefined;
  const routing = await payRoutingOf(ownerId);
  const contact = ownerContactChanges(routing, details);
  const routesPay = assertMayRoutePay(
    me,
    contact.length > 0 && contactGetsOwnerPay(routing.ownerRoleEmails)
  );
  const newZelle = await zelleChanged(ownerId, zelleContact);
  await accountsService.updateAccount(ownerId, details);
  if (newZelle) await saveZelle(me, ownerId, zelleContact ?? null);
  await logContactChange(me, ownerId, contact, routesPay);
}

/** Deletes an owner with nothing on it: its team goes with it, so OWNER_TEAM. */
export async function deleteOwnerAccount(accountId: string): Promise<void> {
  await assertCan(OWNER_TEAM);
  await accountsService.deleteAccount(id(accountId, "Owner"));
}

export async function listMovableBoats(): Promise<MovableBoat[]> {
  await assertCan({ owner: ["view"] });
  return accountsService.listMovableBoats();
}

/**
 * Moves boats to this owner (rule 11.8). A sale moves the boats' upcoming
 * open trips, and their past ones stay with the old owner; a correction
 * moves every trip. Money the old owner still holds for moved trips is
 * reclaimed after, so the new owner is paid instead. That moves who is paid,
 * so it needs owner:move-boats as well as owner:edit (MOVE_BOATS).
 */
export async function moveBoatsToOwner(
  accountId: string,
  input: unknown
): Promise<{ movedTrips: number }> {
  const me = await assertCan(MOVE_BOATS);
  const toOwnerAccountId = id(accountId, "Owner");
  const { boatIds, mode } = parseOrThrow(moveBoatsSchema, input);
  const useCase =
    mode === "sale" ? accountUseCases.changeBoatOwner : accountUseCases.correctBoatOwner;
  const { movedTripBoatIds } = await runUseCase(
    useCase,
    { boatIds, toOwnerAccountId },
    staffActor(me)
  );
  return { movedTrips: movedTripBoatIds.length };
}

/**
 * Agreed to texts (PORTALS 7.3, 9.7): staff tick it after a call, or untick
 * it. While nobody is in the owner's Owner role its texts show the pay, so
 * ticking it then needs owner:members (assertMayRoutePay).
 */
export async function setOwnerTextsAgreed(
  accountId: string,
  input: unknown
): Promise<{ changed: boolean }> {
  const me = await assertCan({ owner: ["edit"] });
  const ownerAccountId = id(accountId, "Owner");
  const { agreed } = parseOrThrow(textsAgreedSchema, input);
  const needsMembers = agreed
    ? assertMayRoutePay(
        me,
        contactGetsOwnerPay((await payRoutingOf(ownerAccountId)).ownerRoleEmails),
        "texts"
      )
    : false;
  return runUseCase(
    accountUseCases.setOwnerTextsAgreed,
    { ownerAccountId, agreed, needsMembers },
    staffActor(me)
  );
}

/**
 * The Set owner sheet's save (PORTALS 9.8): the owner picked or created, the
 * boat moved, and the nets, in one transaction
 * (setBoatOwner). Then, for a new owner with Send invite on (and an email), the
 * invite email. `invited` is null when none was asked for. It moves the boat
 * to another owner, so it needs owner:move-boats as well as owner:edit and
 * boat:edit, whatever the move (Operations never move a boat: BUSINESS-RULES
 * 13.10); the invite makes them the Owner, so it needs owner:members,
 * checked before anything is saved, and so does a new owner's contact email
 * or phone (it gets the owner's pay until someone joins as Owner). A new
 * owner's Zelle is saved only for a viewer with payout:view. The nets set
 * KOS's margin: without boat:edit-rates (and seeing them, EDIT_MARGIN)
 * they're left out of the save, so the boat's rates keep the nets they have.
 */
export async function setBoatOwner(
  raw: unknown
): Promise<{ ownerAccountId: string; movedTrips: number; invited: boolean | null }> {
  const me = await assertCan({ ...MOVE_BOATS, boat: ["edit"] });
  const v = parseOrThrow(setBoatOwnerSchema, raw);
  const isNew = v.ownerAccountId === null;
  const contact = isNew
    ? ownerContactChanges(NO_CONTACT, {
        contactEmail: v.contactEmail ?? null,
        contactPhone: v.contactPhone ?? null,
      })
    : [];
  const routesPay = assertMayRoutePay(me, contact.length > 0);
  const inviteEmail = isNew && v.invite ? v.contactEmail : null;
  const needsMembers = inviteEmail
    ? await assertMayInvite(me, { email: inviteEmail, role: "OWNER" })
    : false;
  const out = await runUseCase(
    accountUseCases.setBoatOwner,
    {
      boatId: v.boatId,
      ownerAccountId: v.ownerAccountId,
      newOwner: isNew
        ? {
            name: v.name ?? "",
            kind: v.kind,
            contactEmail: v.contactEmail ?? null,
            contactPhone: v.contactPhone ?? null,
            zelleContact:
              v.paidBy === "ZELLE" && can(me, SEE_PAYOUTS) ? (v.zelleContact ?? null) : null,
          }
        : null,
      mode: v.mode,
      nets: can(me, EDIT_MARGIN) ? v.nets : [],
    },
    staffActor(me)
  );
  await logContactChange(me, out.ownerAccountId, contact, routesPay);
  let invited: boolean | null = null;
  if (inviteEmail) {
    invited = await sendInvite({
      accountId: out.ownerAccountId,
      email: inviteEmail,
      role: "OWNER",
      inviter: me,
      fromKos: true,
    });
    await logTeamChange(
      me,
      out.ownerAccountId,
      { kind: "invited", email: inviteEmail, role: "OWNER" },
      needsMembers
    );
  }
  return { ownerAccountId: out.ownerAccountId, movedTrips: out.movedTripBoatIds.length, invited };
}

/**
 * The owner face's Team: Invite. Who is on an owner's team is OWNER_TEAM's
 * (never Operations', whose owner:edit is the contact details).
 */
export async function inviteToOwner(accountId: string, input: unknown): Promise<boolean> {
  const me = await assertCan(OWNER_TEAM);
  const ownerAccountId = id(accountId, "Owner");
  const { email, role } = parseOrThrow(inviteSchema, input);
  const needsMembers = await assertMayInvite(me, { email, role });
  const sent = await sendInvite({
    accountId: ownerAccountId,
    email,
    role,
    inviter: me,
    fromKos: true,
  });
  await logTeamChange(me, ownerAccountId, { kind: "invited", email, role }, needsMembers);
  return sent;
}

/** Sends an open invite again: by the invite's rules (inviteToOwner), checked again now. */
export async function resendOwnerInvite(accountId: string, inviteId: string): Promise<boolean> {
  const me = await assertCan(OWNER_TEAM);
  const invite = await accountsService.getOpenInvite(
    id(accountId, "Owner"),
    id(inviteId, "Invite")
  );
  await assertMayInvite(me, invite);
  return sendInvite({ accountId, ...invite, inviter: me, fromKos: true });
}

export async function cancelOwnerInvite(accountId: string, inviteId: string): Promise<void> {
  await assertCan(OWNER_TEAM);
  await accountsService.cancelInvite(id(accountId, "Owner"), id(inviteId, "Invite"));
}

/**
 * The owner face's Team: a member's role (OWNER_TEAM, as every team change).
 * Logged on the owner.
 */
export async function setOwnerMemberRole(accountId: string, memberId: string, role: unknown) {
  const me = await assertCan(OWNER_TEAM);
  const ownerAccountId = id(accountId, "Owner");
  const memberRowId = id(memberId, "Person");
  const to = parseOrThrow(ownerRoleSchema, role);
  const member = await accountsService.getMemberLogin(ownerAccountId, memberRowId);
  const needsMembers = assertMayPlaceMember(me, {
    from: member.role,
    to,
    loginRoles: member.loginRoles,
  });
  await accountsService.setMemberRole(ownerAccountId, memberRowId, to);
  await logTeamChange(
    me,
    ownerAccountId,
    { kind: "role_changed", userId: member.userId, name: member.name, from: member.role, to },
    needsMembers
  );
}

/**
 * The owner face's Team: takes someone out of the owner, the last Owner too
 * (the owner then waits for a new invite, and its contact gets its pay
 * meanwhile). OWNER_TEAM, as every team change. Logged on the owner.
 */
export async function removeOwnerMember(accountId: string, memberId: string): Promise<void> {
  const me = await assertCan(OWNER_TEAM);
  const ownerAccountId = id(accountId, "Owner");
  const memberRowId = id(memberId, "Person");
  const member = await accountsService.getMemberLogin(ownerAccountId, memberRowId);
  const needsMembers = assertMayPlaceMember(me, {
    from: member.role,
    to: null,
    loginRoles: member.loginRoles,
  });
  await accountsService.removeMember(ownerAccountId, memberRowId, { allowLastOwner: true });
  await logTeamChange(
    me,
    ownerAccountId,
    { kind: "removed", userId: member.userId, name: member.name, role: member.role },
    needsMembers
  );
}

// ── Owner portal ────────────────────────────────────────────────────────────

/** Switches the owner the portal shows (for people in more than one). */
export async function switchMyOwner(accountId: string): Promise<void> {
  if (!isUuid(accountId) || !(await isMyOwner(accountId))) throw new AccessDenied();
  await rememberOwner(accountId);
}

export async function getMyTeam(): Promise<OwnerTeam> {
  const { current } = await getMyOwnerContext();
  return accountsService.getTeam(current.accountId);
}

export async function inviteToMyOwner(input: unknown): Promise<boolean> {
  const { user, current } = await assertMyOwnerRole();
  const { email, role } = parseOrThrow(inviteSchema, input);
  return sendInvite({ accountId: current.accountId, email, role, inviter: user, fromKos: false });
}

export async function resendMyInvite(inviteId: string): Promise<boolean> {
  const { user, current } = await assertMyOwnerRole();
  const invite = await accountsService.getOpenInvite(current.accountId, id(inviteId, "Invite"));
  return sendInvite({ accountId: current.accountId, ...invite, inviter: user, fromKos: false });
}

export async function cancelMyInvite(inviteId: string): Promise<void> {
  const { current } = await assertMyOwnerRole();
  await accountsService.cancelInvite(current.accountId, id(inviteId, "Invite"));
}

export async function setMyMemberRole(memberId: string, role: unknown): Promise<void> {
  const { current } = await assertMyOwnerRole();
  await accountsService.setMemberRole(
    current.accountId,
    id(memberId, "Person"),
    parseOrThrow(ownerRoleSchema, role)
  );
}

export async function removeMyMember(memberId: string): Promise<void> {
  const { current } = await assertMyOwnerRole();
  await accountsService.removeMember(current.accountId, id(memberId, "Person"), {
    allowLastOwner: false,
  });
}

// ── Invites ─────────────────────────────────────────────────────────────────

/**
 * What the invite page shows; anyone with the link may see it. It says
 * whether whoever is signed in has the invited email, never what it is.
 */
export async function previewOwnerInvite(token: string): Promise<OwnerInvitePreview | null> {
  if (token.length < 20) return null;
  const session = await getSession();
  return accountsService.previewInvite(token, session?.user.email ?? null);
}

/**
 * Joins the owner. A login that opens the admin portal joins one only with
 * owner:members: their own (an admin), or that of whoever sent the invite
 * (an admin who invited them from the owner face, checked then too). An
 * Owner's invite from the portal doesn't let KOS staff in. Such a join is
 * logged on the owner: staff in an owner see what its people see.
 */
export async function acceptOwnerInvite(token: string): Promise<void> {
  const me = await assertSignedIn("Sign in to accept the invite");
  const staff = holdsAdminPortal(me.roles);
  const { accountId, role } = await accountsService.acceptInvite(token, me, (invite) => {
    if (!staff || can(me, OWNER_MEMBERS)) return;
    if (invite.inviterRoles && rolesCan(invite.inviterRoles, OWNER_MEMBERS)) return;
    throw new AccessDenied("You're on the KOS team: an admin has to invite you to an owner.");
  });
  if (staff) {
    const joined = { kind: "joined" as const, userId: me.id, name: fullName(me), role };
    await logTeamChange(me, accountId, joined, false);
  }
  // The portal opens on the owner they just joined.
  await rememberOwner(accountId);
}
