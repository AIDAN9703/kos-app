import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { and, asc, count, desc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { db } from "@/database/client";
import {
  boats,
  ownerAccountInvites,
  ownerAccountMembers,
  ownerAccounts,
  ownerPayouts,
  tripBoats,
  users,
} from "@/database/schema";
import { parseRoles, type Role } from "@/shared/lib/auth/permissions";
import { UserFacingError } from "@/shared/lib/errors";
import { inTransaction } from "@/shared/lib/use-case";
import { payoutSetupFrom } from "@/features/owner-payouts/domain/payout-approval";
import { INVITE_DAYS } from "./owner-accounts.constants";
import { membershipsForUser as membershipsRead } from "./queries/members.reads";
import type {
  OwnerAccountDetail,
  OwnerAccountInvite,
  OwnerAccountMember,
  OwnerAccountOption,
  OwnerAccountRole,
  OwnerInvitePreview,
  OwnerMembership,
  OwnerTeam,
  MovableBoat,
} from "./owner-accounts.types";
import type { ownerAccountSchema } from "./owner-accounts.validation";
import type { z } from "zod";

/** An owner's own details. How they're paid goes through the payout use cases (saveZelle). */
type OwnerAccountValues = Omit<z.output<typeof ownerAccountSchema>, "zelleContact">;
type OwnerAccountPatch = Partial<
  Pick<
    typeof ownerAccounts.$inferInsert,
    "name" | "kind" | "contactEmail" | "contactPhone" | "adminNotes"
  >
>;

/**
 * Owner accounts: who a boat belongs to, and the people in each. Not
 * access-checked here: callers go through owner-accounts.data.ts (or the
 * owner portal and listing data files). The kept CRUD style: this service is
 * the account's query layer. Payout columns are written by
 * features/owner-payouts, and moving boats between owners by the
 * changeBoatOwner and correctBoatOwner use cases.
 */

const personName = (u: { firstName: string | null; lastName: string | null; email: string }) =>
  [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

// ── Membership ──────────────────────────────────────────────────────────────

/** The owners a person belongs to; owner roles first, then A to Z. */
async function membershipsForUser(userId: string): Promise<OwnerMembership[]> {
  return membershipsRead(db, userId);
}

/** In an owner the portal opens (the house account, KOS fleet, has no portal). */
export async function hasMembership(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: ownerAccountMembers.id })
    .from(ownerAccountMembers)
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, ownerAccountMembers.ownerAccountId))
    .where(and(eq(ownerAccountMembers.userId, userId), eq(ownerAccounts.isHouse, false)))
    .limit(1);
  return Boolean(row);
}

/** WHERE clause: the boat belongs to an owner this person is in. */
export function boatOfMember(userId: string): SQL {
  return inArray(
    boats.ownerAccountId,
    db
      .select({ id: ownerAccountMembers.ownerAccountId })
      .from(ownerAccountMembers)
      .where(eq(ownerAccountMembers.userId, userId))
  );
}

/**
 * The owner a person lists boats under: one they're an Owner of, or a new
 * one in their own name (the List your boat flow).
 */
export async function ensureAccountFor(user: {
  id: string;
  name: string;
  email: string;
  phone: string | null;
}): Promise<string> {
  // Never the house account: a boat someone lists is theirs, not KOS's.
  const [existing] = await db
    .select({ id: ownerAccountMembers.ownerAccountId })
    .from(ownerAccountMembers)
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, ownerAccountMembers.ownerAccountId))
    .where(
      and(
        eq(ownerAccountMembers.userId, user.id),
        eq(ownerAccountMembers.role, "OWNER"),
        eq(ownerAccounts.isHouse, false)
      )
    )
    .orderBy(asc(ownerAccountMembers.createdAt))
    .limit(1);
  if (existing) return existing.id;

  return inTransaction(async (tx) => {
    const [account] = await tx
      .insert(ownerAccounts)
      .values({ name: user.name, contactEmail: user.email, contactPhone: user.phone })
      .returning({ id: ownerAccounts.id });
    await tx
      .insert(ownerAccountMembers)
      .values({ ownerAccountId: account.id, userId: user.id, role: "OWNER" });
    return account.id;
  });
}

// ── Accounts (admin) ────────────────────────────────────────────────────────

export async function listAccountOptions(): Promise<OwnerAccountOption[]> {
  return db
    .select({ id: ownerAccounts.id, name: ownerAccounts.name, isHouse: ownerAccounts.isHouse })
    .from(ownerAccounts)
    .orderBy(desc(ownerAccounts.isHouse), asc(sql`lower(${ownerAccounts.name})`));
}

async function teamFor(accountId: string): Promise<OwnerTeam> {
  const [members, invites] = await Promise.all([
    db
      .select({
        id: ownerAccountMembers.id,
        userId: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
        role: ownerAccountMembers.role,
        since: ownerAccountMembers.createdAt,
      })
      .from(ownerAccountMembers)
      .innerJoin(users, eq(users.id, ownerAccountMembers.userId))
      .where(eq(ownerAccountMembers.ownerAccountId, accountId))
      .orderBy(asc(ownerAccountMembers.role), asc(ownerAccountMembers.createdAt)),
    db
      .select({
        id: ownerAccountInvites.id,
        email: ownerAccountInvites.email,
        role: ownerAccountInvites.role,
        sentAt: ownerAccountInvites.createdAt,
        expiresAt: ownerAccountInvites.expiresAt,
      })
      .from(ownerAccountInvites)
      .where(
        and(
          eq(ownerAccountInvites.ownerAccountId, accountId),
          isNull(ownerAccountInvites.acceptedAt)
        )
      )
      .orderBy(desc(ownerAccountInvites.createdAt)),
  ]);
  return {
    members: members.map(
      (m): OwnerAccountMember => ({
        id: m.id,
        userId: m.userId,
        name: personName(m),
        email: m.email,
        role: m.role,
        since: m.since,
      })
    ),
    invites: invites satisfies OwnerAccountInvite[],
  };
}

export async function getTeam(accountId: string): Promise<OwnerTeam> {
  return teamFor(accountId);
}

export async function getAccountForAdmin(id: string): Promise<OwnerAccountDetail | null> {
  const [account] = await db.select().from(ownerAccounts).where(eq(ownerAccounts.id, id)).limit(1);
  if (!account) return null;
  const [boatRows, team] = await Promise.all([
    db
      .select({
        id: boats.id,
        name: boats.name,
        displayTitle: boats.displayTitle,
        active: boats.active,
        managedBy: boats.managedBy,
        listingStatus: boats.listingStatus,
        mainImage: boats.mainImage,
      })
      .from(boats)
      .where(eq(boats.ownerAccountId, id))
      .orderBy(asc(sql`lower(${boats.name})`)),
    teamFor(id),
  ]);
  return {
    id: account.id,
    name: account.name,
    kind: account.kind,
    isHouse: account.isHouse,
    contactEmail: account.contactEmail,
    contactPhone: account.contactPhone,
    smsConsentAt: account.smsConsentAt,
    smsOptedOutAt: account.smsOptedOutAt,
    adminNotes: account.adminNotes,
    createdAt: account.createdAt,
    boats: boatRows.map(({ displayTitle, name, ...b }) => ({ ...b, name: displayTitle || name })),
    ...team,
    payoutSetup: payoutSetupFrom(account),
  };
}

export async function createAccount(input: OwnerAccountValues): Promise<string> {
  const [row] = await db
    .insert(ownerAccounts)
    .values({
      name: input.name,
      kind: input.kind,
      contactEmail: input.contactEmail ?? null,
      contactPhone: input.contactPhone ?? null,
      adminNotes: input.adminNotes ?? null,
    })
    .returning({ id: ownerAccounts.id });
  return row.id;
}

export async function updateAccount(id: string, patch: OwnerAccountPatch): Promise<void> {
  const updated = await db
    .update(ownerAccounts)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(ownerAccounts.id, id))
    .returning({ id: ownerAccounts.id });
  if (updated.length === 0) throw new UserFacingError("Owner not found", 404);
}

/**
 * Only an owner with no boats and no trips or payouts on record can go
 * (those keep who was paid for what); KOS fleet never does.
 */
export async function deleteAccount(id: string): Promise<void> {
  const [account] = await db
    .select({ isHouse: ownerAccounts.isHouse })
    .from(ownerAccounts)
    .where(eq(ownerAccounts.id, id));
  if (!account) throw new UserFacingError("Owner not found", 404);
  if (account.isHouse) throw new UserFacingError("KOS fleet can't be deleted.");
  const [{ n }] = await db.select({ n: count() }).from(boats).where(eq(boats.ownerAccountId, id));
  if (n > 0) throw new UserFacingError("Move this owner's boats to another owner first.", 409);
  const [trips] = await db
    .select({ id: tripBoats.id })
    .from(tripBoats)
    .where(eq(tripBoats.ownerAccountId, id))
    .limit(1);
  const [payouts] = await db
    .select({ id: ownerPayouts.id })
    .from(ownerPayouts)
    .where(eq(ownerPayouts.ownerAccountId, id))
    .limit(1);
  if (trips || payouts) {
    throw new UserFacingError(
      "This owner has trips or payouts on record, so it stays. Their history needs it.",
      409
    );
  }
  await db.delete(ownerAccounts).where(eq(ownerAccounts.id, id));
}

/** Every boat with its current owner, for moving boats between owners. */
export async function listMovableBoats(): Promise<MovableBoat[]> {
  const rows = await db
    .select({
      id: boats.id,
      name: boats.name,
      displayTitle: boats.displayTitle,
      ownerAccountId: boats.ownerAccountId,
      ownerName: ownerAccounts.name,
    })
    .from(boats)
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, boats.ownerAccountId))
    .orderBy(asc(sql`lower(${boats.name})`));
  return rows.map(({ displayTitle, name, ...b }) => ({ ...b, name: displayTitle || name }));
}

// ── People ──────────────────────────────────────────────────────────────────

async function ownerCount(accountId: string): Promise<number> {
  const [{ n }] = await db
    .select({ n: count() })
    .from(ownerAccountMembers)
    .where(
      and(eq(ownerAccountMembers.ownerAccountId, accountId), eq(ownerAccountMembers.role, "OWNER"))
    );
  return n;
}

async function memberIn(accountId: string, memberId: string) {
  const [member] = await db
    .select({
      id: ownerAccountMembers.id,
      role: ownerAccountMembers.role,
      userId: ownerAccountMembers.userId,
    })
    .from(ownerAccountMembers)
    .where(
      and(eq(ownerAccountMembers.id, memberId), eq(ownerAccountMembers.ownerAccountId, accountId))
    );
  if (!member) throw new UserFacingError("That person isn't in this owner.", 404);
  return member;
}

/**
 * A person in this owner as the KOS team changes them: their role here, and
 * their login's name and roles (whether it opens the admin portal).
 */
export async function getMemberLogin(
  accountId: string,
  memberId: string
): Promise<{ role: OwnerAccountRole; userId: string; name: string; loginRoles: Role[] }> {
  const [row] = await db
    .select({
      role: ownerAccountMembers.role,
      userId: ownerAccountMembers.userId,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
      loginRole: users.role,
    })
    .from(ownerAccountMembers)
    .innerJoin(users, eq(users.id, ownerAccountMembers.userId))
    .where(
      and(eq(ownerAccountMembers.id, memberId), eq(ownerAccountMembers.ownerAccountId, accountId))
    );
  if (!row) throw new UserFacingError("That person isn't in this owner.", 404);
  return {
    role: row.role,
    userId: row.userId,
    name: personName(row),
    loginRoles: parseRoles(row.loginRole),
  };
}

/**
 * Where the owner's money mail goes, as its contact-change rules need it
 * (contactGetsOwnerPay): its contact email and phone, and the login emails
 * of its members in the Owner role. Null when there's no such owner.
 */
export async function getPayRouting(accountId: string): Promise<{
  contactEmail: string | null;
  contactPhone: string | null;
  ownerRoleEmails: string[];
} | null> {
  const [account] = await db
    .select({ contactEmail: ownerAccounts.contactEmail, contactPhone: ownerAccounts.contactPhone })
    .from(ownerAccounts)
    .where(eq(ownerAccounts.id, accountId));
  if (!account) return null;
  const owners = await db
    .select({ email: users.email })
    .from(ownerAccountMembers)
    .innerJoin(users, eq(users.id, ownerAccountMembers.userId))
    .where(
      and(eq(ownerAccountMembers.ownerAccountId, accountId), eq(ownerAccountMembers.role, "OWNER"))
    );
  return { ...account, ownerRoleEmails: owners.map((o) => o.email) };
}

/** The roles of the login with this email, or null when nobody signs in with it yet. */
export async function loginRolesByEmail(email: string): Promise<Role[] | null> {
  const [row] = await db
    .select({ role: users.role })
    .from(users)
    .where(sql`lower(${users.email}) = ${email.trim().toLowerCase()}`)
    .limit(1);
  return row ? parseRoles(row.role) : null;
}

export async function setMemberRole(
  accountId: string,
  memberId: string,
  role: OwnerAccountRole
): Promise<void> {
  const member = await memberIn(accountId, memberId);
  if (member.role === "OWNER" && role !== "OWNER" && (await ownerCount(accountId)) <= 1) {
    throw new UserFacingError("Every owner needs at least one person with the Owner role.");
  }
  await db.update(ownerAccountMembers).set({ role }).where(eq(ownerAccountMembers.id, memberId));
}

/**
 * Takes someone out of an owner. The last person with the Owner role stays,
 * unless KOS removes them (`allowLastOwner`: the account then waits for a
 * new invite).
 */
export async function removeMember(
  accountId: string,
  memberId: string,
  { allowLastOwner }: { allowLastOwner: boolean }
): Promise<void> {
  const member = await memberIn(accountId, memberId);
  if (!allowLastOwner && member.role === "OWNER" && (await ownerCount(accountId)) <= 1) {
    throw new UserFacingError("You're the only Owner. Make someone else an Owner first.");
  }
  await db.delete(ownerAccountMembers).where(eq(ownerAccountMembers.id, memberId));
}

/**
 * Opens an invite and returns the token for the email link (stored only as
 * a hash), with when it runs out. Inviting the same email again replaces the
 * open invite.
 */
export async function createInvite(params: {
  accountId: string;
  email: string;
  role: OwnerAccountRole;
  invitedByUserId: string;
}): Promise<{ token: string; expiresAt: Date }> {
  const email = params.email.trim().toLowerCase();
  const [already] = await db
    .select({ id: ownerAccountMembers.id })
    .from(ownerAccountMembers)
    .innerJoin(users, eq(users.id, ownerAccountMembers.userId))
    .where(
      and(
        eq(ownerAccountMembers.ownerAccountId, params.accountId),
        sql`lower(${users.email}) = ${email}`
      )
    )
    .limit(1);
  if (already) throw new UserFacingError("That person is already in this owner.", 409);

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000);
  await inTransaction(async (tx) => {
    await tx
      .delete(ownerAccountInvites)
      .where(
        and(
          eq(ownerAccountInvites.ownerAccountId, params.accountId),
          eq(ownerAccountInvites.email, email),
          isNull(ownerAccountInvites.acceptedAt)
        )
      );
    await tx.insert(ownerAccountInvites).values({
      ownerAccountId: params.accountId,
      email,
      role: params.role,
      tokenHash: hashToken(token),
      invitedByUserId: params.invitedByUserId,
      expiresAt,
    });
  });
  return { token, expiresAt };
}

/** An open invite, for sending it again. */
export async function getOpenInvite(accountId: string, inviteId: string) {
  const [invite] = await db
    .select({ email: ownerAccountInvites.email, role: ownerAccountInvites.role })
    .from(ownerAccountInvites)
    .where(
      and(
        eq(ownerAccountInvites.id, inviteId),
        eq(ownerAccountInvites.ownerAccountId, accountId),
        isNull(ownerAccountInvites.acceptedAt)
      )
    );
  if (!invite) throw new UserFacingError("That invite is gone.", 404);
  return invite;
}

export async function cancelInvite(accountId: string, inviteId: string): Promise<void> {
  await db
    .delete(ownerAccountInvites)
    .where(
      and(
        eq(ownerAccountInvites.id, inviteId),
        eq(ownerAccountInvites.ownerAccountId, accountId),
        isNull(ownerAccountInvites.acceptedAt)
      )
    );
}

export async function getAccountName(accountId: string): Promise<string | null> {
  const [row] = await db
    .select({ name: ownerAccounts.name })
    .from(ownerAccounts)
    .where(eq(ownerAccounts.id, accountId));
  return row?.name ?? null;
}

async function inviteByToken(token: string) {
  const [row] = await db
    .select({
      id: ownerAccountInvites.id,
      accountId: ownerAccountInvites.ownerAccountId,
      accountName: ownerAccounts.name,
      email: ownerAccountInvites.email,
      role: ownerAccountInvites.role,
      expiresAt: ownerAccountInvites.expiresAt,
      acceptedAt: ownerAccountInvites.acceptedAt,
      inviterFirstName: users.firstName,
      inviterLastName: users.lastName,
      inviterEmail: users.email,
      inviterRole: users.role,
    })
    .from(ownerAccountInvites)
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, ownerAccountInvites.ownerAccountId))
    .leftJoin(users, eq(users.id, ownerAccountInvites.invitedByUserId))
    .where(eq(ownerAccountInvites.tokenHash, hashToken(token)))
    .limit(1);
  return row ?? null;
}

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  return `${local.slice(0, 1)}•••@${domain ?? ""}`;
}

/** What an invite's state is now. */
function inviteState(invite: {
  acceptedAt: Date | null;
  expiresAt: Date;
}): OwnerInvitePreview["state"] {
  return invite.acceptedAt ? "ACCEPTED" : invite.expiresAt < new Date() ? "EXPIRED" : "OPEN";
}

/**
 * What the invite page shows. `viewerEmail` is the signed-in person's (null
 * signed out): the page learns only whether it's the invited one.
 */
export async function previewInvite(
  token: string,
  viewerEmail: string | null
): Promise<OwnerInvitePreview | null> {
  const invite = await inviteByToken(token);
  if (!invite) return null;
  return {
    accountName: invite.accountName,
    invitedBy: invite.inviterEmail
      ? personName({
          firstName: invite.inviterFirstName,
          lastName: invite.inviterLastName,
          email: invite.inviterEmail,
        })
      : null,
    role: invite.role,
    maskedEmail: maskEmail(invite.email),
    state: inviteState(invite),
    forViewer: viewerEmail !== null && invite.email === viewerEmail.trim().toLowerCase(),
  };
}

/**
 * The invited email of an open invite, for signing in from its page. It
 * never goes to the browser: the page shows it partly hidden.
 */
export async function openInviteEmail(token: string): Promise<string> {
  const invite = await inviteByToken(token);
  if (!invite) throw new UserFacingError("This invite link isn't valid.", 404);
  refuseClosed(invite);
  return invite.email;
}

/** Refuses an invite that's been used or has run out. */
function refuseClosed(invite: { acceptedAt: Date | null; expiresAt: Date }): void {
  const state = inviteState(invite);
  if (state === "ACCEPTED") throw new UserFacingError("This invite has already been used.", 409);
  if (state === "EXPIRED")
    throw new UserFacingError("This invite has expired. Ask for a new one.", 409);
}

/**
 * Joins the signed-in person to the owner. Needs a login with the invited
 * email; following the emailed link also confirms that email. A first
 * confirmation this way also stops the phone counting as verified, the rule
 * for every email confirmed from outside the account (EMAIL_PROOF_PATHS in
 * shared/lib/auth/auth.ts). `mayJoin` is the door's own rule, run once the
 * invite is theirs and before they join: it's given the invite's role and
 * the roles of whoever sent it now (null when that login is gone). Returns
 * the owner and the role they joined with.
 */
export async function acceptInvite(
  token: string,
  user: { id: string; email: string },
  mayJoin: (invite: { role: OwnerAccountRole; inviterRoles: Role[] | null }) => void = () => {}
): Promise<{ accountId: string; role: OwnerAccountRole }> {
  const invite = await inviteByToken(token);
  if (!invite) throw new UserFacingError("This invite link isn't valid.", 404);
  refuseClosed(invite);
  if (invite.email !== user.email.trim().toLowerCase()) {
    throw new UserFacingError(
      `This invite is for ${maskEmail(invite.email)}. Sign in with that email to accept it.`,
      403
    );
  }
  mayJoin({
    role: invite.role,
    inviterRoles: invite.inviterEmail ? parseRoles(invite.inviterRole) : null,
  });
  await inTransaction(async (tx) => {
    await tx
      .insert(ownerAccountMembers)
      .values({ ownerAccountId: invite.accountId, userId: user.id, role: invite.role })
      .onConflictDoNothing();
    await tx
      .update(ownerAccountInvites)
      .set({ acceptedAt: new Date() })
      .where(eq(ownerAccountInvites.id, invite.id));
    await tx
      .update(users)
      .set({
        emailVerified: true,
        phoneVerified: sql`CASE WHEN ${users.emailVerified} THEN ${users.phoneVerified} ELSE false END`,
      })
      .where(eq(users.id, user.id));
  });
  return { accountId: invite.accountId, role: invite.role };
}

/** A person's owners with their boat counts, for their admin page. */
export async function membershipsWithBoats(
  userId: string
): Promise<(OwnerMembership & { boatCount: number })[]> {
  const memberships = await membershipsForUser(userId);
  if (memberships.length === 0) return [];
  const counts = await db
    .select({ id: boats.ownerAccountId, n: count() })
    .from(boats)
    .where(
      inArray(
        boats.ownerAccountId,
        memberships.map((m) => m.accountId)
      )
    )
    .groupBy(boats.ownerAccountId);
  const byId = new Map(counts.map((c) => [c.id, c.n]));
  return memberships.map((m) => ({ ...m, boatCount: byId.get(m.accountId) ?? 0 }));
}
