"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { useNow } from "@/features/admin/hooks/useNow";
import { PageHeader } from "@/features/profile/components/PageHeader";
import { ProfileCard } from "@/features/profile/components/ProfileCard";
import { RetryPill } from "@/shared/admin/components/RetryPill";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import type { ChatInboxRow, LiveRows } from "../chat.types";
import { InboxRow } from "./InboxRow";
import { Live, POLL_OPEN_MS } from "./Live";

/**
 * The guest's Messages (/profile/messages and a trip's /profile/messages/
 * [tripId]): their trips with messages or updates, newest first, live.
 * From 1024px it's one card of two panes, each scrolling on its own: the
 * list, then the open conversation (`children`, the trip `selected`). The
 * list page opens the newest conversation there once; the read mark it
 * moves is the guest's own. On a phone the list is its own page and a
 * conversation its own screen.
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
  const open = Boolean(children);
  const newest = rows[0]?.trip_id ?? null;
  const opened = useRef(false);
  useEffect(() => {
    if (open || opened.current || !newest || !window.matchMedia(TWO_PANES).matches) return;
    opened.current = true;
    router.replace(`/profile/messages/${newest}`);
  }, [open, newest, router]);

  const retry = stopped ? (
    <RetryPill onRetry={() => window.location.reload()}>Live updates stopped</RetryPill>
  ) : null;

  if (rows.length === 0 && !open) {
    return (
      <div className="space-y-6">
        <PageHeader title="Messages" />
        <ProfileCard title="No messages yet">
          <p className="text-[15px] leading-7 text-slate-600">
            Each trip has its own conversation with the KOS Yachts team. Open a trip to ask anything
            about it.
          </p>
          <Button asChild size="pill" className="mt-5">
            <Link href="/profile/trips">My trips</Link>
          </Button>
        </ProfileCard>
        {retry}
      </div>
    );
  }

  return (
    <div className="space-y-6 lg:space-y-0">
      {open ? null : (
        <div className="lg:hidden">
          <PageHeader title="Messages" />
        </div>
      )}
      <ProfileCard
        flush
        className={cn(
          "overflow-hidden lg:grid lg:h-[calc(100svh-var(--header-h)-6rem)] lg:min-h-[560px] lg:grid-cols-[320px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]",
          // A phone shows the conversation on its own screen: no card around it.
          open && "max-lg:contents"
        )}
      >
        <nav
          aria-label="Conversations"
          className={cn(
            "flex min-h-0 flex-col lg:border-r lg:border-slate-200/80",
            open && "max-lg:hidden"
          )}
        >
          <h1 className="hidden shrink-0 border-b border-slate-200/80 px-4 py-4 text-base font-semibold text-primary lg:block">
            Messages
          </h1>
          {rows.length === 0 ? (
            <p className="px-4 py-3.5 text-[13px] text-slate-500">
              Each trip has its own conversation with the KOS Yachts team.
            </p>
          ) : (
            <ul className="min-h-0 flex-1 divide-y divide-slate-200/80 overflow-y-auto overscroll-contain">
              {rows.map((row) => (
                <li key={row.trip_id}>
                  <InboxRow row={row} now={now} selected={row.trip_id === selected} />
                </li>
              ))}
            </ul>
          )}
          {retry ? <div className="shrink-0 p-4">{retry}</div> : null}
        </nav>
        {children ?? <div aria-hidden className="hidden lg:block" />}
      </ProfileCard>
    </div>
  );
}
