import "server-only";

import { eq, sql, type SQL } from "drizzle-orm";
import { headers } from "next/headers";

import { db } from "@/database/client";
import { users } from "@/database/schema";
import { auth } from "@/shared/lib/auth/auth";
import { formatRoles, parseRoles, type Role } from "@/shared/lib/auth/permissions";
import type { AssignableRole } from "./user-roles.constants";

/**
 * Admin changes to someone's roles, through Better Auth's admin API, which
 * checks the caller may do it (user:set-role).
 */

export { ASSIGNABLE_ROLES, type AssignableRole } from "./user-roles.constants";

/** WHERE clause: the user holds `role`. */
export function hasRoleSql(role: Role): SQL {
  return sql`${role} = ANY(string_to_array(${users.role}, ','))`;
}

/** WHERE clause: the account isn't deactivated (a Better Auth ban). */
export function notDeactivatedSql(): SQL {
  return sql`${users.banned} IS NOT TRUE`;
}

export async function setUserRoles(userId: string, list: Role[]): Promise<void> {
  await auth.api.setRole({
    body: { userId, role: parseRoles(formatRoles(list)) },
    headers: await headers(),
  });
}

/**
 * Gives someone one more role. Returns their roles before and after, for the
 * caller to log (recordRoleChange), or null when there's no such user.
 */
export async function addUserRole(
  userId: string,
  role: Role
): Promise<{ before: Role[]; after: Role[] } | null> {
  const [current] = await db.select({ role: users.role }).from(users).where(eq(users.id, userId)).limit(1);
  if (!current) return null;
  const list = parseRoles(current.role);
  if (list.includes(role)) return { before: list, after: list };
  const after = [...list, role];
  await setUserRoles(userId, after);
  return { before: list, after };
}

/**
 * Takes one role away (Stop being a captain or crew), read fresh so nothing
 * else changes. Returns their roles before and after, for the caller to log
 * (recordRoleChange), or null when there's no such user.
 */
export async function removeUserRole(
  userId: string,
  role: Role
): Promise<{ before: Role[]; after: Role[] } | null> {
  const [current] = await db.select({ role: users.role }).from(users).where(eq(users.id, userId)).limit(1);
  if (!current) return null;
  const list = parseRoles(current.role);
  if (!list.includes(role)) return { before: list, after: list };
  const after = parseRoles(formatRoles(list.filter((r) => r !== role)));
  await setUserRoles(userId, after);
  return { before: list, after };
}

/**
 * The roles to store after a super admin edits the assignable ones: keeps
 * captain and crew (managed elsewhere) and replaces the rest.
 */
export function mergeAssignableRoles(currentRole: string | null, picked: AssignableRole[]): Role[] {
  const kept = parseRoles(currentRole).filter((role) => role === "captain" || role === "crew");
  return [...kept, ...picked];
}
