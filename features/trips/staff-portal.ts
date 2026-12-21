import { rolesCan, type PermissionRequest } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";

/**
 * Which staff portal a page is in: the admin's (/admin) or the broker
 * portal (/brokers). The route decides it, not the viewer's roles: an admin
 * who is also a broker opens /brokers to work as a broker, so everything
 * there (back arrows, row links, redirects) stays under /brokers, and the
 * page shows what a broker sees. Pure, so the doors and their tests share it.
 */
export type StaffPortal = "admin" | "broker";

/**
 * A portal named by the browser (a server action's argument). Anything but
 * "broker" is the admin portal, which is only ever the viewer's own roles
 * (portalCan), so a made-up value can't widen anything.
 */
export function parsePortal(value: unknown): StaffPortal {
  return value === "broker" ? "broker" : "admin";
}

/**
 * What the viewer may see and do on a page in this portal: in the admin
 * portal, what their own roles allow; in the broker portal, only what the
 * broker role allows as well, so an admin there sees what a broker sees (no
 * KOS keeps, owner pay, refunds or assigning). A lens on the page only:
 * which trips they may open, and every action's own check, stay theirs.
 */
export function portalCan(
  user: Pick<SessionUser, "roles">,
  portal: StaffPortal,
  request: PermissionRequest
): boolean {
  return rolesCan(user.roles, request) && (portal === "admin" || rolesCan(["broker"], request));
}

/** Where trips open, and new ones start, in this portal: staff's /admin/trips (isStaff), else the broker portal's. */
export function tripsBaseFor(
  user: Pick<SessionUser, "isStaff">,
  portal: StaffPortal
): "/admin/trips" | "/brokers/trips" {
  return portal === "admin" && user.isStaff ? "/admin/trips" : "/brokers/trips";
}
