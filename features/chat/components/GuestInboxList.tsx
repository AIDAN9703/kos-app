"use client";

import Link from "next/link";
import { useNow } from "@/features/admin/hooks/useNow";
import { surface } from "@/features/profile/components/surface";
import { myTripHref, tripDate } from "@/features/profile/trip-presentation";
import { RetryPill } from "@/shared/admin/components/RetryPill";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { cn } from "@/shared/lib/utils/general-utils";
import type { ChatInboxRow, LiveRows } from "../chat.types";
import { lastWords } from "./chat-words";
import { Live, POLL_OPEN_MS } from "./Live";

/**
 * The guest's Messages (/profile/messages): their trips with messages or
 * updates, newest first, live. A row is the boat, the trip's number and
 * date, its last line and when, and how many lines they haven't read (bold
 * while any are); it opens the trip's messages on its page.
 */
export function GuestInboxList({ inbox, readAt }: { inbox: LiveRows<ChatInboxRow>; readAt: Date }) {
  const now = useNow(readAt);
  return (
    <Live feed={inbox} poll={POLL_OPEN_MS}>
      {({ rows, stopped }) => (
        <div className="space-y-3">
          {rows.length === 0 ? (
            <p className="text-[15px] leading-7 text-slate-500">
              No messages yet. Open one of your trips to message the KOS Yachts team about it.
            </p>
          ) : (
            <ul className={cn("divide-y divide-gray-200 overflow-hidden", surface)}>
              {rows.map((row) => (
                <li key={row.trip_id}>
                  <Link
                    href={`${myTripHref(row.trip_id)}#messages`}
                    className="flex items-center gap-4 px-5 py-4 transition-colors hover:bg-slate-50"
                  >
                    <span className="min-w-0 flex-1">
                      <span
                        className={cn(
                          "block truncate text-[15px] text-primary",
                          row.unread > 0 ? "font-bold" : "font-semibold"
                        )}
                      >
                        {row.boat_name ?? "Your trip"}
                      </span>
                      <span className="block truncate text-sm text-slate-500">
                        {formatTripRef(row.number)} ·{" "}
                        {tripDate({ startsAt: row.starts_at, timezone: row.timezone })}
                      </span>
                      <span className="mt-1 block truncate text-sm text-slate-700">
                        {row.last_body}
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <span className="text-xs tabular-nums text-slate-500">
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
          )}
          {stopped ? (
            <RetryPill onRetry={() => window.location.reload()}>Live updates stopped</RetryPill>
          ) : null}
        </div>
      )}
    </Live>
  );
}
