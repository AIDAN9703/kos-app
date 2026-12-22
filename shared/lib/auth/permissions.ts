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
    // change a trip at any stage, and the team's changes: no-show, reopen, complete
    // (cancelling a trip that received money is cancel-paid; with nothing received, mark-lost)
    "edit",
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
    // Who is on an owner's team: invite anyone, change a member's role, take one out (the
    // Owner role sees the owner's money), and put a login that opens the admin portal in an
    // owner at all.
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
  team: ["manage"], // who holds a staff role (admin, super admin, ops, finance, marketing) or broker, and changes to those logins
  company: ["view", "manage"], // money not tied to a trip (other income, overhead) and the company take: see it, enter it
} as const;

export const ac = createAccessControl(statement);

/**
 * An admin's statements: everything but money going out (refunds, owner
 * payouts, broker rates and their pay), changing settings, the team, and the
 * company's own income and overhead. That includes deleting a guest record
 * (customer:delete), an owner's team (owner:members) and moving boats
 * between owners (owner:move-boats), which other staff roles will not get.
 *
 * Of Better Auth's own user statements, only what the app's doors use for an
 * admin (features/users): read logins (list, get), add one (create), change
 * its name, phone and the password email (update) and its email (set-email),
 * deactivate (ban) and delete one, and set-role. set-role is what lets an
 * admin make any login a captain or crew, or stop it, their own and a staff
 * or broker one included (crewJobsLockedFor; recordRoleChange keeps a
 * broker's record, which needs it). Giving a staff level or Broker stays a
 * super admin's: every Access door checks team:manage first. No
 * impersonate, set-password or session statements: no screen uses them, and
 * every /admin/ endpoint is closed over HTTP (auth.ts).
 */
const ADMIN_USER = [
  "list",
  "get",
  "create",
  "update",
  "set-email",
  "set-role",
  "ban",
  "delete",
] as const;

const adminStatements = {
  user: ADMIN_USER,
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
  // company's own income and overhead. They keep Better Auth's whole admin
  // set, as before: impersonate, set-password and the session statements
  // stay theirs alone (no screen uses them; HTTP is closed).
  superadmin: ac.newRole({
    ...adminStatements,
    ...adminAc.statements,
    payment: [...statement.payment],
    payout: [...statement.payout],
    commission: [...statement.commission],
    settings: [...statement.settings],
    team: [...statement.team],
    company: [...statement.company],
  }),
  // The department roles (staff roles spec, "The roles"). Each is written out in
  // full, never spread from the admin's set: roles add up (rolesCan), and the
  // admin's carries Better Auth's set-email, set-role, ban and delete. One per
  // login, never with Admin or Broker (user.validation).
  // None holds owner:members, owner:move-boats, boat:edit-rates, payout:manage
  // or team:manage, which stay with admins and super admins.
  //
  // Operations: the day's work, with no KOS money. Every trip, lead, guest,
  // boat and owner, the guest's side of the money (the price, what they paid,
  // their balance), the settings to read. Works trips and leads from the rate
  // card, claims and is given trips, the owner's yes, captains and crew,
  // confirms, marks lost, sets the payment schedule; edits boats (not what sets
  // the margin), blocks dates and owners' contact details (never who is on an
  // owner's team); adds guests, captains and crew and changes names and phones
  // (user create and update: never a login's email, roles or deletion).
  ops: ac.newRole({
    portal: ["admin"],
    user: ["list", "get", "create", "update"],
    inquiry: ["view", "view-all", "create", "edit", "claim", "assign"],
    customer: ["view", "view-all", "edit"],
    trip: [
      "view",
      "view-all",
      "create",
      "draft",
      "edit",
      "price",
      "send",
      "claim",
      "assign",
      "confirm",
      "mark-lost",
      "set-schedule",
    ],
    owner: ["view", "edit"],
    boat: ["view", "edit", "block"],
    settings: ["view"],
  }),
  // Finance: reads every trip with all its money, Money (To collect, To pay,
  // Commissions, Financials and the CSV), the company's own money, and records
  // and corrects a Zelle, cash or check payment. Changes nothing else: no
  // trip, price, boat or owner, no refunds, no paying owners or brokers. No
  // boat statement: boat:view opens only the staff boat pickers (the trip
  // composer, a trip's Add a boat and Change boat), which they never reach;
  // a trip's boats come with the trip (trip:view).
  finance: ac.newRole({
    portal: ["admin"],
    user: ["list", "get"],
    customer: ["view", "view-all"],
    inquiry: ["view", "view-all"],
    trip: ["view", "view-all", "view-economics"],
    owner: ["view"],
    payment: ["record-manual", "correct"],
    payout: ["view"],
    commission: ["view-all"],
    company: ["view"],
    settings: ["view"],
  }),
  // Marketing: Campaigns (the marketing contacts and email broadcasts) and the
  // Blog, and nothing else. The campaigns' mailing address stays a super
  // admin's (settings:edit).
  marketing: ac.newRole({
    portal: ["admin"],
    marketing: ["send"],
    blog: ["edit"],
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

/**
 * An admin or a super admin (a super admin is an admin too): a label only,
 * for the words a screen shows (the Access row, the profile's chips). Doors
 * never ask it: who may open the admin portal is holdsAdminPortal, and what
 * they may do there is the permissions.
 */
export function hasAdminRole(list: readonly string[]): boolean {
  return list.includes("admin") || list.includes("superadmin");
}

/**
 * These roles open the admin portal (portal:admin): the staff. Admins, super
 * admins, Operations, Finance and Marketing. Brokers have their own portal.
 */
export function holdsAdminPortal(list: readonly Role[]): boolean {
  return rolesCan([...list], { portal: ["admin"] });
}

/** Every role that grants all of `request` on its own, in the role table's order. */
export function rolesHolding(request: PermissionRequest): Role[] {
  return (Object.keys(roles) as Role[]).filter((role) => roles[role].authorize(request).success);
}

/**
 * The roles that open the admin portal (portal:admin), worked out from the
 * role table: admin, super admin, ops, finance and marketing. Any query that needs the staff's
 * role names takes them from here (shared/lib/auth/role-sql.ts), never
 * typed out. (TEAM_ACCESS, in features/users, is Settings > Workspace members' levels.)
 */
export const PORTAL_ROLES: readonly Role[] = rolesHolding({ portal: ["admin"] });

/**
 * The roles a trip or a lead can be given to, and who claim one
 * (trip:claim): the KOS team who take the work. Admin, super admin and
 * Operations. A broker isn't one of them: a broker is given only their own
 * clients' work (features/pipeline/use-cases/assignee.ts).
 */
export const TRIP_CLAIM_ROLES: readonly Role[] = rolesHolding({ trip: ["claim"] });

/** These roles take trips (trip:claim): a trip or a lead may be given to them. */
export function claimsTrips(list: readonly Role[]): boolean {
  return rolesCan([...list], { trip: ["claim"] });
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
