import {
  Anchor,
  Award,
  Banknote,
  Calendar,
  CalendarDays,
  Crown,
  Handshake,
  KeyRound,
  LayoutDashboard,
  Megaphone,
  MessageSquare,
  Route,
  Sailboat,
  Ship,
  User,
  UserPlus,
  Users,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import type { PermissionRequest } from "@/shared/lib/auth/permissions";

// ============================================
// NAVIGATION STRUCTURE
// ============================================

interface SimpleNavItem {
  href: string;
  label: string;
  type: "link" | "dropdown";
  items?: SimpleNavItem[];
  sections?: { title: string; items: SimpleNavItem[] }[];
  icon?: LucideIcon;
}

export interface NavigationData {
  main: SimpleNavItem[];
  user: SimpleNavItem[];
}

/** The guest's Messages: their trips' conversations with the KOS team, with its unread count. */
export const PROFILE_MESSAGES_HREF = "/profile/messages";

export const navigationData: NavigationData = {
  main: [
    {
      href: "/explore",
      label: "Explore",
      type: "dropdown",
      sections: [
        {
          title: "Experiences",
          items: [
            {
              href: "/boats/search",
              label: "All Boats",
              type: "link",
            },
            {
              href: "/experiences/term-charters",
              label: "Term Charters",
              type: "link",
            },
            {
              href: "/experiences/fishing",
              label: "Fishing",
              type: "link",
            },
            {
              href: "/experiences/watersports",
              label: "Water Sports",
              type: "link",
            },
            {
              href: "/experiences/sand-bar",
              label: "Sand Bar",
              type: "link",
            },
            {
              href: "/experiences/special-events",
              label: "Special Events",
              type: "link",
            },
            {
              href: "/experiences",
              label: "All Experiences",
              type: "link",
            },
          ],
        },
        {
          title: "Locations",
          items: [
            {
              href: "/boats/search?near=Miami%2C+FL%2C+USA&ne_lat=25.92129499999999&ne_lng=-80.1229&sw_lat=25.7090419531335&sw_lng=-80.31860792381018&zoom_level=13",
              label: "Miami",
              type: "link",
            },
            {
              href: "/boats/search?near=Fort+Lauderdale%2C+FL%2C+USA&ne_lat=26.211927993713&ne_lng=-80.09590395442405&sw_lat=26.07050306928547&sw_lng=-80.20370500560662&zoom_level=13",
              label: "Fort Lauderdale",
              type: "link",
            },
            {
              href: "/boats/search?near=Naples%2C+FL%2C+USA&ne_lat=26.2112380492215&ne_lng=-81.766661003186&sw_lat=26.07891108467754&sw_lng=-81.82036397203399&zoom_level=13",
              label: "Naples",
              type: "link",
            },
            {
              href: "/boats/search?near=West+Palm+Beach%2C+FL%2C+USA&ne_lat=27.27923161620977&ne_lng=-79.74194885822209&sw_lat=26.310840379641395&sw_lng=-80.41348816486271&zoom_level=13&page=1",
              label: "West Palm Beach",
              type: "link",
            },
            {
              href: "/boats/search?near=Connecticut%2C+USA&ne_lat=42.05051096606773&ne_lng=-71.78723902917415&sw_lat=40.95094295977581&sw_lng=-73.7277749818916&zoom_level=13",
              label: "Connecticut",
              type: "link",
            },
            {
              href: "/boats/search?near=The+Bahamas&ne_lat=26.393465781093617&ne_lng=-76.4473427890677&sw_lat=22.4431417432063&sw_lng=-79.1335000156302&zoom_level=13&page=1",
              label: "Bahamas",
              type: "link",
            },
            {
              href: "/boats/search?near=Dominican+Republic&ne_lat=19.9786989016584&ne_lng=-68.2526000505517&sw_lat=17.36110005053662&sw_lng=-72.00750992566606&zoom_level=13",
              label: "Dominican Republic",
              type: "link",
            },
          ],
        },
        {
          title: "Owner Services",
          items: [
            {
              href: "/services/charter-management",
              label: "Charter Management",
              type: "link",
            },
            {
              href: "/services/yacht-management",
              label: "Yacht Management",
              type: "link",
            },
            {
              href: "/services/sales",
              label: "Sales/Purchase",
              type: "link",
            },
            {
              href: "/services/dock-management",
              label: "Dock Management",
              type: "link",
            },
          ],
        },
        {
          title: "Company",
          items: [
            {
              href: "/about-us",
              label: "About Us",
              type: "link",
            },
            {
              href: "/careers",
              label: "Careers",
              type: "link",
            },
            {
              href: "/kos-yacht-club",
              label: "KOS Yacht Club",
              type: "link",
            },
            {
              href: "/news",
              label: "News & Blog",
              type: "link",
            },
            {
              href: "https://kosyachts.myshopify.com/",
              label: "Store",
              type: "link",
            },
            {
              href: "/faq",
              label: "FAQ",
              type: "link",
            },
          ],
        },
      ],
    },
    { href: "/list-your-boat", label: "List your boat", type: "link" },
  ],

  user: [
    {
      href: "/profile/trips",
      label: "My trips",
      type: "link",
      icon: Calendar,
    },
    {
      href: PROFILE_MESSAGES_HREF,
      label: "Messages",
      type: "link",
      icon: MessageSquare,
    },
    {
      href: "/profile/club",
      label: "KOS Club",
      type: "link",
      icon: Award,
    },
    {
      href: "/profile/settings",
      label: "Account settings",
      type: "link",
      icon: User,
    },
  ],
};

// ============================================
// ADMIN NAVIGATION
// ============================================

export interface AdminNavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Other paths that light this pill: the broker's trip pages sit under /brokers/trips. */
  alsoActiveFor?: string[];
  /** More words the command bar finds it by. */
  keywords?: string;
}

/**
 * The viewer's permission check, `can(user, …)` on the server, the admin
 * layout's roles in the browser (useAdminCan). The admin's shell asks it of
 * each entry, so a pill, a settings section, a + item or a search row shows
 * only to staff whose role holds what its page or door needs.
 */
export type MayDo = (request: PermissionRequest) => boolean;

/**
 * Any one of `anyOf` (a page opens for any of its main doors, as requirePage
 * asks). An empty list: nobody, so an entry never shows by mistake.
 */
export const mayAny = (may: MayDo, anyOf: readonly PermissionRequest[]) => anyOf.some(may);

/**
 * An entry of the admin's shell: what it needs, as the page it opens asks it
 * (ADMIN_PAGE_ACCESS, the doors' own permissions), any one of the list.
 */
interface StaffEntry {
  access: readonly PermissionRequest[];
}

/** The admin portal itself (requireStaffPortal). */
const STAFF_PORTAL: PermissionRequest = { portal: ["admin"] };

/**
 * The entries this viewer may use, in their order: none outside the staff
 * portal (portal:admin), whatever else the role holds (a broker reads trips,
 * but in their own portal).
 */
const allowed = <T extends StaffEntry>(entries: readonly T[], may: MayDo): T[] =>
  may(STAFF_PORTAL) ? entries.filter((entry) => mayAny(may, entry.access)) : [];

// ---------- Areas with a section rail: Settings and Marketing ----------

/**
 * One section of an area with a rail (Settings, Marketing: SectionFrame):
 * its own page, with the words search finds it by, for staff whose role
 * opens it.
 */
export interface AdminSection extends StaffEntry {
  label: string;
  href: string;
  keywords?: string;
}

/** An area with a section rail: its name (the rail's title) and its sections, in the rail's order. */
export interface AdminSectionArea {
  label: string;
  sections: readonly AdminSection[];
}

/** The sections of an area this viewer's role opens, in the rail's order. */
export function sectionsFor(sections: readonly AdminSection[], may: MayDo): AdminSection[] {
  return allowed(sections, may);
}

/**
 * The section a path belongs to: the longest section path it is or sits
 * under, so a post's editor lights Blog and a campaign's Campaigns, and
 * anything else under /admin/settings lights Business rules (whose path is
 * Settings' own). Null for a path under none of them.
 */
export function activeSectionHref(
  sections: readonly AdminSection[],
  pathname: string
): string | null {
  const match = sections
    .filter((s) => pathname === s.href || pathname.startsWith(`${s.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];
  return match?.href ?? null;
}

/**
 * Marketing, the last pill (PORTALS 3.3): what goes out to guests, each
 * section for the staff who send it (admins, super admins and Marketing).
 * /admin/marketing itself is no page: it sends the viewer to their first
 * section, the Calendar (Blog for a role with the blog alone).
 */
export const ADMIN_MARKETING_HREF = "/admin/marketing";

export const ADMIN_MARKETING_SECTIONS: AdminSection[] = [
  {
    label: "Calendar",
    href: `${ADMIN_MARKETING_HREF}/calendar`,
    keywords: "month plan schedule emails social posts instagram facebook tiktok youtube",
    access: ADMIN_PAGE_ACCESS.campaigns,
  },
  {
    label: "Idea Studio",
    href: `${ADMIN_MARKETING_HREF}/ideas`,
    keywords: "ai generate captions copy content brainstorm brand voice",
    access: ADMIN_PAGE_ACCESS.campaigns,
  },
  {
    label: "Campaigns",
    href: `${ADMIN_MARKETING_HREF}/campaigns`,
    keywords: "email broadcasts newsletter",
    access: ADMIN_PAGE_ACCESS.campaigns,
  },
  {
    label: "Offers",
    href: `${ADMIN_MARKETING_HREF}/offers`,
    keywords: "promo codes discount codes coupons deals holiday first booking",
    access: ADMIN_PAGE_ACCESS.offers,
  },
  {
    label: "Mailing list",
    href: `${ADMIN_MARKETING_HREF}/mailing-list`,
    keywords: "contacts subscribers email list import csv resend unsubscribe",
    // Those who send campaigns: admins, super admins and Marketing.
    access: ADMIN_PAGE_ACCESS.mailingList,
  },
  {
    label: "Blog",
    href: `${ADMIN_MARKETING_HREF}/blog`,
    keywords: "news posts",
    access: ADMIN_PAGE_ACCESS.blog,
  },
];

export const ADMIN_MARKETING_AREA: AdminSectionArea = {
  label: "Marketing",
  sections: ADMIN_MARKETING_SECTIONS,
};

/** The Marketing sections this viewer's role opens, in the rail's order. */
export function marketingSectionsFor(may: MayDo): AdminSection[] {
  return sectionsFor(ADMIN_MARKETING_SECTIONS, may);
}

/**
 * Where the Marketing pill and /admin/marketing go for this viewer: the
 * first section their role opens (the Calendar for everyone who has one
 * today); null with none, and then there's no pill.
 */
export function marketingHomeFor(may: MayDo): string | null {
  return marketingSectionsFor(may)[0]?.href ?? null;
}

/** The gear's page, and its sections (the left rail, PORTALS 3.3). */
export const ADMIN_SETTINGS_HREF = "/admin/settings";

/**
 * Settings > Workspace members (PORTALS 3.5): KOS's own staff. The person
 * page's Access row and Add person's signpost link here with ?member=,
 * ?grant= or ?invite=1.
 */
export const ADMIN_MEMBERS_HREF = "/admin/settings/members";

/**
 * The gear's sections (the left rail), in its order, each for staff whose
 * role opens it: Business rules, Regions and Automations need the settings
 * to read; Workspace members the logins to list; Add-ons the boats.
 * Marketing has none of them (its sections are the Marketing pill's), so it
 * has no gear.
 */
export const ADMIN_SETTINGS_TABS: AdminSection[] = [
  {
    label: "Business rules",
    href: ADMIN_SETTINGS_HREF,
    keywords: "settings service fee deposit balance quote hold reminders owner answer rounding",
    access: ADMIN_PAGE_ACCESS.settings,
  },
  {
    label: "Workspace members",
    href: ADMIN_MEMBERS_HREF,
    // It was Team, so "team" and "staff" still find it.
    keywords: "team staff employees invite access roles admins operations finance marketing",
    // Admins, super admins, Operations and Finance read it; super admins change it.
    access: ADMIN_PAGE_ACCESS.team,
  },
  {
    label: "Add-ons",
    href: "/admin/settings/add-ons",
    keywords: "extras catalog",
    access: ADMIN_PAGE_ACCESS.addOns,
  },
  {
    label: "Regions",
    href: "/admin/settings/regions",
    keywords: "miami chicago connecticut greece",
    access: ADMIN_PAGE_ACCESS.settings,
  },
  {
    label: "Automations",
    href: "/admin/settings/automations",
    keywords: "jobs cron runs",
    access: ADMIN_PAGE_ACCESS.settings,
  },
];

export const ADMIN_SETTINGS_AREA: AdminSectionArea = {
  label: "Settings",
  sections: ADMIN_SETTINGS_TABS,
};

/** The settings sections this viewer's role opens, in the rail's order. */
export function settingsTabsFor(may: MayDo): AdminSection[] {
  return sectionsFor(ADMIN_SETTINGS_TABS, may);
}

/**
 * Where the gear goes for this viewer: the first section their role opens
 * (Business rules for everyone who has one); null with none (Marketing),
 * and then there's no gear.
 */
export function settingsHomeFor(may: MayDo): string | null {
  return settingsTabsFor(may)[0]?.href ?? null;
}

// ---------- The pills ----------

/** A pill: what it needs, and for an area with a rail (Marketing), its sections. */
export type AdminPill = AdminNavItem &
  StaffEntry & {
    /** The pill opens the first of these the viewer's role opens (navHrefFor). */
    sections?: readonly AdminSection[];
  };

/**
 * The admin's seven pills (PORTALS 3.2): the daily nouns, then Marketing,
 * always labelled. Settings is the gear, and the KOS Agent the round
 * button beside it. Each shows only to staff whose role opens its page (adminNavFor).
 */
export const ADMIN_NAV_ITEMS: AdminPill[] = [
  {
    label: "Dashboard",
    href: "/admin",
    icon: LayoutDashboard,
    keywords: "today home desk numbers",
    access: ADMIN_PAGE_ACCESS.dashboard,
  },
  {
    label: "Trips",
    href: "/admin/trips",
    icon: Route,
    // Leads are Trips' New lane; the old Inquiries, Leads and Bookings links redirect here.
    keywords: "leads inquiries bookings deals quotes",
    access: ADMIN_PAGE_ACCESS.trips,
  },
  {
    label: "Calendar",
    href: "/admin/calendar",
    icon: CalendarDays,
    keywords: "schedule availability month",
    access: ADMIN_PAGE_ACCESS.calendar,
  },
  {
    label: "Boats",
    href: "/admin/boats",
    icon: Sailboat,
    keywords: "fleet yachts",
    access: ADMIN_PAGE_ACCESS.boats,
  },
  {
    label: "Directory",
    href: "/admin/directory",
    icon: Users,
    // People was its name, so "people" finds it. The old People, Customers, Users and Owners
    // pages redirect here; the staff are Settings > Workspace members, the mailing list
    // Marketing > Mailing list.
    keywords: "people customers guests clients users owners brokers captains crew",
    access: ADMIN_PAGE_ACCESS.people,
  },
  {
    label: "Money",
    href: "/admin/money",
    icon: Banknote,
    keywords: "payments balances payouts zelle collect pay",
    // Any one of its tabs; Money shows only the tabs the viewer holds (MONEY_TAB_ACCESS).
    access: ADMIN_PAGE_ACCESS.money,
  },
  {
    label: "Marketing",
    // The viewer's first section (navHrefFor); it lights on every page under /admin/marketing.
    href: ADMIN_MARKETING_SECTIONS[0].href,
    icon: Megaphone,
    alsoActiveFor: [ADMIN_MARKETING_HREF],
    keywords: "email campaigns newsletter offers discount codes mailing list blog news",
    // Any one of its sections.
    access: ADMIN_MARKETING_SECTIONS.flatMap((section) => section.access),
    sections: ADMIN_MARKETING_SECTIONS,
  },
];

/**
 * Where a pill goes for this viewer: its page, or for an area with a rail
 * (Marketing), the first of its sections their role opens.
 */
export function navHrefFor(pill: AdminPill, may: MayDo): string {
  if (!pill.sections) return pill.href;
  return sectionsFor(pill.sections, may)[0]?.href ?? pill.href;
}

/** The pills this viewer's role opens, in the bar's order, each going where it goes for them. */
export function adminNavFor(may: MayDo): AdminNavItem[] {
  return allowed(ADMIN_NAV_ITEMS, may).map((pill) => ({ ...pill, href: navHrefFor(pill, may) }));
}

/**
 * Messages, the circle beside the bell (PORTALS 3.6, 5.1): the trips the
 * guests and the team are writing on, every one in the admin's and the
 * broker's own in the broker portal's.
 */
export const ADMIN_MESSAGES_HREF = "/admin/messages";
export const BROKER_MESSAGES_HREF = "/brokers/messages";

/** Who sees Messages, its count and its search row: the team side of every trip (the page's door). */
export const ADMIN_MESSAGES_ACCESS = ADMIN_PAGE_ACCESS.messages;

/**
 * Who sees the bell (Needs you): staff whose role works trips (trip:view, as
 * its door asks). Its rows then follow the viewer's money permissions
 * (getNeedsYou): Operations get the work without owner pay or payouts;
 * Marketing get no bell.
 */
export const ADMIN_BELL_ACCESS: readonly PermissionRequest[] = [{ trip: ["view"] }];

/**
 * Where an admin page sends staff whose role it isn't for (requirePage):
 * one plain page in the admin's own look, with the way back to the Dashboard.
 */
export const ADMIN_NOT_FOR_ROLE_HREF = "/admin/not-for-your-role";

/** What the + menu (and search) can start. "New owner" opens the New owner sheet in place. */
export type AdminQuickAction = {
  label: string;
  icon: LucideIcon;
  keywords?: string;
} & ({ href: string; opens?: never } | { opens: "new-owner"; href?: never });

/**
 * The + menu in the admin top bar (PORTALS 3.3). One door for a trip or a
 * lead: the composer saves a lead when there's no boat yet. Each item needs
 * what its door does (and the page it lands on): the composer trip:create,
 * a boat boat:edit, an owner owner:edit (and the owner page), a person Add
 * person's customer:edit with the Directory to read.
 */
export const ADMIN_QUICK_ACTIONS: (AdminQuickAction & StaffEntry)[] = [
  {
    label: "New trip or lead",
    href: "/admin/trips/new",
    icon: Route,
    keywords: "booking quote charter lead inquiry question log",
    access: ADMIN_PAGE_ACCESS.newTrip,
  },
  {
    label: "New boat",
    href: "/admin/boats?new=1",
    icon: Sailboat,
    keywords: "yacht listing fleet",
    // createBoat, on the Boats page.
    access: ADMIN_PAGE_ACCESS.boats,
  },
  {
    label: "New owner",
    opens: "new-owner",
    icon: KeyRound,
    keywords: "owner account",
    // createOwnerAccount, then the new owner's page.
    access: [{ owner: ["view", "edit"], trip: ["view-all"] }],
  },
  {
    label: "New person",
    href: "/admin/directory?new=1",
    icon: UserPlus,
    keywords: "customer guest user broker captain crew",
    // Add person (getAddPersonChoices, addGuest), on the Directory. Staff are invited from
    // Settings > Workspace members.
    access: [{ user: ["list"], customer: ["view", "view-all", "edit"], owner: ["view"] }],
  },
];

/** The + items this viewer's role may start; none, and there's no + at all. */
export function quickActionsFor(may: MayDo): AdminQuickAction[] {
  return allowed(ADMIN_QUICK_ACTIONS, may);
}

/**
 * Where this staff member's admin starts (the table in the staff roles
 * spec): the Dashboard for admins, super admins, Operations and Finance; for
 * a role without it, the first pill, then the first settings section, their
 * role opens (Marketing: the Marketing pill, which opens on its Calendar). Null
 * when their role opens none of them.
 * Signing in, the logo, /admin itself and "not for your role" all go here.
 */
export function adminHomeFor(may: MayDo): { href: string; label: string } | null {
  const first = adminNavFor(may)[0] ?? settingsTabsFor(may)[0];
  return first ? { href: first.href, label: first.label } : null;
}

/**
 * The broker portal (/brokers, PORTALS 5.1): their trips and leads in one
 * list, their Clients, the fleet Calendar with Find a free boat, and their
 * Earnings. Nothing of the company's.
 */
const BROKER_NAV_ITEMS: AdminNavItem[] = [
  {
    label: "Trips",
    href: "/brokers",
    icon: Route,
    alsoActiveFor: ["/brokers/trips"],
    keywords: "leads inquiries",
  },
  {
    label: "Clients",
    href: "/brokers/clients",
    icon: Users,
    keywords: "guests customers add client",
  },
  {
    label: "Calendar",
    href: "/brokers/calendar",
    icon: CalendarDays,
    keywords: "schedule availability free boat",
  },
  {
    label: "Earnings",
    href: "/brokers/earnings",
    icon: Banknote,
    keywords: "commission paid owed money",
  },
];

/**
 * The broker portal's pills for this login: Clients only for a broker who
 * adds clients (13.3, showsClients); not for an admin in the portal, or a
 * broker whose record is retired.
 */
export function brokerNavItems(showsClients: boolean): AdminNavItem[] {
  return BROKER_NAV_ITEMS.filter((page) => showsClients || page.href !== "/brokers/clients");
}

/** The broker's + (5.1): one door, so it's a link, not a menu. */
export const BROKER_QUICK_ACTIONS: (AdminQuickAction & { href: string })[] = [
  {
    label: "New trip or lead",
    href: "/brokers/trips/new",
    icon: Route,
    keywords: "booking quote charter lead inquiry question log",
  },
];

/**
 * The portals one person can move between from the title's switcher (Luke's
 * idea, 2026-10-28): the admin, the broker portal and the owner portal. Each
 * shows only to people it's for: the admin to staff (portal:admin, isStaff),
 * the broker portal to brokers, the owner portal to an owner's team; someone
 * with one portal sees no switcher. "Open as owner" (staff looking at
 * someone else's portal) is not a portal of theirs and stays on the owner's
 * page.
 */
export type PortalKey = "admin" | "broker" | "owner";

export const PORTAL_LINKS: Record<PortalKey, { label: string; href: string; blurb: string }> = {
  admin: { label: "Admin", href: "/admin", blurb: "Run KOS: trips, boats, people, money" },
  broker: {
    label: "Broker portal",
    href: "/brokers",
    blurb: "Your clients, trips, calendar and earnings",
  },
  owner: { label: "Owner portal", href: "/owner", blurb: "Your boats, charters and payouts" },
};

/** The portals this person may open, in the switcher's order. */
export function portalsFor(user: {
  isStaff: boolean;
  isBroker: boolean;
  isOwner: boolean;
}): PortalKey[] {
  return (["admin", "broker", "owner"] as const).filter((key) =>
    key === "admin" ? user.isStaff : key === "broker" ? user.isBroker : user.isOwner
  );
}

/**
 * The places one person's roles open, in one order everywhere: where signing
 * in lands them (the first, features/auth/landing.ts), the avatar menus and
 * the profile rail. Their portals in the switcher's order, then the captain
 * dashboard and the crew page, which are part of their profile rather than
 * portals.
 */
type AreaKey = PortalKey | ProfileAreaKey;

/** The areas inside the profile: the captain dashboard and the crew page. */
type ProfileAreaKey = "captain" | "crew";

export const AREA_LINKS: Record<AreaKey, { label: string; href: string; icon: LucideIcon }> = {
  admin: { label: PORTAL_LINKS.admin.label, href: PORTAL_LINKS.admin.href, icon: Crown },
  broker: { label: PORTAL_LINKS.broker.label, href: PORTAL_LINKS.broker.href, icon: Handshake },
  owner: { label: PORTAL_LINKS.owner.label, href: PORTAL_LINKS.owner.href, icon: Ship },
  captain: { label: "Captain dashboard", href: "/profile/captain", icon: Anchor },
  crew: { label: "Crew trips", href: "/profile/crew", icon: UsersRound },
};

/**
 * The captain dashboard for a captain; the crew page for crew who aren't
 * captains, since the captain dashboard already lists the trips they're
 * crew on.
 */
export function profileAreasFor(user: { isCaptain: boolean; isCrew: boolean }): ProfileAreaKey[] {
  if (user.isCaptain) return ["captain"];
  return user.isCrew ? ["crew"] : [];
}

/** The places this person may open (AREA_LINKS), in that order. */
export function areasFor(user: {
  isStaff: boolean;
  isBroker: boolean;
  isOwner: boolean;
  isCaptain: boolean;
  isCrew: boolean;
}): AreaKey[] {
  return [...portalsFor(user), ...profileAreasFor(user)];
}
