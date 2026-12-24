import { rolesCan, type Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import {
  AREA_LINKS,
  PORTAL_LINKS,
  adminHomeFor,
  areasFor,
} from "@/shared/lib/constants/navigation-data";
import { explicitCallback } from "./client/safe-redirect";

/**
 * Where signing in takes each person. Pure, and no "use client":
 * /after-sign-in, the (auth) layout, the 403 page and the page guards all
 * run it on the server.
 */

type LandingUser = Pick<
  SessionUser,
  "isStaff" | "isBroker" | "isOwner" | "isCaptain" | "isCrew"
> & {
  /** Their roles, which pick where a staff member's admin starts (staffHomeHref). */
  roles?: readonly Role[];
};

export interface Landing {
  href: string;
  label: string;
}

/** Guests, and anyone whose own area is the page they can't open. */
const PROFILE: Landing = { href: "/profile", label: "Your profile" };

/**
 * Where a staff member's admin starts (the staff roles spec's table): the
 * Dashboard (/admin) for admins, super admins, Operations and Finance, and
 * for a role without it the first page it opens (adminHomeFor): the
 * Marketing pill, on its Calendar, for Marketing. The proxy sends /admin there
 * too.
 */
export function staffHomeHref(roles: readonly Role[]): string {
  return adminHomeFor((request) => rolesCan([...roles], request))?.href ?? PORTAL_LINKS.admin.href;
}

/**
 * The person's own area: the first of their places in the one order
 * (areasFor: admin, then broker, then owner, then the captain dashboard,
 * then the crew page), else their profile. Staff (portal:admin: super
 * admins, admins, Operations, Finance, Marketing) land in the admin, on
 * their role's first page (staffHomeHref: the Dashboard, Marketing >
 * Calendar for Marketing); owners and managers (members of an owner account that isn't
 * KOS's, isOwner) on /owner; crew who aren't captains on /profile/crew. A
 * captain whose captain profile is missing is sent on to /profile by the
 * dashboard itself.
 */
export function landingFor(user: LandingUser): Landing {
  const [first] = areasFor(user);
  if (!first) return PROFILE;
  const { href, label } = AREA_LINKS[first];
  return { href: first === "admin" && user.roles ? staffHomeHref(user.roles) : href, label };
}

/**
 * Just signed in, or signed in already on a sign-in page: the page they
 * asked to come back to (explicitCallback: same site, not "/", not a sign-in
 * page), else their own area.
 */
export function afterSignInPath(user: LandingUser, callbackUrl?: string | null): string {
  return explicitCallback(callbackUrl) ?? landingFor(user).href;
}

/**
 * A page guard's answer for someone at a door that isn't theirs (`here`,
 * that area's path): their own area, or their profile when their area is
 * this one, so a guard can never send someone back to itself.
 */
export function wrongDoorPath(user: LandingUser, here: string): string {
  const { href } = landingFor(user);
  return href === here ? PROFILE.href : href;
}
