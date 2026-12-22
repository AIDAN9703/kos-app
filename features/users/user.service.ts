import "server-only";

import { APIError } from "better-auth/api";
import { and, desc, eq, like } from "drizzle-orm";
import { headers } from "next/headers";

import { db } from "@/database/client";
import {
  authVerifications,
  captainProfiles,
  crewProfiles,
  customers,
  users,
} from "@/database/schema";
import { loginMarksOf } from "@/features/auth/queries/login-marks.reads";
import { membershipsWithBoats } from "@/features/owner-accounts/owner-accounts.service";
import { loginHasNoRecords, onOwnerTeamSql } from "@/features/users/queries/login-history.reads";
import {
  mergeAssignableRoles,
  notDeactivatedSql,
  setUserRoles,
} from "@/features/users/user-access.service";
import { passwordEmailFor, signInState, type PasswordEmail } from "@/features/users/sign-in-state";
import type { AssignableRole } from "@/features/users/user-roles.constants";
import type { AdminUserAccount, LoginDetailChange, NewLogin } from "@/features/users/user.types";
import type { UpdateUserDetailsInput } from "@/features/users/user.validation";
import { auth } from "@/shared/lib/auth/auth";
import {
  DEFAULT_ROLE,
  formatRoles,
  parseRoles,
  TRIP_CLAIM_ROLES,
  type Role,
} from "@/shared/lib/auth/permissions";
import { holdsAnyRoleSql } from "@/shared/lib/auth/role-sql";
import { displayName } from "@/shared/lib/auth/session-user";
import { pgErrorCode, UserFacingError } from "@/shared/lib/errors";
import { formatPhoneNumberE164 } from "@/shared/lib/utils/general-utils";

/**
 * User queries and account changes. Server-only and not access-checked:
 * pages, routes and actions go through user.data.ts, which checks the admin
 * permission first. Account changes run through Better Auth's admin API
 * where it has one (create, roles, deactivate, delete).
 */

class UserService {
  /**
   * The person page's account part, or null: who they are, how they sign in,
   * their roles and the owner accounts they're in. Their trips come from the
   * trip reads (user.data.ts adds them).
   */
  async getAdminAccount(id: string): Promise<AdminUserAccount | null> {
    // Email, how they sign in, what's confirmed and deactivated: the password
    // emails' own read, so this page and those emails agree.
    const marks = await loginMarksOf(db, id);
    if (!marks) return null;
    const [row] = await db
      .select({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        name: users.name,
        phoneNumber: users.phoneNumber,
        profileImage: users.profileImage,
        role: users.role,
        createdAt: users.createdAt,
        // The Stripe customer is the person's customer record's (one per account).
        stripeCustomerId: customers.stripeCustomerId,
        captainStatus: captainProfiles.status,
        crewStatus: crewProfiles.status,
      })
      .from(users)
      .leftJoin(customers, eq(customers.userId, users.id))
      .leftJoin(captainProfiles, eq(captainProfiles.userId, users.id))
      .leftJoin(crewProfiles, eq(crewProfiles.userId, users.id))
      .where(eq(users.id, id))
      .limit(1);
    if (!row) return null;

    const owners = await membershipsWithBoats(id);
    const canDelete = await this.hasNoRecords(id);
    return {
      id: row.id,
      firstName: row.firstName,
      lastName: row.lastName,
      name: row.name,
      email: marks.email,
      emailVerified: marks.emailVerified,
      phoneNumber: row.phoneNumber,
      phoneVerified: marks.phoneVerified,
      profileImage: row.profileImage,
      roles: parseRoles(row.role),
      deactivated: marks.deactivated,
      createdAt: row.createdAt,
      stripeCustomerId: row.stripeCustomerId,
      signInMethods: [...marks.providers],
      signInState: signInState(marks),
      captainStatus: row.captainStatus,
      crewStatus: row.crewStatus,
      owners,
      canDelete,
    };
  }

  /**
   * True when deleting this login loses no history (loginHasNoRecords has the
   * rule). `apartFromCustomer`: their guest record, deleted with them, whose
   * own rows go with it.
   */
  async hasNoRecords(
    id: string,
    opts: { apartFromCustomer?: string | null } = {}
  ): Promise<boolean> {
    return loginHasNoRecords(db, id, opts);
  }

  /**
   * Create an account with no password, holding its roles. Returns its id and
   * address. Nothing is emailed here: the door that made it sends the set-up
   * email and links their customer and broker rows afterwards (inviteToTeam,
   * addBroker). Better Auth checks the caller's session: user:create, and
   * user:set-role only when roles are given (a team level or broker, a super
   * admin's). A login with none (a captain or crew member to be, from Add
   * person) is made with the default role, so Operations, who hold no
   * set-role, can add one too.
   */
  async createUser(input: NewLogin): Promise<{ id: string; email: string }> {
    const email = input.email.trim().toLowerCase();
    const roles = parseRoles(formatRoles(input.roles));
    let createdId: string;
    try {
      const { user } = await auth.api.createUser({
        body: {
          email,
          name: displayName(input.firstName, input.lastName, email),
          ...(roles.some((role) => role !== DEFAULT_ROLE) ? { role: roles } : {}),
          data: {
            firstName: input.firstName,
            lastName: input.lastName,
            phoneNumber: input.phoneNumber || null,
          },
        },
        headers: await headers(),
      });
      createdId = user.id;
    } catch (error) {
      if (
        error instanceof APIError &&
        String(error.body?.code ?? "").startsWith("USER_ALREADY_EXISTS")
      ) {
        throw new UserFacingError("Someone already has an account with this email.", 409);
      }
      throw error;
    }
    return { id: createdId, email };
  }

  /**
   * Change a person's name, email or phone. A new email or phone isn't
   * verified until they prove it. Nothing is sent: they confirm a new email
   * with a code, signed in (profile shows Verify; booking and paying ask). A
   * link would sign in whoever opens it, so a typo would hand the account to
   * a stranger.
   */
  async updateDetails(
    id: string,
    input: UpdateUserDetailsInput
  ): Promise<{ changes: LoginDetailChange[] }> {
    const [current] = await db
      .select({
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
        phoneNumber: users.phoneNumber,
      })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    if (!current) throw new UserFacingError("User not found", 404);

    const set: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
    const changes: LoginDetailChange[] = [];
    if (input.email !== undefined) {
      const email = input.email.trim().toLowerCase();
      if (email !== current.email) {
        set.email = email;
        set.emailVerified = false;
        changes.push({ field: "email", was: current.email, now: email });
      }
    }
    if (input.phoneNumber !== undefined) {
      const phone = input.phoneNumber ? formatPhoneNumberE164(input.phoneNumber) : null;
      if (phone !== current.phoneNumber) {
        set.phoneNumber = phone;
        // An old row's number not stored as +1XXXXXXXXXX is saved that way, but
        // it's the same number: still verified, and not a change (as profile.data).
        const was = current.phoneNumber ? formatPhoneNumberE164(current.phoneNumber) : null;
        if (phone !== was) {
          set.phoneVerified = false;
          changes.push({ field: "phone", was: current.phoneNumber, now: phone });
        }
      }
    }
    if (input.firstName !== undefined || input.lastName !== undefined) {
      set.firstName = input.firstName ?? current.firstName;
      set.lastName = input.lastName ?? current.lastName;
      const was = displayName(current.firstName, current.lastName, current.email);
      set.name = displayName(set.firstName, set.lastName, set.email ?? current.email);
      if (set.name !== was) changes.push({ field: "name", was, now: set.name });
    }

    try {
      await db.update(users).set(set).where(eq(users.id, id));
    } catch (error) {
      if (pgErrorCode(error) === "23505")
        throw new UserFacingError("Someone else already uses that email.", 409);
      throw error;
    }
    return { changes };
  }

  /**
   * Replace the assignable roles (admin, super admin, the department roles,
   * broker; captain and crew are kept). Returns the roles before and after.
   */
  async setAssignableRoles(
    id: string,
    picked: AssignableRole[]
  ): Promise<{ before: Role[]; after: Role[] }> {
    const [current] = await db
      .select({ role: users.role })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    if (!current) throw new UserFacingError("User not found", 404);
    const after = mergeAssignableRoles(current.role, picked);
    await setUserRoles(id, after);
    return { before: parseRoles(current.role), after };
  }

  /**
   * Deactivate (signs them out everywhere, blocks sign-in, and spends any
   * set-up or reset link already in their inbox, which would still set a
   * password) or reactivate. Returns whether they were deactivated before,
   * for the log line.
   */
  async setDeactivated(id: string, deactivated: boolean): Promise<{ wasDeactivated: boolean }> {
    const [current] = await db
      .select({ banned: users.banned })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    if (!current) throw new UserFacingError("User not found", 404);
    const requestHeaders = await headers();
    if (deactivated) {
      await auth.api.banUser({
        body: { userId: id, banReason: "Deactivated by an admin" },
        headers: requestHeaders,
      });
      // Better Auth's link rows: identifier reset-password:<token>, value the user id.
      await db
        .delete(authVerifications)
        .where(
          and(
            eq(authVerifications.value, id),
            like(authVerifications.identifier, "reset-password:%")
          )
        );
    } else {
      await auth.api.unbanUser({ body: { userId: id }, headers: requestHeaders });
    }
    return { wasDeactivated: Boolean(current.banned) };
  }

  /**
   * Email the password email: Better Auth's reset link, worded when it's sent
   * (set-up, choose a password or reset; none for a deactivated login).
   */
  async sendPasswordEmail(email: string): Promise<void> {
    await auth.api.requestPasswordReset({ body: { email, redirectTo: "/reset-password" } });
  }

  /**
   * The password email this login gets now (sign-in-state.ts), with its
   * address: null as `kind` when it's deactivated; null when there's no such
   * login.
   */
  async passwordEmailOf(id: string): Promise<{ email: string; kind: PasswordEmail | null } | null> {
    const marks = await loginMarksOf(db, id);
    return marks && { email: marks.email, kind: passwordEmailFor(marks) };
  }

  /** Sends the set-up email when this login hasn't signed in yet. True when it went. */
  async sendSetUpEmail(id: string): Promise<boolean> {
    const login = await this.passwordEmailOf(id);
    if (login?.kind !== "setup") return false;
    await this.sendPasswordEmail(login.email);
    return true;
  }

  /**
   * The team a trip or an inquiry can be assigned to: active logins whose
   * roles take trips (trip:claim, TRIP_CLAIM_ROLES: admins, super admins and
   * Operations).
   */
  async getTripTakers() {
    return db
      .select({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
        profileImage: users.profileImage,
      })
      .from(users)
      .where(and(holdsAnyRoleSql(users.role, TRIP_CLAIM_ROLES), notDeactivatedSql()))
      .orderBy(desc(users.createdAt))
      .limit(50);
  }

  /**
   * What decides who may change this login (loginLockedFor, user.data.ts):
   * its roles, the email it signs in with, and whether it's on an owner's
   * team. With its name, for the super admins' email about a change to it
   * (alertAccessChange). Null when there's no such login.
   */
  async loginGuardOf(id: string): Promise<{
    roles: Role[];
    email: string;
    emailVerified: boolean;
    name: string;
    onOwnerTeam: boolean;
    /** Deactivated (banned): can't sign in. */
    deactivated: boolean;
  } | null> {
    const [row] = await db
      .select({
        role: users.role,
        email: users.email,
        emailVerified: users.emailVerified,
        name: users.name,
        onOwnerTeam: onOwnerTeamSql(users.id),
        banned: users.banned,
      })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    return row
      ? {
          roles: parseRoles(row.role),
          email: row.email,
          emailVerified: row.emailVerified === true,
          name: row.name,
          onOwnerTeam: row.onOwnerTeam === true,
          deactivated: row.banned === true,
        }
      : null;
  }

  /** Accounts that have verified this (E.164) number — at most two, enough to spot a shared number. */
  async findVerifiedPhoneAccounts(phone: string): Promise<{ id: string }[]> {
    return db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.phoneNumber, phone), eq(users.phoneVerified, true)))
      .limit(2);
  }
}

export const userService = new UserService();
