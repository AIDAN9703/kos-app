import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements } from "better-auth/plugins/admin/access";

/**
 * Who may do what. Shared by the server and the browser, so nothing here may
 * import server code.
 *
 * Roles live on `user.role`, comma-separated: one person can hold several
 * (booking is open to everyone). Boat owners aren't a role: they're members
 * of an owner account (features/owner-accounts). A super admin is stored
 * with admin ("admin,superadmin"), so every admin door lets them in.
 *
 * Statements answer "may this role do X at all". WHICH rows (a broker's own
 * deals, a customer's own trips) is decided in queries.
 */
export const statement = {
  // user + session management for the admin plugin (list, ban, impersonate…)
  ...defaultStatements,
  // The rebuild's statements (ARCHITECTURE section 9). WHICH rows stays a
  // query's job: a broker sees only their own.
  // May open the admin portal at all (the staff's door). Brokers have their own portal.
  portal: ["admin"],
  inquiry: ["view", "view-all", "create", "edit", "claim", "assign"],
  customer: [
    "view",
    "view-all",
    "edit",
    "delete", // delete a guest record added by mistake (one with nothing on it)
  ],
  trip: [
    "view",
    "view-all",
    "create",
    "draft", // change a trip until it's booked: its details, boats and notes
    "edit", // change a trip at any stage, and the team's changes: no-show, reopen, cancel
    "price",
    "send",
    "claim",
    "assign",
    "confirm",
    "mark-lost",
    "cancel-paid", // cancel a trip that received money (with nothing received, it's mark-lost)
    "discount", // a discount, or a price under the rate card
    "pay-later",
    "set-schedule",
    "owner-pay",
    "view-economics", // the company's costs, margin and owner pay
  ],
  payment: ["record-manual", "refund", "correct"],
  payout: ["view", "manage"],
  owner: [
    "view",
    "edit",
    // Make someone an Owner of an owner (invite or promote: the Owner role sees the owner's
    // money), and put a login that opens the admin portal in an owner at all.
    "members",
    // Move boats between owners when who is paid moves with them: a correction, or trips
    // that carry owner pay (owner:edit alone sets up a boat's owner when nothing is paid yet).
    "move-boats",
  ],
  commission: ["view-own", "view-all", "manage"],
  boat: [
    "view",
    "edit",
    "delete",
    "block",
    // What sets KOS's margin on a boat: the rates and owner nets, the markup, the cleaning
    // fee, add-on costs and vendors (boat:edit alone changes the rest of the boat).
    "edit-rates",
  ],
  blog: ["edit"], // write, publish and delete news posts
  marketing: ["send"], // marketing contacts and email campaigns
  settings: ["view", "edit"], // business rules, regions, automations, the mailing address
  team: ["manage"], // who holds admin, super admin or broker, and changes to those logins
  company: ["view", "manage"], // money not tied to a trip (other income, overhead) and the company take: see it, enter it
} as const;

export const ac = createAccessControl(statement);

/**
 * An admin's statements: everything but money going out (refunds, owner
 * payouts, broker rates and their pay), changing settings, the team, and the
 * company's own income and overhead. That includes deleting a guest record
 * (customer:delete), an owner's team (owner:members) and moving boats
 * between owners (owner:move-boats), which other staff roles will not get.
 */
const adminStatements = {
  ...adminAc.statements,
  portal: ["admin"],
  inquiry: [...statement.inquiry],
  customer: [...statement.customer],
  trip: [...statement.trip],
  payment: ["record-manual", "correct"],
  payout: ["view"],
  owner: [...statement.owner],
  commission: ["view-own", "view-all"],
  boat: [...statement.boat],
  blog: ["edit"],
  marketing: ["send"],
  settings: ["view"],
} as const;

export const roles = {
  admin: ac.newRole(adminStatements),
  // The founders: everything an admin does, plus refunds, owner payouts,
  // broker rates and their pay, changing settings, the team, and the
  // company's own income and overhead.
  superadmin: ac.newRole({
    ...adminStatements,
    payment: [...statement.payment],
    payout: [...statement.payout],
    commission: [...statement.commission],
    settings: [...statement.settings],
    team: [...statement.team],
    company: [...statement.company],
  }),
  // An outside broker, in the broker portal (/brokers): quotes for their own
  // clients. Adds a lead or a trip, prices it from the rate card plus add-ons,
  // changes it until it's booked (draft), sends the quote and the pay link,
  // and sees their own commission and the boats. The KOS team does the rest:
  // claiming, the owner's yes, captains, payments, discounts, closing a trip.
  broker: ac.newRole({
    inquiry: ["view", "create", "edit"],
    customer: ["view", "edit"],
    trip: ["view", "create", "draft", "price", "send"],
    commission: ["view-own"],
    boat: ["view"],
  }),
  captain: ac.newRole({}),
  crew: ac.newRole({}),
  customer: ac.newRole({}),
};

export type Role = keyof typeof roles;

export const DEFAULT_ROLE: Role = "customer";

const KNOWN_ROLES = new Set<string>(Object.keys(roles));

/** "admin,broker" → ["admin", "broker"]; unknown entries (like the retired "owner") are dropped. */
export function parseRoles(value: string | null | undefined): Role[] {
  const parsed = (value ?? "")
    .split(",")
    .map((role) => role.trim())
    .filter((role): role is Role => KNOWN_ROLES.has(role));
  return parsed.length > 0 ? parsed : [DEFAULT_ROLE];
}

/** An admin or a super admin: on the team (a super admin is an admin too). Roles or People's chips. */
export function hasAdminRole(list: readonly string[]): boolean {
  return list.includes("admin") || list.includes("superadmin");
}

/**
 * These roles open the admin portal (portal:admin): admins and super admins
 * today. Brokers have their own portal.
 */
export function holdsAdminPortal(list: readonly Role[]): boolean {
  return rolesCan([...list], { portal: ["admin"] });
}

/** Inverse of parseRoles; "customer" only when nothing else applies. */
export function formatRoles(list: Role[]): string {
  const unique = [...new Set(list)].filter((role) => role !== DEFAULT_ROLE);
  return unique.length > 0 ? unique.join(",") : DEFAULT_ROLE;
}

/** What a permission check asks for, e.g. { trip: ["view-all"] }. */
export type PermissionRequest = Parameters<(typeof roles)["admin"]["authorize"]>[0];

/**
 * True when any of these roles grants everything asked for. This is Better
 * Auth's own role check, run locally against the roles above: no request, and
 * the same answer on the server and in the browser.
 */
export function rolesCan(list: Role[], request: PermissionRequest): boolean {
  return list.some((role) => roles[role].authorize(request).success);
}
