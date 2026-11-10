import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { db } from "@/database/client";
import { sendNow } from "@/features/messaging/send";
import { getPayoutAccount } from "@/features/owner-payouts/queries/payouts.reads";
import * as payoutUseCases from "@/features/owner-payouts/use-cases";
import { staffActor } from "@/shared/lib/auth/actor";
import { AccessDenied, parseOrThrow, UserFacingError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import {
  assertCan,
  assertSignedIn,
  can,
  getSession,
  type SessionUser,
} from "@/shared/lib/utils/auth-utils";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import { isUuid } from "@/shared/lib/utils/general-utils";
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

/**
 * Owners (owner accounts). Staff with owner:view see every owner, and
 * owner:edit changes them. In the owner portal, people manage their own
 * owner, and only its Owners invite people or change roles. How an owner is
 * paid lives in features/owner-payouts (owner-payouts.data.ts).
 */

// The owner portal's access checks moved to owner-access.ts; kept here for the old payout code.
export { assertMyOwnerRole, getMyOwnerContext };
export type { OwnerContext } from "./owner-access";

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

// ── Admin ───────────────────────────────────────────────────────────────────

/** For pickers (the boat form's owner field too). */
export async function listOwnerAccountOptions(): Promise<OwnerAccountOption[]> {
  await assertCan({ owner: ["view"] });
  return accountsService.listAccountOptions();
}

async function readOwnerAccount(accountId: string): Promise<OwnerAccountDetail | null> {
  await assertCan({ owner: ["view"] });
  return isUuid(accountId) ? accountsService.getAccountForAdmin(accountId) : null;
}

/** One read per request: the page and its tab title share it. */
export const getOwnerAccount = cache(readOwnerAccount);

/**
 * The New owner sheet's save: the owner, their Zelle if typed, then the
 * invite to their contact email when it's asked for. `invited` is null when
 * none was asked for, else whether the email went.
 */
export async function createOwnerAccount(
  input: unknown
): Promise<{ ownerAccountId: string; invited: boolean | null }> {
  const me = await assertCan({ owner: ["edit"] });
  const { zelleContact, invite, ...details } = parseOrThrow(newOwnerSchema, input);
  const ownerAccountId = await accountsService.createAccount(details);
  if (await zelleChanged(ownerAccountId, zelleContact)) {
    await saveZelle(me, ownerAccountId, zelleContact ?? null);
  }
  const invited =
    invite && details.contactEmail
      ? await sendInvite({
          accountId: ownerAccountId,
          email: details.contactEmail,
          role: "OWNER",
          inviter: me,
          fromKos: true,
        })
      : null;
  return { ownerAccountId, invited };
}

/** Changing an existing owner's Zelle is a super admin's (payout:manage); checked before anything saves. */
export async function updateOwnerAccount(accountId: string, input: unknown): Promise<void> {
  const me = await assertCan({ owner: ["edit"] });
  const ownerId = id(accountId, "Owner");
  const { zelleContact, ...details } = parseOrThrow(ownerAccountSchema, input);
  const newZelle = await zelleChanged(ownerId, zelleContact);
  if (newZelle && !can(me, { payout: ["manage"] })) {
    throw new AccessDenied("Only a super admin can change where an owner is paid.");
  }
  await accountsService.updateAccount(ownerId, details);
  if (newZelle) await saveZelle(me, ownerId, zelleContact ?? null);
}

export async function deleteOwnerAccount(accountId: string): Promise<void> {
  await assertCan({ owner: ["edit"] });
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
 * reclaimed after, so the new owner is paid instead.
 */
export async function moveBoatsToOwner(
  accountId: string,
  input: unknown
): Promise<{ movedTrips: number }> {
  const me = await assertCan({ owner: ["edit"] });
  const toOwnerAccountId = id(accountId, "Owner");
  const { boatIds, mode, ownerApproval } = parseOrThrow(moveBoatsSchema, input);
  const useCase =
    mode === "sale" ? accountUseCases.changeBoatOwner : accountUseCases.correctBoatOwner;
  const { movedTripBoatIds } = await runUseCase(
    useCase,
    { boatIds, toOwnerAccountId, ownerApproval },
    staffActor(me)
  );
  return { movedTrips: movedTripBoatIds.length };
}

/** Agreed to texts (PORTALS 7.3, 9.7): staff tick it after a call, or untick it. */
export async function setOwnerTextsAgreed(
  accountId: string,
  input: unknown
): Promise<{ changed: boolean }> {
  const me = await assertCan({ owner: ["edit"] });
  const ownerAccountId = id(accountId, "Owner");
  const { agreed } = parseOrThrow(textsAgreedSchema, input);
  return runUseCase(
    accountUseCases.setOwnerTextsAgreed,
    { ownerAccountId, agreed },
    staffActor(me)
  );
}

/**
 * The Set owner sheet's save (PORTALS 9.8): the owner picked or created, the
 * boat moved, Ask or Pre-approved, and the nets, in one transaction
 * (setBoatOwner). Then, for a new owner with Send invite on (and an email), the
 * invite email. `invited` is null when none was asked for.
 */
export async function setBoatOwner(
  raw: unknown
): Promise<{ ownerAccountId: string; movedTrips: number; invited: boolean | null }> {
  const me = await assertCan({ owner: ["edit"], boat: ["edit"] });
  const v = parseOrThrow(setBoatOwnerSchema, raw);
  const isNew = v.ownerAccountId === null;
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
            zelleContact: v.paidBy === "ZELLE" ? (v.zelleContact ?? null) : null,
          }
        : null,
      mode: v.mode,
      ownerApproval: v.ownerApproval,
      nets: v.nets,
    },
    staffActor(me)
  );
  const invited =
    isNew && v.invite && v.contactEmail
      ? await sendInvite({
          accountId: out.ownerAccountId,
          email: v.contactEmail,
          role: "OWNER",
          inviter: me,
          fromKos: true,
        })
      : null;
  return { ownerAccountId: out.ownerAccountId, movedTrips: out.movedTripBoatIds.length, invited };
}

export async function inviteToOwner(accountId: string, input: unknown): Promise<boolean> {
  const me = await assertCan({ owner: ["edit"] });
  const { email, role } = parseOrThrow(inviteSchema, input);
  return sendInvite({ accountId: id(accountId, "Owner"), email, role, inviter: me, fromKos: true });
}

export async function resendOwnerInvite(accountId: string, inviteId: string): Promise<boolean> {
  const me = await assertCan({ owner: ["edit"] });
  const invite = await accountsService.getOpenInvite(
    id(accountId, "Owner"),
    id(inviteId, "Invite")
  );
  return sendInvite({ accountId, ...invite, inviter: me, fromKos: true });
}

export async function cancelOwnerInvite(accountId: string, inviteId: string): Promise<void> {
  await assertCan({ owner: ["edit"] });
  await accountsService.cancelInvite(id(accountId, "Owner"), id(inviteId, "Invite"));
}

export async function setOwnerMemberRole(accountId: string, memberId: string, role: unknown) {
  await assertCan({ owner: ["edit"] });
  await accountsService.setMemberRole(
    id(accountId, "Owner"),
    id(memberId, "Person"),
    parseOrThrow(ownerRoleSchema, role)
  );
}

export async function removeOwnerMember(accountId: string, memberId: string): Promise<void> {
  await assertCan({ owner: ["edit"] });
  await accountsService.removeMember(id(accountId, "Owner"), id(memberId, "Person"), {
    allowLastOwner: true,
  });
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

export async function acceptOwnerInvite(token: string): Promise<void> {
  const me = await assertSignedIn("Sign in to accept the invite");
  // The portal opens on the owner they just joined.
  await rememberOwner(await accountsService.acceptInvite(token, me));
}
