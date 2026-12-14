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
  secondary: SimpleNavItem[];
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

  secondary: [
    { href: "/legal/terms", label: "Terms & Conditions", type: "link" },
    { href: "/legal/privacy", label: "Privacy Policy", type: "link" },
    { href: "/legal/accessibility", label: "Accessibility", type: "link" },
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
 * The admin's six pills (PORTALS 3.2): the daily nouns, always labelled.
 * Settings is the gear, and the Assistant is opened from search.
 */
export const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  {
    label: "Dashboard",
    href: "/admin",
    icon: LayoutDashboard,
    keywords: "today home desk numbers",
  },
  {
    label: "Trips",
    href: "/admin/trips",
    icon: Route,
    // Leads are Trips' New lane; the old Inquiries, Leads and Bookings links redirect here.
    keywords: "leads inquiries bookings deals quotes",
  },
  {
    label: "Calendar",
    href: "/admin/calendar",
    icon: CalendarDays,
    keywords: "schedule availability month",
  },
  { label: "Boats", href: "/admin/boats", icon: Sailboat, keywords: "fleet yachts" },
  {
    label: "People",
    href: "/admin/people",
    icon: Users,
    // The old Customers, Users and Owners pages redirect here.
    keywords: "customers guests users owners brokers captains crew staff contacts",
  },
  {
    label: "Money",
    href: "/admin/money",
    icon: Banknote,
    keywords: "payments balances payouts zelle collect pay",
  },
];

/**
 * Messages, the circle beside the bell (PORTALS 3.6, 5.1): the trips the
 * guests and the team are writing on, every one in the admin's and the
 * broker's own in the broker portal's.
 */
export const ADMIN_MESSAGES_HREF = "/admin/messages";
export const BROKER_MESSAGES_HREF = "/brokers/messages";

/** The gear's page, and its tabs (PORTALS 3.3). */
export const ADMIN_SETTINGS_HREF = "/admin/settings";

export const ADMIN_SETTINGS_TABS: { label: string; href: string; keywords?: string }[] = [
  {
    label: "Business rules",
    href: ADMIN_SETTINGS_HREF,
    keywords: "settings service fee deposit balance quote hold reminders owner answer rounding",
  },
  { label: "Add-ons", href: "/admin/settings/add-ons", keywords: "extras catalog" },
  {
    label: "Campaigns",
    href: "/admin/settings/campaigns",
    keywords: "marketing email broadcasts import list",
  },
  { label: "Blog", href: "/admin/settings/blog", keywords: "news posts" },
  {
    label: "Regions",
    href: "/admin/settings/regions",
    keywords: "miami chicago connecticut greece",
  },
  { label: "Automations", href: "/admin/settings/automations", keywords: "jobs cron runs" },
];

/** What the + menu (and search) can start. "New owner" opens the New owner sheet in place. */
export type AdminQuickAction = { label: string; icon: LucideIcon; keywords?: string } & (
  | { href: string; opens?: never }
  | { opens: "new-owner"; href?: never }
);

/** The + menu in the admin top bar (PORTALS 3.3). One door for a trip or a lead: the composer saves a lead when there's no boat yet. */
export const ADMIN_QUICK_ACTIONS: AdminQuickAction[] = [
  {
    label: "New trip or lead",
    href: "/admin/trips/new",
    icon: Route,
    keywords: "booking quote charter lead inquiry question log",
  },
  {
    label: "New boat",
    href: "/admin/boats?new=1",
    icon: Sailboat,
    keywords: "yacht listing fleet",
  },
  { label: "New owner", opens: "new-owner", icon: KeyRound, keywords: "owner account" },
  {
    label: "New person",
    href: "/admin/people?new=1",
    icon: UserPlus,
    keywords: "customer guest user broker captain crew staff",
  },
];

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
 * shows only to people who hold that role; someone with one portal sees no
 * switcher. "Open as owner" (an admin looking at someone else's portal) is
 * not a portal of theirs and stays on the owner's page.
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
  isAdmin: boolean;
  isBroker: boolean;
  isOwner: boolean;
}): PortalKey[] {
  return (["admin", "broker", "owner"] as const).filter((key) =>
    key === "admin" ? user.isAdmin : key === "broker" ? user.isBroker : user.isOwner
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
  isAdmin: boolean;
  isBroker: boolean;
  isOwner: boolean;
  isCaptain: boolean;
  isCrew: boolean;
}): AreaKey[] {
  return [...portalsFor(user), ...profileAreasFor(user)];
}
