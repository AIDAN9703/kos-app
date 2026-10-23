import "server-only";

import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { findCustomerByUser } from "@/features/customers/queries/customers.reads";
import { linkCustomerToUser } from "@/features/customers/use-cases";
import type { BoardRow } from "@/features/trips/board.types";
import { getBoardRows, listGuestTrips } from "@/features/trips/queries/trip-views.reads";
import { listTripIds } from "@/features/trips/queries/trips.reads";
import { recordRoleChange } from "@/features/users/use-cases";
import type { AssignableRole } from "@/features/users/user-roles.constants";
import { userService } from "@/features/users/user.service";
import type {
  AdminUserProfile,
  BookedSummary,
  PaginatedUsersResponse,
  UserOption,
  UserTripRow,
} from "@/features/users/user.types";
import {
  assignableRolesSchema,
  createUserSchema,
  updateUserDetailsSchema,
  type CreateUserInput,
  type UpdateUserDetailsInput,
  type UserFilterInput,
} from "@/features/users/user.validation";
import { BOOKED_STAGES, OPEN_STAGES } from "@/shared/domain/values";
import { staffActor } from "@/shared/lib/auth/actor";
import type { Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { invalidFieldsFrom, UserFacingError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import { isUuid } from "@/shared/lib/utils/general-utils";
import { sumCents } from "@/shared/money";

/**
 * Users data layer (admins): the people list, a person's page, and changes to
 * their account. Each function checks Better Auth's user permissions (list,
 * get, create, update, set-role, ban, delete). People manage their own
 * accounts through profile.data.ts instead.
 *
 * A person's page lists their trips from the trip reads: the ones they booked
 * (through the customer their verified email linked) and the open ones they
 * work. Every role change is logged, and granting the broker role gives them
 * a broker row (recordRoleChange). A new account is linked to its customer
 * (linkCustomerToUser), which happens only once the email is verified.
 */

/** Trips listed per section of a person's page. */
const TRIPS_LISTED = 50;

function tripRow(r: BoardRow): UserTripRow {
  const first = [...r.boats].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0];
  return {
    tripId: r.tripId,
    tripRef: r.tripRef,
    stage: r.stage,
    customerName: r.customerName,
    boatName: first?.name ?? null,
    startsAt: first?.startsAt ?? null,
    endsAt: first?.endsAt ?? null,
    timezone: r.timezone,
    totalCents: r.totalCents,
    balanceCents: r.balanceCents,
  };
}

/** Board rows for these trip ids, in the ids' order. */
async function tripRows(ids: string[]): Promise<UserTripRow[]> {
  if (ids.length === 0) return [];
  const rows = await getBoardRows(db, ids, new Date(), await getPolicy(db));
  const byId = new Map(rows.map((r) => [r.tripId, r]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [tripRow(row)] : [];
  });
}

/**
 * After their roles were saved: the change in the log, and their broker row
 * when they hold the broker role (made once, and put back in the pickers).
 */
async function recordRoles(me: SessionUser, userId: string, before: Role[], after: Role[]): Promise<void> {
  await runUseCase(recordRoleChange, { userId, before, after }, staffActor(me));
}

/**
 * Their booked trips (Reserved, Confirmed, Completed), every one of them, not
 * only the ones listed: how many, their value, and the next and last start.
 */
async function bookedSummary(customerId: string | null, now: Date): Promise<BookedSummary> {
  const all = customerId ? await listGuestTrips(db, customerId) : [];
  const booked = all.filter((t) => BOOKED_STAGES.includes(t.stage));
  const starts = booked.flatMap((t) => (t.startsAt ? [t.startsAt.getTime()] : []));
  const ahead = starts.filter((at) => at > now.getTime());
  const behind = starts.filter((at) => at <= now.getTime());
  return {
    trips: booked.length,
    valueCents: sumCents(booked.map((t) => t.totalCents)),
    nextAt: ahead.length > 0 ? new Date(Math.min(...ahead)) : null,
    lastAt: behind.length > 0 ? new Date(Math.max(...behind)) : null,
  };
}

function requireUserId(id: string): void {
  if (!isUuid(id)) throw new UserFacingError("User not found", 404);
}

// ============================================================================
// READS
// ============================================================================

export async function listUsers(filters?: UserFilterInput): Promise<PaginatedUsersResponse> {
  await assertCan({ user: ["list"] });
  return userService.getAllUsers(filters);
}

/** Everything the admin person page shows: the account, and their trips (every trip: admins). */
export async function getUserProfile(id: string): Promise<AdminUserProfile | null> {
  const me = await assertCan({ user: ["get"], trip: ["view-all"] });
  if (!isUuid(id)) return null;
  const account = await userService.getAdminAccount(id);
  if (!account) return null;

  const scope = { userId: me.id, viewAll: true };
  const customer = await findCustomerByUser(db, id);
  const theirs = customer
    ? await listTripIds(db, { customerId: customer.id, sort: "created", page: 1, pageSize: TRIPS_LISTED }, scope)
    : { ids: [], total: 0 };
  const isStaff = account.roles.includes("admin") || account.roles.includes("broker");
  const assigned = isStaff
    ? await listTripIds(
        db,
        { staff: id, stages: [...OPEN_STAGES], sort: "start", page: 1, pageSize: TRIPS_LISTED },
        scope
      )
    : { ids: [], total: 0 };

  return {
    ...account,
    customerId: customer?.id ?? null,
    booked: await bookedSummary(customer?.id ?? null, new Date()),
    trips: await tripRows(theirs.ids),
    tripsTotal: theirs.total,
    assignedTrips: await tripRows(assigned.ids),
    assignedTotal: assigned.total,
  };
}

/** People for the account pickers (a boat's owner, linking an account). */
export async function searchUserOptions(search?: string): Promise<UserOption[]> {
  await assertCan({ user: ["list"] });
  return userService.searchUserOptions(search);
}

export async function getUserOption(id: string): Promise<UserOption | null> {
  await assertCan({ user: ["list"] });
  return isUuid(id) ? userService.getUserOption(id) : null;
}

// ============================================================================
// WRITES
// ============================================================================

/**
 * Create an account and email them a link to choose a password. Returns its
 * id. The account and the email are done before the follow-ups run, so a
 * follow-up that fails doesn't fail the create: `accessIncomplete` says their
 * roles' log line and broker row didn't save (saving their access again
 * redoes both). The customer link is retried by itself when they verify.
 */
export async function createUser(input: CreateUserInput): Promise<{ id: string; accessIncomplete: boolean }> {
  const me = await assertCan({ user: ["create"] });
  const parsed = createUserSchema.safeParse(input);
  if (!parsed.success) throw invalidFieldsFrom(parsed.error);
  if (parsed.data.roles.length > 0) await assertCan({ user: ["set-role"] });
  const { id } = await userService.createUser(parsed.data);

  let accessIncomplete = false;
  if (parsed.data.roles.length > 0) {
    try {
      await recordRoles(me, id, [], parsed.data.roles);
    } catch (error) {
      console.error("[createUser] roles follow-up failed", error);
      accessIncomplete = true;
    }
  }
  try {
    // Links only a verified email; a new account's isn't yet, so this is
    // usually a no-op and the link happens when they verify (auth hooks).
    await runUseCase(linkCustomerToUser, { userId: id }, staffActor(me));
  } catch (error) {
    console.error("[createUser] customer link failed", error);
  }
  return { id, accessIncomplete };
}

/** Change a person's name, email or phone (one row of their page). */
export async function updateUserDetails(id: string, input: UpdateUserDetailsInput): Promise<void> {
  await assertCan({ user: ["update"] });
  requireUserId(id);
  const parsed = updateUserDetailsSchema.safeParse(input);
  if (!parsed.success) throw invalidFieldsFrom(parsed.error);
  await userService.updateDetails(id, parsed.data);
}

/** Set someone's admin / broker / owner access. You can't take away your own admin. */
export async function setUserAccess(id: string, roles: AssignableRole[]): Promise<void> {
  const me = await assertCan({ user: ["set-role"] });
  requireUserId(id);
  const picked = assignableRolesSchema.parse(roles);
  if (id === me.id && !picked.includes("admin")) {
    throw new UserFacingError("You can't remove your own admin access.");
  }
  const { before, after } = await userService.setAssignableRoles(id, picked);
  await recordRoles(me, id, before, after);
}

/** Email them a link to choose a new password (or their first one). */
export async function sendUserPasswordEmail(id: string): Promise<void> {
  await assertCan({ user: ["update"] });
  requireUserId(id);
  const profile = await userService.getUserOption(id);
  if (!profile) throw new UserFacingError("User not found", 404);
  await userService.sendPasswordEmail(profile.email);
}

/** Deactivate (signed out everywhere, can't sign in; history kept) or reactivate. */
export async function setUserDeactivated(id: string, deactivated: boolean): Promise<void> {
  const me = await assertCan({ user: ["ban"] });
  requireUserId(id);
  if (id === me.id) throw new UserFacingError("You can't deactivate your own account.");
  await userService.setDeactivated(id, deactivated);
}

/** Delete an account outright — only one with no trips or history. */
export async function deleteUser(id: string): Promise<void> {
  const me = await assertCan({ user: ["delete"] });
  requireUserId(id);
  if (id === me.id) throw new UserFacingError("You can't delete your own account here.");
  await userService.deleteUser(id);
}
