import "server-only";

import { eq, sql, type SQL } from "drizzle-orm";
import { headers } from "next/headers";

import { db } from "@/database/client";
import { users } from "@/database/schema";
import { auth } from "@/shared/lib/auth/auth";
import { formatRoles, parseRoles, type Role } from "@/shared/lib/auth/permissions";
import type { AssignableRole, CrewJobRole } from "./user-roles.constants";

/**
 * Changes to someone's roles. Access (admin, super admin, the department
 * roles, broker) goes through Better Auth's admin API, which checks the
 * caller may do it (user:set-role; the door checks team:manage too). Captain
 * and crew are written here instead, after the door's own check (CREW_JOBS,
 * features/profiles/profiles.data.ts): the role is fixed by the server, and
 * Operations, who make captains and crew, hold no user:set-role.
 */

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
 * Writes a captain or crew change to the login's roles. No cookie caches the
 * session (auth.ts), so it applies on their next request, as Better Auth's
 * setRole would.
 */
async function writeJobRoles(userId: string, list: Role[]): Promise<void> {
  await db
    .update(users)
    .set({ role: formatRoles(list), updatedAt: new Date() })
    .where(eq(users.id, userId));
}

/**
 * Makes someone a captain or crew (the door checked CREW_JOBS). Returns their
 * roles before and after, for the caller to log (recordRoleChange), or null
 * when there's no such user.
 */
export async function addUserRole(
  userId: string,
  role: CrewJobRole
): Promise<{ before: Role[]; after: Role[] } | null> {
  const [current] = await db
    .select({ role: users.role })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!current) return null;
  const list = parseRoles(current.role);
  if (list.includes(role)) return { before: list, after: list };
  const after = [...list, role];
  await writeJobRoles(userId, after);
  return { before: list, after };
}

/**
 * Takes captain or crew away (Stop being a captain or crew), read fresh so
 * nothing else changes. Returns their roles before and after, for the caller
 * to log (recordRoleChange), or null when there's no such user.
 */
export async function removeUserRole(
  userId: string,
  role: CrewJobRole
): Promise<{ before: Role[]; after: Role[] } | null> {
  const [current] = await db
    .select({ role: users.role })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!current) return null;
  const list = parseRoles(current.role);
  if (!list.includes(role)) return { before: list, after: list };
  const after = parseRoles(formatRoles(list.filter((r) => r !== role)));
  await writeJobRoles(userId, after);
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
