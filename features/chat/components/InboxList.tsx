"use client";

import Link from "next/link";
import { useNow } from "@/features/admin/hooks/useNow";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";
import { RetryPill } from "@/shared/admin/components/RetryPill";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { cn } from "@/shared/lib/utils/general-utils";
import type { ChatInboxRow, LiveRows } from "../chat.types";
import { lastWords } from "./chat-words";
import { Live, POLL_OPEN_MS } from "./Live";

/**
 * The team's Messages (PORTALS 3.6, 5.1): the trips someone has written on,
 * newest first, live. A row is the trip's number and guest, its last line
 * and when, and how many of the guest's messages the team hasn't read (bold
 * while any are); it opens the trip's messages in this portal (`tripsBase`).
 * If live updates stop for good, it says so under the list.
 */
export function InboxList({
  inbox,
  readAt,
  tripsBase,
}: {
  inbox: LiveRows<ChatInboxRow>;
  readAt: Date;
  tripsBase: "/admin/trips" | "/brokers/trips";
}) {
  const now = useNow(readAt);
  return (
    <Live feed={inbox} poll={POLL_OPEN_MS}>
      {({ rows, stopped }) => (
        <div className="flex flex-col gap-3">
          {rows.length === 0 ? (
            <EmptyState title="No messages yet">
              A guest&apos;s messages show here. Write to one from their trip&apos;s page.
            </EmptyState>
          ) : (
            <GlassPanel flush>
              <ul className="divide-y divide-glass-border">
                {rows.map((row) => (
                  <li key={row.trip_id}>
                    <Link
                      href={`${tripsBase}/${row.trip_id}#messages`}
                      className="flex items-center gap-4 px-5 py-4 transition-colors hover:bg-glass-hover"
                    >
                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            "block truncate text-sm text-foreground",
                            row.unread > 0 ? "font-semibold" : "font-medium"
                          )}
                        >
                          {formatTripRef(row.number)} · {row.guest_name || "Unnamed guest"}
                        </span>
                        <span className="block truncate text-[13px] text-muted-foreground">
                          {row.last_body}
                        </span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-1">
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {lastWords(row.last_message_at, now, row.timezone)}
                        </span>
                        {row.unread > 0 ? (
                          <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-semibold tabular-nums text-primary-foreground">
                            {row.unread}
                            <span className="sr-only"> unread</span>
                          </span>
                        ) : null}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </GlassPanel>
          )}
          {stopped ? (
            <RetryPill onRetry={() => window.location.reload()}>Live updates stopped</RetryPill>
          ) : null}
        </div>
      )}
    </Live>
  );
}
