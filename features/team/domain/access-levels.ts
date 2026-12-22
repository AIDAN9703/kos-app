import { ADMIN_PAGE_ACCESS, type AdminPage } from "@/features/admin/page-access";
import { MONEY_TAB_ACCESS } from "@/features/money/domain/money-tabs";
import {
  CREW_JOBS,
  rolesForTeamAccess,
  type TeamAccess,
} from "@/features/users/user-roles.constants";
import {
  SEE_COMMISSIONS,
  SEE_COMPANY,
  SEE_ECONOMICS,
  SEE_PAYOUTS,
} from "@/shared/lib/auth/money-access";
import { roles, rolesCan, type PermissionRequest } from "@/shared/lib/auth/permissions";

/**
 * What each access level can and can't do, as two short lists under its
 * badge (Settings > Workspace members' Access levels and its level cards,
 * PORTALS 3.5). Every line carries its proof against the real rules, so the
 * words can't drift from the permissions: access-levels.test.ts runs every
 * proof for its level. Pure and client-safe.
 */

/**
 * What proves a line: a permission request (rolesCan on the level's roles),
 * or an admin page's door (ADMIN_PAGE_ACCESS: any one of its list, as
 * requirePage asks).
 */
export type AccessProof = { may: PermissionRequest } | { page: AdminPage };

/** One line: a few plain words, and what proves them. */
export interface AccessLine {
  words: string;
  /** Every proof holds on a Can line; none holds on a Can't line. */
  check: readonly AccessProof[];
}

export interface AccessLevelLists {
  can: readonly AccessLine[];
  /** Empty only for Super admin, whose side says NOTHING_OFF_LIMITS. */
  cant: readonly AccessLine[];
}

/** Super admin's Can't side (access-levels.test.ts checks they hold every action). */
export const NOTHING_OFF_LIMITS = "Nothing";

const may = (request: PermissionRequest): AccessProof => ({ may: request });
const page = (key: AdminPage): AccessProof => ({ page: key });

/** Admin's and Operations' first line: every trip and lead, worked, and the calendar. */
const TRIPS_LEADS_CALENDAR: AccessLine = {
  words: "Trips, leads and calendar",
  check: [
    may({ trip: ["view-all", "create", "edit"] }),
    may({ inquiry: ["view-all", "create", "edit"] }),
    page("calendar"),
  ],
};

const RECORD_MANUAL: AccessLine = {
  words: "Record Zelle, cash and check",
  check: [may({ payment: ["record-manual"] })],
};

/**
 * settings:edit: business rules, regions, automations and the campaigns'
 * mailing address. Not "Change settings": Admins and Operations add and
 * change add-ons in Settings > Add-ons (boat:edit).
 */
const CHANGE_SETTINGS: AccessLine = {
  words: "Change business rules or regions",
  check: [may({ settings: ["edit"] })],
};

/** The lists, by level. The badges and the cards show them in TEAM_ACCESS's order. */
export const TEAM_ACCESS_LISTS: Record<TeamAccess, AccessLevelLists> = {
  superadmin: {
    can: [
      { words: "Everything an admin can", check: [may(roles.admin.statements)] },
      { words: "Invite and change members", check: [may({ team: ["manage"] })] },
      {
        words: "Give refunds and pay owners",
        check: [may({ payment: ["refund"] }), may({ payout: ["manage"] })],
      },
      { words: "Set broker rates, pay brokers", check: [may({ commission: ["manage"] })] },
      {
        words: "Settings and company money",
        check: [may({ settings: ["edit"] }), may({ company: ["view", "manage"] })],
      },
    ],
    cant: [],
  },
  admin: {
    can: [
      TRIPS_LEADS_CALENDAR,
      {
        words: "Boats, owners and the Directory",
        check: [page("boats"), page("owner"), page("people"), may({ owner: ["edit"] })],
      },
      { words: "See trip money and payouts", check: [may(SEE_ECONOMICS), may(SEE_PAYOUTS)] },
      RECORD_MANUAL,
      // The Marketing pill: what the Marketing level has, admins have too.
      {
        words: "Campaigns, mailing list and blog",
        check: [page("campaigns"), page("mailingList"), page("blog")],
      },
    ],
    cant: [
      { words: "Invite or change members", check: [may({ team: ["manage"] })] },
      {
        words: "Give refunds or pay owners",
        check: [may({ payment: ["refund"] }), may({ payout: ["manage"] })],
      },
      { words: "Set broker rates or pay brokers", check: [may({ commission: ["manage"] })] },
      CHANGE_SETTINGS,
      { words: "Company income and overhead", check: [may(SEE_COMPANY)] },
    ],
  },
  ops: {
    can: [
      TRIPS_LEADS_CALENDAR,
      { words: "Boats and owners' details", check: [page("boats"), may({ owner: ["edit"] })] },
      { words: "Guests, captains and crew", check: [may(CREW_JOBS), may({ customer: ["edit"] })] },
      // Money > To collect.
      { words: "What guests pay and owe", check: [may(MONEY_TAB_ACCESS.collect)] },
    ],
    cant: [
      {
        words: "KOS's cut or owner pay",
        check: [may(SEE_ECONOMICS), may({ trip: ["owner-pay"] })],
      },
      // Money's To pay and Commissions tabs.
      { words: "Payouts or broker commissions", check: [may(SEE_PAYOUTS), may(SEE_COMMISSIONS)] },
      { words: "Discounts or prices under the rate card", check: [may({ trip: ["discount"] })] },
      {
        words: "Record payments or give refunds",
        check: [may({ payment: ["record-manual"] }), may({ payment: ["refund"] })],
      },
      CHANGE_SETTINGS,
    ],
  },
  finance: {
    can: [
      {
        words: "All the money and every Money tab",
        check: [may(SEE_ECONOMICS), may(SEE_COMPANY), ...Object.values(MONEY_TAB_ACCESS).map(may)],
      },
      // getFinancialsCsv's door.
      { words: "The accountant's CSV", check: [may({ trip: ["view-all", "view-economics"] })] },
      RECORD_MANUAL,
      {
        words: "Read trips, leads and the Directory",
        check: [may({ trip: ["view-all"] }), may({ inquiry: ["view-all"] }), page("people")],
      },
    ],
    cant: [
      {
        words: "Change trips, prices or boats",
        check: [
          may({ trip: ["edit"] }),
          may({ trip: ["draft"] }),
          may({ trip: ["price"] }),
          may({ boat: ["edit"] }),
        ],
      },
      {
        words: "Add or change people",
        check: [may({ user: ["create"] }), may({ user: ["update"] }), may({ customer: ["edit"] })],
      },
      {
        words: "Give refunds or pay anyone",
        check: [
          may({ payment: ["refund"] }),
          may({ payout: ["manage"] }),
          may({ commission: ["manage"] }),
        ],
      },
      // Money > Financials' Add income and Add overhead: they read the company's money only.
      { words: "Enter company income or overhead", check: [may({ company: ["manage"] })] },
      CHANGE_SETTINGS,
    ],
  },
  marketing: {
    // The Marketing pill's sections, by their names there.
    can: [
      { words: "Campaigns", check: [page("campaigns")] },
      { words: "Mailing list", check: [page("mailingList")] },
      { words: "Blog", check: [page("blog")] },
    ],
    cant: [
      // Not "people": the Mailing list they work on names its contacts, many of them guests.
      {
        words: "Trips, boats or the Directory",
        check: [page("trips"), page("calendar"), page("boats"), page("people"), page("person")],
      },
      {
        words: "Any money",
        check: [
          page("money"),
          may(SEE_ECONOMICS),
          may({ payment: ["record-manual"] }),
          may(SEE_COMPANY),
        ],
      },
      { words: "Settings", check: [page("settings"), page("team"), page("addOns")] },
    ],
  },
};

/** Whether a level passes one proof, by the same rules the doors and requirePage use. */
export function levelPasses(access: TeamAccess, proof: AccessProof): boolean {
  const held = rolesForTeamAccess(access);
  const can = (request: PermissionRequest) => rolesCan(held, request);
  return "may" in proof ? can(proof.may) : ADMIN_PAGE_ACCESS[proof.page].some(can);
}
