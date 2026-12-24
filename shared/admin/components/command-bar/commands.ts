/**
 * The command bar's own rows (the pages and the + actions), found by their
 * words, and the admin's pages each staff member's role opens. Pure, so it's
 * tested on its own.
 */

import { Megaphone, MessageSquare, Settings, Sparkles, type LucideIcon } from "lucide-react";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import type { SearchScope } from "@/features/admin/search-access";
import type { PermissionRequest } from "@/shared/lib/auth/permissions";
import {
  ADMIN_MARKETING_SECTIONS,
  ADMIN_MESSAGES_ACCESS,
  ADMIN_MESSAGES_HREF,
  ADMIN_NAV_ITEMS,
  ADMIN_SETTINGS_HREF,
  ADMIN_SETTINGS_TABS,
  mayAny,
  navHrefFor,
  type AdminPill,
  type MayDo,
} from "@/shared/lib/constants/navigation-data";

interface CommandWords {
  label: string;
  /** More words it's found by, space separated. */
  keywords?: string;
}

/** A page the bar goes to. */
export interface PageRow extends CommandWords {
  href: string;
  icon: LucideIcon;
  hint?: string;
  /** Listed before anything is typed. */
  always?: boolean;
}

const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/**
 * The items every word of the query starts a word of (label or keywords),
 * those whose label starts with the query first. An empty query keeps them all.
 */
export function matchCommands<T extends CommandWords>(query: string, items: readonly T[]): T[] {
  const typed = wordsOf(query);
  if (typed.length === 0) return [...items];
  const q = query.trim().toLowerCase();
  return items
    .map((item, order) => ({ item, order, words: wordsOf(`${item.label} ${item.keywords ?? ""}`) }))
    .filter(({ words }) => typed.every((t) => words.some((w) => w.startsWith(t))))
    .sort((a, b) => {
      const aLead = a.item.label.toLowerCase().startsWith(q) ? 0 : 1;
      const bLead = b.item.label.toLowerCase().startsWith(q) ? 0 : 1;
      return aLead - bLead || a.order - b.order;
    })
    .map(({ item }) => item);
}

/** A page the bar lists, with what its page asks; a pill's row goes where the pill goes. */
type CommandPage = PageRow & { access: readonly PermissionRequest[]; pill?: AdminPill };

/**
 * Every admin page the bar goes to, with what its page asks: the seven
 * pills, Messages, Settings (its Business rules section) and the other
 * settings sections, in the rail's order, then Marketing's sections, and the
 * KOS Agent.
 */
const ADMIN_COMMAND_PAGES: CommandPage[] = [
  ...ADMIN_NAV_ITEMS.map((p) => ({
    label: p.label,
    href: p.href,
    icon: p.icon,
    keywords: p.keywords,
    always: true,
    access: p.access,
    pill: p,
  })),
  {
    label: "Messages",
    href: ADMIN_MESSAGES_HREF,
    icon: MessageSquare,
    keywords: "chat guests inbox unread",
    always: true,
    access: ADMIN_MESSAGES_ACCESS,
  },
  {
    label: "Settings",
    href: ADMIN_SETTINGS_HREF,
    icon: Settings,
    keywords: "gear",
    always: true,
    access: ADMIN_PAGE_ACCESS.settings,
  },
  ...ADMIN_SETTINGS_TABS.filter((t) => t.href !== ADMIN_SETTINGS_HREF).map((t) => ({
    label: t.label,
    href: t.href,
    icon: Settings,
    hint: "Settings",
    keywords: `settings ${t.keywords ?? ""}`,
    access: t.access,
  })),
  {
    label: "Business rules",
    href: ADMIN_SETTINGS_HREF,
    icon: Settings,
    hint: "Settings",
    keywords: ADMIN_SETTINGS_TABS.find((t) => t.href === ADMIN_SETTINGS_HREF)?.keywords,
    access: ADMIN_PAGE_ACCESS.settings,
  },
  ...ADMIN_MARKETING_SECTIONS.map((t) => ({
    label: t.label,
    href: t.href,
    icon: Megaphone,
    hint: "Marketing",
    keywords: `marketing ${t.keywords ?? ""}`,
    access: t.access,
  })),
  {
    label: "KOS Agent",
    href: "/admin/assistant",
    icon: Sparkles,
    keywords: "ask kos ai chat assistant",
    always: true,
    access: ADMIN_PAGE_ACCESS.assistant,
  },
];

/**
 * The admin pages this viewer's role opens, as the bar lists them (none
 * outside the staff portal), a pill's row going where the pill goes for
 * them (Marketing: their first section). A role with none of the pages
 * listed before anything is typed would get all of its pages listed up
 * front, so the bar is never blank (none today: Marketing has its pill).
 */
export function adminCommandPagesFor(may: MayDo): PageRow[] {
  if (!may({ portal: ["admin"] })) return [];
  const pages = ADMIN_COMMAND_PAGES.filter((page) => mayAny(may, page.access)).map(
    ({ access: _access, pill, ...page }) => (pill ? { ...page, href: navHrefFor(pill, may) } : page)
  );
  return pages.some((p) => p.always) ? pages : pages.map((p) => ({ ...p, always: true }));
}

/** "Ask KOS" opens the KOS Agent, so it's offered only to staff whose role opens it. */
export function asksKos(may: MayDo): boolean {
  return mayAny(may, ADMIN_PAGE_ACCESS.assistant);
}

/** "trips, people" / "trips, people and boats": a list as the bar says it. */
function listed(words: string[], last: "and" | "or"): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} ${last} ${words[words.length - 1]}`;
}

/**
 * What the admin's bar says it searches, from the kinds this role finds
 * (searchScopesFor): the placeholder ("Search trips, people, boats") and
 * the "find …" part of its description, naming only what it finds (Finance
 * find no boats). Null when it finds nothing (Marketing: pages only).
 */
export function searchWords(
  scopes: readonly SearchScope[]
): { placeholder: string; find: string } | null {
  const has = (...kinds: SearchScope[]) => kinds.some((k) => scopes.includes(k));
  if (scopes.length === 0) return null;
  const groups = [
    has("trips", "leads") ? "trips" : null,
    has("guests", "people", "owners") ? "people" : null,
    has("boats") ? "boats" : null,
  ].filter((w): w is string => w !== null);
  const kinds = [
    has("trips") ? "trip" : null,
    has("leads") ? "lead" : null,
    has("guests", "people") ? "person" : null,
    has("owners") ? "owner" : null,
    has("boats") ? "boat" : null,
  ].filter((w): w is string => w !== null);
  return {
    // Short enough for a phone; three kinds read as a list, the way the bar always has.
    placeholder: `Search ${groups.length === 3 ? groups.join(", ") : listed(groups, "and")}`,
    // An amount finds a trip (the guest's side of its money), so only with trips.
    find: `find ${/^[aeiou]/.test(kinds[0]) ? "an" : "a"} ${listed(kinds, "or")}${
      has("trips") ? " (or a trip by an amount)" : ""
    }`,
  };
}
