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
  Sparkles,
  User,
  type LucideIcon,
} from "lucide-react";
import { groupHits } from "@/features/admin/admin-search.rank";
import type { AdminSearchHit, AdminSearchKind } from "@/features/admin/admin-search.types";
import { searchScopesFor } from "@/features/admin/search-access";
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
  BROKER_MESSAGES_HREF,
  BROKER_QUICK_ACTIONS,
  brokerNavItems,
  quickActionsFor,
  type AdminQuickAction,
  type MayDo,
} from "@/shared/lib/constants/navigation-data";
import { useAdminCan } from "../AdminAccess";
import {
  adminCommandPagesFor,
  asksKos,
  matchCommands,
  searchWords,
  type PageRow,
} from "./commands";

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

export type CommandBarPortal = "admin" | "broker";

/** What a portal's bar searches and offers this viewer. */
interface Bar {
  searchUrl: string;
  /** The viewer finds records here (else the bar goes to pages and actions only). */
  searches: boolean;
  pages: PageRow[];
  actions: AdminQuickAction[];
  ask: boolean;
  placeholder: string;
  about: string;
}

/** "Find …, go to a page, or ask KOS.": the parts given, as one sentence. */
function sentence(parts: (string | null)[]): string {
  const said = parts.filter((p): p is string => p !== null);
  const last = said.pop() ?? "";
  const text = said.length > 0 ? `${said.join(", ")}, or ${last}` : last;
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/**
 * What each portal's bar searches and offers. The admin's follows the
 * viewer's role (`may`): the kinds of record it may read (searchScopesFor),
 * the pages it opens, the + items it may start, and Ask KOS only with the
 * Assistant. Marketing's goes to Campaigns and the Blog. The broker's (PORTALS
 * 5.1): their own trips and leads, their pages (Clients only when they take
 * clients) and Messages, and New trip or lead; no Ask KOS (the Assistant
 * reads the whole company).
 */
const BARS: Record<CommandBarPortal, (showsClients: boolean, may: MayDo) => Bar> = {
  admin: (_showsClients, may) => {
    const words = searchWords(searchScopesFor(may));
    const actions = quickActionsFor(may);
    const ask = asksKos(may);
    return {
      searchUrl: "/api/admin/search",
      searches: words !== null,
      pages: adminCommandPagesFor(may),
      actions,
      ask,
      // Only the kinds this role finds (Finance: no boats).
      placeholder: words?.placeholder ?? "Go to a page",
      about: sentence([
        words?.find ?? null,
        "go to a page",
        actions.length > 0 ? "start something new" : null,
        ask ? "ask KOS" : null,
      ]),
    };
  },
  broker: (showsClients) => ({
    searchUrl: "/api/brokers/search",
    searches: true,
    pages: [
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
  }),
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
  const may = useAdminCan();
  const bar = useMemo(() => BARS[portal](showsClients, may), [portal, showsClients, may]);
  const barPages = bar.pages;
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
    enabled: open && bar.searches && settled.length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  const searching = bar.searches && typed.length >= 2;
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
  // A search that found nothing says so (the broker's bar has no Ask KOS row to fall back on);
  // so does a bar that searches no records, once its pages and actions match nothing typed.
  const answered = bar.searches ? current : typed.length > 0;
  const nothing =
    answered &&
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
                Nothing matches “{typed}”.
                {bar.searches ? " Try a guest's name or the full KOS- number." : null}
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
