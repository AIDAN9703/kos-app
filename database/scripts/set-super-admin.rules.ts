/**
 * The pure parts of set-super-admin.ts: which database it may run on, and what a login's
 * roles become. No database, no environment read here: the script passes both in.
 */

import { DEPARTMENT_ROLES } from "../../features/users/user-roles.constants";
import {
  PROD_BRANCH,
  Refusal,
  directHost,
  resolveTarget as resolveDatabase,
  sameEndpoint,
  type Env,
} from "./target.rules";

export { PROD_BRANCH, Refusal, directHost, sameEndpoint };

export const ROLE_LABELS: Record<string, string> = {
  admin: "Admin",
  superadmin: "Super admin",
  ops: "Operations",
  finance: "Finance",
  marketing: "Marketing",
};

/**
 * The department roles (features/users/user-roles.constants.ts): each stands
 * alone on a login, never with Admin or Super admin, so giving super admin
 * takes one off, as the Access row would.
 */
const DEPARTMENTS: readonly string[] = DEPARTMENT_ROLES;

/**
 * Prod needs --prod, its host typed back and the release branch checked out. Without
 * --prod it is DATABASE_URL, refused when that is the prod host, and refused when
 * PROD_DATABASE_URL is unset, since the prod host can't be ruled out then (target.rules.ts,
 * the one rule every script here shares). `branch` is asked only for prod.
 */
export function resolveTarget(o: {
  prod: boolean;
  confirmProd?: string;
  env: Env;
  branch: () => string;
}): { label: string; url: URL } {
  return resolveDatabase({ ...o, toDo: "change a login on prod", defaultEnv: "DATABASE_URL" });
}

/** The roles that mean something, sorted, as recordRoleChange logs them ("customer" is what's left). */
export function held(roles: string[]): string[] {
  return [...new Set(roles.map((role) => role.trim()))]
    .filter((role) => role !== "" && role !== "customer")
    .sort();
}

/** How roles are shown and stored: comma-joined, "customer" when none is held. */
export function storedRoles(roles: string[]): string {
  return roles.length > 0 ? roles.join(",") : "customer";
}

export type RoleChange = {
  before: string[];
  after: string[];
  /** What goes in user.role. */
  stored: string;
  /** The Activity line, as the Access row words it. */
  summary: string;
  /** Said when giving super admin took a department role off ("Operations comes off: …"). */
  note?: string;
};

const named = (roles: string[]) => roles.map((role) => ROLE_LABELS[role] ?? role).join(", ");

/**
 * What giving or taking super admin does to a login's stored roles; null when there is
 * nothing to do. Giving adds admin too (a super admin is stored "admin,superadmin") and
 * takes off a department role (Operations, Finance, Marketing), which stands alone on a
 * login, so the app never meets a combination its own saves refuse; taking it away keeps
 * admin and every other role.
 */
export function roleChange(stored: string | null, remove: boolean): RoleChange | null {
  const before = held((stored ?? "").split(","));
  if (before.includes("superadmin") !== remove) return null;
  const after = remove
    ? before.filter((role) => role !== "superadmin")
    : held([...before.filter((role) => !DEPARTMENTS.includes(role)), "admin", "superadmin"]);
  const added = after.filter((role) => !before.includes(role));
  const removed = before.filter((role) => !after.includes(role));
  const parts = [
    added.length > 0 ? `added ${named(added)}` : null,
    removed.length > 0 ? `removed ${named(removed)}` : null,
  ].filter(Boolean);
  const dropped = remove ? [] : removed;
  return {
    before,
    after,
    stored: storedRoles(after),
    summary: `Roles changed: ${parts.join("; ")}`,
    ...(dropped.length > 0
      ? {
          note: `${named(dropped)} comes off: it stands alone on a login, and a super admin does all it did.`,
        }
      : {}),
  };
}
