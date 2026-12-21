"use client";

import { createContext, useCallback, useContext, type ReactNode } from "react";
import { rolesCan, type PermissionRequest, type Role } from "@/shared/lib/auth/permissions";

const AdminRoles = createContext<readonly Role[] | null>(null);

/**
 * The signed-in staff member's roles, for the admin shell's screens (the
 * admin layout passes them). Screens follow permissions with them: a pill,
 * a tab, a + item, a search row or a form field shows only to a role that
 * may use it. A courtesy, never the protection: every door checks again.
 */
export function AdminAccessProvider({
  roles,
  children,
}: {
  roles: readonly Role[];
  children: ReactNode;
}) {
  return <AdminRoles.Provider value={roles}>{children}</AdminRoles.Provider>;
}

/**
 * May the signed-in staff member do this? The same check as `can()` on the
 * server (rolesCan). Outside the admin layout nothing is allowed, so a
 * screen used elsewhere shows less, never more.
 */
export function useAdminCan(): (request: PermissionRequest) => boolean {
  const roles = useContext(AdminRoles);
  return useCallback(
    (request: PermissionRequest) => roles !== null && rolesCan([...roles], request),
    [roles]
  );
}
