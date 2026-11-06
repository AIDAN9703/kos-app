import "server-only";

import { APIError } from "better-auth/api";
import { and, desc, eq, like, or, sql } from "drizzle-orm";
import { headers } from "next/headers";

import { db } from "@/database/client";
import {
  authVerifications,
  captainProfiles,
  crewProfiles,
  customers,
  users,
} from "@/database/schema";
import { membershipsWithBoats } from "@/features/owner-accounts/owner-accounts.service";
import {
  getSignInMethods,
  hasRoleSql,
  hasSession,
  mergeAssignableRoles,
  notDeactivatedSql,
  setUserRoles,
} from "@/features/users/user-access.service";
import { passwordEmailFor, signInState, type PasswordEmail } from "@/features/users/sign-in-state";
import type { AssignableRole } from "@/features/users/user-roles.constants";
import type { AdminUserAccount, LoginDetailChange } from "@/features/users/user.types";
import type { CreateUserData, UpdateUserDetailsInput } from "@/features/users/user.validation";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { auth } from "@/shared/lib/auth/auth";
import { formatRoles, parseRoles, type Role } from "@/shared/lib/auth/permissions";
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
    const [row] = await db
      .select({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        name: users.name,
        email: users.email,
        emailVerified: users.emailVerified,
        phoneNumber: users.phoneNumber,
        phoneVerified: users.phoneVerified,
        profileImage: users.profileImage,
        role: users.role,
        banned: users.banned,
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

    const signInMethods = await getSignInMethods(id);
    const owners = await membershipsWithBoats(id);
    const canDelete = await this.hasNoRecords(id);
    const phoneVerified = Boolean(row.phoneVerified);
    return {
      id: row.id,
      firstName: row.firstName,
      lastName: row.lastName,
      name: row.name,
      email: row.email,
      emailVerified: row.emailVerified,
      phoneNumber: row.phoneNumber,
      phoneVerified,
      profileImage: row.profileImage,
      roles: parseRoles(row.role),
      deactivated: Boolean(row.banned),
      createdAt: row.createdAt,
      stripeCustomerId: row.stripeCustomerId,
      signInMethods,
      signInState: signInState({
        providers: signInMethods,
        emailVerified: row.emailVerified,
        phoneVerified,
        hasSession: await hasSession(id),
      }),
      captainStatus: row.captainStatus,
      crewStatus: row.crewStatus,
      owners,
      canDelete,
    };
  }

  /**
   * True when nothing points at this person, so deleting them loses no
   * history: no trips or inquiries as a customer, none worked by them, no
   * boat they captained or crewed, no payment they recorded, no event they
   * did or that's about them, no review they wrote. (Owner memberships go
   * with them; the owner and its boats stay.) Events about them matter
   * because event.subject_user_id cascades: deleting the login would take
   * rows like "Captain: X" off a trip's timeline (SCHEMA-REVIEW 4.7), and
   * the customer link a verified email makes, so those block.
   *
   * One kind doesn't: a change to the login's own access or details on
   * nothing but the login itself (user.roles_changed, user.deactivated,
   * user.reactivated or user.details_changed with no trip, inquiry,
   * customer, owner or boat on the row). It only
   * records the login's own access or details, nobody else's history shows it, and it
   * goes with the login, so a login made by mistake through Add user (which
   * logs the roles it was given) can still be deleted, deactivated first or
   * not.
   */
  async hasNoRecords(id: string): Promise<boolean> {
    const [row] = await db
      .select({
        used: sql<boolean>`(
          EXISTS (SELECT 1 FROM customer c JOIN trip t ON t.customer_id = c.id WHERE c.user_id = ${id})
          OR EXISTS (SELECT 1 FROM customer c JOIN inquiry i ON i.customer_id = c.id WHERE c.user_id = ${id})
          OR EXISTS (SELECT 1 FROM trip WHERE staff_user_id = ${id})
          OR EXISTS (SELECT 1 FROM inquiry WHERE staff_user_id = ${id})
          OR EXISTS (SELECT 1 FROM trip_boat WHERE captain_user_id = ${id})
          OR EXISTS (SELECT 1 FROM trip_boat_crew WHERE user_id = ${id})
          OR EXISTS (SELECT 1 FROM payment WHERE recorded_by_user_id = ${id})
          OR EXISTS (
            SELECT 1 FROM event e
            WHERE e.actor_user_id = ${id}
              OR (
                e.subject_user_id = ${id}
                AND NOT (
                  e.type IN (${EVENT_TYPES.ROLES_CHANGED}, ${EVENT_TYPES.USER_DEACTIVATED}, ${EVENT_TYPES.USER_REACTIVATED}, ${EVENT_TYPES.LOGIN_DETAILS_CHANGED})
                  AND num_nonnulls(e.trip_id, e.trip_boat_id, e.inquiry_id, e.customer_id, e.owner_account_id, e.boat_id) = 0
                )
              )
          )
          OR EXISTS (SELECT 1 FROM review WHERE reviewer_id = ${id})
        )`,
      })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    return row ? !row.used : false;
  }

  /**
   * Create an account with no password, holding its roles. Returns its id and
   * address. Nothing is emailed here: user.data.ts sends the set-up email
   * (sendPasswordEmail) and links their customer and broker rows afterwards.
   */
  async createUser(input: CreateUserData): Promise<{ id: string; email: string }> {
    const email = input.email.trim().toLowerCase();
    let createdId: string;
    try {
      const { user } = await auth.api.createUser({
        body: {
          email,
          name: displayName(input.firstName, input.lastName, email),
          role: parseRoles(formatRoles(input.roles)),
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

  /** Replace the admin, super admin and broker roles (captain and crew are kept). Returns the roles before and after. */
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
    const [row] = await db
      .select({
        email: users.email,
        emailVerified: users.emailVerified,
        phoneVerified: users.phoneVerified,
        banned: users.banned,
      })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    if (!row) return null;
    const kind = passwordEmailFor({
      providers: await getSignInMethods(id),
      emailVerified: row.emailVerified,
      phoneVerified: Boolean(row.phoneVerified),
      hasSession: await hasSession(id),
      deactivated: Boolean(row.banned),
    });
    return { email: row.email, kind };
  }

  /** Sends the set-up email when this login hasn't signed in yet. True when it went. */
  async sendSetUpEmail(id: string): Promise<boolean> {
    const login = await this.passwordEmailOf(id);
    if (login?.kind !== "setup") return false;
    await this.sendPasswordEmail(login.email);
    return true;
  }

  /** Delete an account outright — only when nothing points at it (see hasNoRecords). */
  async deleteUser(id: string): Promise<void> {
    if (!(await this.hasNoRecords(id))) {
      throw new UserFacingError(
        "This person has trips or history, so they can't be deleted. Deactivate them instead.",
        409
      );
    }
    await auth.api.removeUser({ body: { userId: id }, headers: await headers() });
  }

  /** The admins a trip or an inquiry can be assigned to: active admins and super admins. */
  async getAdmins() {
    return db
      .select({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
        profileImage: users.profileImage,
      })
      .from(users)
      .where(
        and(
          or(hasRoleSql("admin"), hasRoleSql("superadmin")),
          eq(users.status, "ACTIVE"),
          notDeactivatedSql()
        )
      )
      .orderBy(desc(users.createdAt))
      .limit(50);
  }

  /** A login's roles, or null when there's no such login. */
  async getRoles(id: string): Promise<Role[] | null> {
    const [row] = await db
      .select({ role: users.role })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    return row ? parseRoles(row.role) : null;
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
