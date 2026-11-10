"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNow } from "@/features/admin/hooks/useNow";
import { Button } from "@/shared/components/ui/button";
import { Tab, TabList } from "@/shared/components/ui/tabs";
import { cn } from "@/shared/lib/utils/general-utils";
import type { ChatInboxRow, LiveRows } from "../chat.types";
import { InboxRow } from "./InboxRow";
import { Live, POLL_OPEN_MS } from "./Live";
import { LiveStopped } from "./LiveStopped";

type Show = "all" | "unread";

/**
 * The guest's Messages (/profile/messages and a trip's /profile/messages/
 * [tripId]): their trips with messages or updates, newest first, live,
 * with All and Unread tabs. From 1024px it fills the screen under the
 * site's header as flat panes split by hairlines, each scrolling on its
 * own: the list, the open conversation (`children`, the trip `selected`),
 * and from 1280px its trip details. The list page opens the newest
 * conversation there once; the read mark it moves is the guest's own. On
 * a phone the list is its own page and a conversation its own screen.
 */
export function GuestInboxList({
  inbox,
  readAt,
  selected = null,
  children,
}: {
  inbox: LiveRows<ChatInboxRow>;
  readAt: Date;
  selected?: string | null;
  /** The open conversation (GuestConversation), on a trip's page. */
  children?: ReactNode;
}) {
  const now = useNow(readAt);
  return (
    <Live feed={inbox} poll={POLL_OPEN_MS}>
      {({ rows, stopped }) => (
        <Frame rows={rows} stopped={stopped} now={now} selected={selected}>
          {children}
        </Frame>
      )}
    </Live>
  );
}

/** The width from which the list and a conversation sit side by side (Tailwind's lg). */
const TWO_PANES = "(min-width: 64rem)";

function Frame({
  rows,
  stopped,
  now,
  selected,
  children,
}: {
  rows: readonly ChatInboxRow[];
  stopped: boolean;
  now: Date;
  selected: string | null;
  children?: ReactNode;
}) {
  const router = useRouter();
  const [show, setShow] = useState<Show>("all");
  const open = Boolean(children);
  const newest = rows[0]?.trip_id ?? null;
  const opened = useRef(false);
  useEffect(() => {
    if (open || opened.current || !newest || !window.matchMedia(TWO_PANES).matches) return;
    opened.current = true;
    router.replace(`/profile/messages/${newest}`);
  }, [open, newest, router]);

  const live = stopped ? <LiveStopped className="px-4 py-3 lg:px-6" /> : null;

  if (rows.length === 0 && !open) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center lg:py-24">
        <h1 className="text-lead font-semibold">No messages yet</h1>
        <p className="mt-2 text-body text-muted-foreground">
          Each trip has its own conversation with the KOS Yachts team. Open a trip to ask anything
          about it.
        </p>
        <Button asChild className="mt-6">
          <Link href="/profile/trips">Go to My trips</Link>
        </Button>
        {live}
      </div>
    );
  }

  const unread = rows.filter((row) => row.unread > 0);
  const shown = show === "unread" ? unread : rows;
  const tabs: { value: Show; label: string; count: number }[] = [
    { value: "all", label: "All", count: rows.length },
    { value: "unread", label: "Unread", count: unread.length },
  ];

  return (
    <div className="lg:grid lg:h-[calc(100svh-var(--header-h))] lg:grid-cols-[340px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] xl:grid-cols-[340px_minmax(0,1fr)_340px] 2xl:grid-cols-[380px_minmax(0,1fr)_380px]">
      <nav
        aria-label="Conversations"
        className={cn(
          "flex min-h-0 flex-col lg:border-r lg:border-border",
          open && "max-lg:hidden"
        )}
      >
        <div className="shrink-0 px-4 pt-6 lg:px-6">
          <h1 className="text-display font-semibold lg:text-lead">Messages</h1>
          <TabList role="group" aria-label="Filter conversations" className="mt-4">
            {tabs.map((tab) => (
              <Tab
                key={tab.value}
                active={show === tab.value}
                aria-pressed={show === tab.value}
                aria-label={`${tab.label}, ${tab.count}`}
                onClick={() => setShow(tab.value)}
              >
                {tab.label}
                <span className="font-normal text-muted-foreground">{tab.count}</span>
              </Tab>
            ))}
          </TabList>
        </div>
        {shown.length === 0 ? (
          <p className="px-4 py-8 text-meta text-muted-foreground lg:px-6">
            {rows.length === 0
              ? "Each trip has its own conversation with the KOS Yachts team."
              : "You're all caught up."}
          </p>
        ) : (
          <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {shown.map((row) => (
              <li key={row.trip_id}>
                <InboxRow row={row} now={now} selected={row.trip_id === selected} />
              </li>
            ))}
          </ul>
        )}
        {live}
      </nav>
      {children ?? <div aria-hidden className="hidden lg:block xl:col-span-2" />}
    </div>
  );
}
