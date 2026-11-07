"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  Inbox,
  KeyRound,
  Loader2,
  MessageSquare,
  Route,
  Sailboat,
  Settings,
  Sparkles,
  User,
  type LucideIcon,
} from "lucide-react";
import { groupHits } from "@/features/admin/admin-search.rank";
import type { AdminSearchHit, AdminSearchKind } from "@/features/admin/admin-search.types";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/shared/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { cn } from "@/shared/lib/utils/general-utils";
import {
  ADMIN_MESSAGES_HREF,
  ADMIN_NAV_ITEMS,
  ADMIN_QUICK_ACTIONS,
  ADMIN_SETTINGS_HREF,
  ADMIN_SETTINGS_TABS,
  BROKER_MESSAGES_HREF,
  BROKER_QUICK_ACTIONS,
  brokerNavItems,
  type AdminQuickAction,
} from "@/shared/lib/constants/navigation-data";
import { matchCommands } from "./commands";

const KIND_HEADINGS: Record<AdminSearchKind, string> = {
  trip: "Trips",
  lead: "Leads",
  person: "People",
  owner: "Owners",
  boat: "Boats",
};

const KIND_ICONS: Record<AdminSearchKind, LucideIcon> = {
  trip: Route,
  lead: Inbox,
  person: User,
  owner: KeyRound,
  boat: Sailboat,
};

interface PageRow {
  label: string;
  href: string;
  icon: LucideIcon;
  hint?: string;
  keywords?: string;
  /** Listed before anything is typed. */
  always?: boolean;
}

/**
 * Every admin page the bar goes to: the six pills, Messages, Settings and its
 * tabs, and the Assistant.
 */
const PAGES: PageRow[] = [
  ...ADMIN_NAV_ITEMS.map((p) => ({
    label: p.label,
    href: p.href,
    icon: p.icon,
    keywords: p.keywords,
    always: true,
  })),
  {
    label: "Messages",
    href: ADMIN_MESSAGES_HREF,
    icon: MessageSquare,
    keywords: "chat guests inbox unread",
    always: true,
  },
  { label: "Settings", href: ADMIN_SETTINGS_HREF, icon: Settings, keywords: "gear", always: true },
  ...ADMIN_SETTINGS_TABS.filter((t) => t.href !== ADMIN_SETTINGS_HREF).map((t) => ({
    label: t.label,
    href: t.href,
    icon: Settings,
    hint: "Settings",
    keywords: `settings ${t.keywords ?? ""}`,
  })),
  {
    label: "Business rules",
    href: ADMIN_SETTINGS_HREF,
    icon: Settings,
    hint: "Settings",
    keywords: ADMIN_SETTINGS_TABS.find((t) => t.href === ADMIN_SETTINGS_HREF)?.keywords,
  },
  {
    label: "Assistant",
    href: "/admin/assistant",
    icon: Sparkles,
    keywords: "ask kos ai chat",
    always: true,
  },
];

export type CommandBarPortal = "admin" | "broker";

/**
 * What each portal's bar searches and offers. The broker's (PORTALS 5.1):
 * their own trips and leads, their pages (Clients only when they take
 * clients) and Messages, and New trip or lead; no Ask KOS (the Assistant
 * reads the whole company).
 */
const BARS: Record<
  CommandBarPortal,
  {
    searchUrl: string;
    pages: (showsClients: boolean) => PageRow[];
    actions: AdminQuickAction[];
    ask: boolean;
    placeholder: string;
    about: string;
  }
> = {
  admin: {
    searchUrl: "/api/admin/search",
    pages: () => PAGES,
    actions: ADMIN_QUICK_ACTIONS,
    ask: true,
    // Short enough for a phone (an amount finds its trip too, as the description says).
    placeholder: "Search trips, people, boats",
    about:
      "Find a trip, lead, person, owner or boat (or a trip by an amount), go to a page, start something new, or ask KOS.",
  },
  broker: {
    searchUrl: "/api/brokers/search",
    pages: (showsClients) => [
      ...brokerNavItems(showsClients).map((p) => ({
        label: p.label,
        href: p.href,
        icon: p.icon,
        keywords: p.keywords,
        always: true,
      })),
      {
        label: "Messages",
        href: BROKER_MESSAGES_HREF,
        icon: MessageSquare,
        keywords: "chat guests clients inbox unread",
        always: true,
      },
    ],
    actions: BROKER_QUICK_ACTIONS,
    ask: false,
    placeholder: "Search your trips and leads",
    about: "Find one of your trips or leads, go to a page, or start something new.",
  },
};

async function fetchHits(
  url: string,
  query: string,
  signal: AbortSignal
): Promise<AdminSearchHit[]> {
  const response = await fetch(`${url}?q=${encodeURIComponent(query)}`, { signal });
  if (!response.ok) throw Object.assign(new Error("Search failed"), { status: response.status });
  const data: { results: AdminSearchHit[] } = await response.json();
  return data.results;
}

/** The value, once it has stopped changing for `ms`. */
function useSettled(value: string, ms: number): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return settled;
}

function Row({
  value,
  icon: Icon,
  title,
  subtitle,
  disabled,
  spin,
  onSelect,
}: {
  value: string;
  icon: LucideIcon;
  title: ReactNode;
  subtitle?: string;
  /** Shown, never picked (cmdk skips it for selection and Enter). */
  disabled?: boolean;
  spin?: boolean;
  onSelect: () => void;
}) {
  return (
    <CommandItem
      value={value}
      disabled={disabled}
      onSelect={onSelect}
      className="cursor-pointer gap-3 rounded-xl px-3 py-2.5 data-[disabled=true]:cursor-default data-[selected=true]:bg-glass-strong data-[selected=true]:text-foreground"
    >
      <Icon aria-hidden className={cn("text-muted-foreground", spin && "animate-spin")} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-foreground">{title}</span>
        {subtitle ? (
          <span className="block truncate text-xs text-muted-foreground">{subtitle}</span>
        ) : null}
      </span>
    </CommandItem>
  );
}

const groupClass =
  "p-0 pb-2 [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1";

/**
 * Search (PORTALS 3.3): trips by number, guest or amount, leads, people (one
 * hit per person), owners and boats, ranked by the server; then the pages
 * and the + actions that match; and last, "Ask KOS", which opens the
 * Assistant with the question typed in. The broker portal's bar (5.1) finds
 * only their trips and leads (BARS).
 */
export function CommandBar({
  portal = "admin",
  showsClients = false,
  open,
  onOpenChange,
  onNewOwner,
}: {
  portal?: CommandBarPortal;
  /** A broker who adds clients: their bar goes to Clients too. */
  showsClients?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNewOwner: () => void;
}) {
  const bar = BARS[portal];
  const barPages = useMemo(() => bar.pages(showsClients), [bar, showsClients]);
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const [wasOpen, setWasOpen] = useState(open);
  // Each opening starts blank.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setQuery("");
  }

  const typed = query.trim();
  const settled = useSettled(typed, 150);
  const search = useQuery({
    queryKey: [portal, "search", settled],
    queryFn: ({ signal }) => fetchHits(bar.searchUrl, settled, signal),
    enabled: open && settled.length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  const searching = typed.length >= 2;
  // Hits count only once they're for what's typed now. While the debounce or
  // the fetch is pending, keepPreviousData shows the last query's hits: they
  // stay on screen dimmed and can't be picked, so Enter never opens a record
  // from the query before (KOS-105's top hit while KOS-1051 loads).
  const current =
    searching && settled === typed && !search.isPlaceholderData && Boolean(search.data);
  const pending = searching && !current && !search.isError;
  const hitGroups = useMemo(
    () => (searching && search.data ? groupHits(search.data) : []),
    [searching, search.data]
  );
  const groups = current ? hitGroups : [];
  const staleGroups = pending ? hitGroups : [];
  const pages = useMemo(
    () => (typed ? matchCommands(typed, barPages) : barPages.filter((p) => p.always)),
    [typed, barPages]
  );
  const actions = useMemo(() => matchCommands(typed, bar.actions), [typed, bar.actions]);
  // A search that found nothing says so (the broker's bar has no Ask KOS row to fall back on).
  const nothing =
    current &&
    groups.length === 0 &&
    pages.length === 0 &&
    actions.length === 0 &&
    !(typed && bar.ask);

  // The top row is selected as the rows change, so Enter opens the best hit.
  // While a search is pending, the Searching row is: Enter waits for the hits.
  const first = pending
    ? "searching"
    : (groups[0]?.hits[0] && `${groups[0].hits[0].kind}:${groups[0].hits[0].id}`) ||
      (pages[0] && `page:${pages[0].label}`) ||
      (actions[0] && `new:${actions[0].label}`) ||
      (typed && bar.ask ? "ask" : "");
  const [lastFirst, setLastFirst] = useState(first);
  if (first !== lastFirst) {
    setLastFirst(first);
    setSelected(first);
  }

  function go(href: string) {
    onOpenChange(false);
    router.push(href);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[12vh] w-[calc(100vw-2rem)] max-w-xl translate-y-0 gap-0 overflow-hidden p-0 [&>button:last-child]:hidden">
        <DialogTitle className="sr-only">Search</DialogTitle>
        <DialogDescription className="sr-only">{bar.about}</DialogDescription>
        <Command
          shouldFilter={false}
          loop
          value={selected}
          onValueChange={setSelected}
          className="bg-transparent"
        >
          <CommandInput
            value={query}
            onValueChange={setQuery}
            placeholder={bar.placeholder}
            className="h-14 text-base"
          />
          <CommandList className="max-h-[min(60vh,460px)] p-2">
            {searching && search.isError ? (
              <p className="px-3 py-2 text-sm text-muted-foreground">
                Search didn&apos;t work. Try again.
              </p>
            ) : pending ? (
              <CommandGroup className={groupClass}>
                <Row value="searching" icon={Loader2} title="Searching…" spin onSelect={() => {}} />
              </CommandGroup>
            ) : nothing ? (
              <p className="px-3 py-2 text-sm text-muted-foreground">
                Nothing matches “{typed}”. Try a guest&apos;s name or the full KOS- number.
              </p>
            ) : null}

            {staleGroups.map((group) => (
              <CommandGroup
                key={`stale:${group.kind}`}
                heading={KIND_HEADINGS[group.kind]}
                className={groupClass}
                aria-hidden
              >
                {group.hits.map((hit) => (
                  <Row
                    key={`stale:${hit.kind}:${hit.id}`}
                    value={`stale:${hit.kind}:${hit.id}`}
                    icon={KIND_ICONS[hit.kind]}
                    title={hit.title}
                    subtitle={hit.subtitle}
                    disabled
                    onSelect={() => {}}
                  />
                ))}
              </CommandGroup>
            ))}

            {groups.map((group) => (
              <CommandGroup
                key={group.kind}
                heading={KIND_HEADINGS[group.kind]}
                className={groupClass}
              >
                {group.hits.map((hit) => (
                  <Row
                    key={`${hit.kind}:${hit.id}`}
                    value={`${hit.kind}:${hit.id}`}
                    icon={KIND_ICONS[hit.kind]}
                    title={hit.title}
                    subtitle={hit.subtitle}
                    onSelect={() => go(hit.url)}
                  />
                ))}
              </CommandGroup>
            ))}

            {pages.length > 0 ? (
              <CommandGroup heading="Go to" className={groupClass}>
                {pages.map((page) => (
                  <Row
                    key={`page:${page.label}`}
                    value={`page:${page.label}`}
                    icon={page.icon}
                    title={page.label}
                    subtitle={page.hint}
                    onSelect={() => go(page.href)}
                  />
                ))}
              </CommandGroup>
            ) : null}

            {actions.length > 0 ? (
              <CommandGroup heading="New" className={groupClass}>
                {actions.map((action) => (
                  <Row
                    key={`new:${action.label}`}
                    value={`new:${action.label}`}
                    icon={action.icon}
                    title={action.label}
                    onSelect={() => (action.opens === "new-owner" ? onNewOwner() : go(action.href))}
                  />
                ))}
              </CommandGroup>
            ) : null}

            {typed && bar.ask ? (
              <CommandGroup className={groupClass}>
                <Row
                  value="ask"
                  icon={Sparkles}
                  title={
                    <>
                      Ask KOS: <span className="text-muted-foreground">{typed}</span>
                    </>
                  }
                  onSelect={() => go(`/admin/assistant?q=${encodeURIComponent(typed)}`)}
                />
              </CommandGroup>
            ) : null}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
