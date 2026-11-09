"use client";

import Link from "next/link";
import { useNow } from "@/features/admin/hooks/useNow";
import { BoatPhoto } from "@/features/profile/components/BoatPhoto";
import { StageBadge } from "@/features/trips/components/shared/StageBadge";
import { dayWords, timeWords } from "@/features/trips/components/shared/when-words";
import { GlassPanel } from "@/shared/admin/components/glass";
import { RetryPill } from "@/shared/admin/components/RetryPill";
import { Button } from "@/shared/components/ui/button";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { cn } from "@/shared/lib/utils/general-utils";
import type { ChatInboxRow, ChatThread, LiveRows } from "../chat.types";
import { Live, POLL_OPEN_MS } from "./Live";
import { TeamInboxRow } from "./TeamInboxRow";
import { ThreadView } from "./ThreadView";

/**
 * One trip's conversation in the team's Messages (admin and broker), in one
 * panel: the inbox down the left from 1024px (the open one shaded), the
 * thread in the middle, and from 1280px the trip on the right (its boat,
 * day, stage and guest, from the open conversation's row, live). Below
 * 1280px those facts fold into the thread's header; a phone shows the
 * thread alone. A trip outside the inbox's newest 100, or with no lines
 * yet, has no row: the header names the guest and the column is left out.
 */
export function TeamConversation({
  inbox,
  thread,
  readAt,
  base,
  tripsBase,
}: {
  inbox: LiveRows<ChatInboxRow>;
  thread: ChatThread;
  readAt: Date;
  base: "/admin/messages" | "/brokers/messages";
  tripsBase: "/admin/trips" | "/brokers/trips";
}) {
  const now = useNow(readAt);
  const tripHref = `${tripsBase}/${thread.tripId}`;
  const guest = thread.guestName || "Unnamed guest";
  return (
    <Live feed={inbox} poll={POLL_OPEN_MS}>
      {({ rows, stopped }) => {
        const row = rows.find((r) => r.trip_id === thread.tripId) ?? null;
        const when = row?.starts_at
          ? `${dayWords(row.starts_at, row.timezone, now)} · ${timeWords(row.starts_at, row.timezone)}`
          : null;
        const openTrip = (className?: string) => (
          <Button asChild variant="glass" size="pill-sm" className={cn("shrink-0", className)}>
            <Link href={tripHref}>Open trip</Link>
          </Button>
        );
        return (
          <GlassPanel
            flush
            className={cn(
              "h-[calc(100svh-12rem)] min-h-[560px] lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]",
              row && "xl:grid-cols-[340px_minmax(0,1fr)_300px]"
            )}
          >
            <nav
              aria-label="Conversations"
              className="hidden min-h-0 flex-col border-r border-glass-border lg:flex"
            >
              <ul className="min-h-0 flex-1 divide-y divide-glass-border overflow-y-auto overscroll-contain">
                {rows.map((r) => (
                  <li key={r.trip_id}>
                    <TeamInboxRow
                      row={r}
                      now={now}
                      href={`${base}/${r.trip_id}`}
                      selected={r.trip_id === thread.tripId}
                    />
                  </li>
                ))}
              </ul>
              {stopped ? (
                <div className="shrink-0 p-4">
                  <RetryPill onRetry={() => window.location.reload()}>
                    Live updates stopped
                  </RetryPill>
                </div>
              ) : null}
            </nav>

            <section aria-label="Thread" className="flex min-h-0 flex-1 flex-col">
              <header className="flex shrink-0 items-center gap-3 border-b border-glass-border px-4 py-3 sm:px-5">
                {row ? (
                  <BoatPhoto
                    src={row.main_image}
                    alt=""
                    sizes="40px"
                    className="size-10 shrink-0 rounded-xl xl:hidden"
                  />
                ) : null}
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-[15px] font-semibold text-foreground">
                    {row ? `${formatTripRef(row.number)} · ${guest}` : guest}
                  </h2>
                  {row ? (
                    <p className="truncate text-[13px] text-muted-foreground xl:hidden">
                      {[row.boat_name, when].filter(Boolean).join(" · ")}
                    </p>
                  ) : null}
                </div>
                {row ? <StageBadge stage={row.stage} className="max-sm:hidden xl:hidden" /> : null}
                {openTrip(row ? "xl:hidden" : undefined)}
              </header>
              <ThreadView thread={thread} layout="pane" empty={`No messages with ${guest} yet.`} />
            </section>

            {row ? (
              <aside
                aria-label="Trip"
                className="hidden min-h-0 flex-col gap-4 overflow-y-auto border-l border-glass-border p-5 xl:flex"
              >
                <BoatPhoto
                  src={row.main_image}
                  alt={row.boat_name ?? ""}
                  sizes="260px"
                  className="aspect-[16/10] w-full shrink-0 rounded-2xl"
                />
                <div>
                  <p className="text-[15px] font-semibold text-foreground">
                    {row.boat_name ?? "Boat to be confirmed"}
                  </p>
                  <p className="text-[13px] text-muted-foreground">
                    {when ?? "Date to be confirmed"}
                  </p>
                </div>
                <StageBadge stage={row.stage} className="self-start" />
                <div>
                  <p className="text-[13px] text-muted-foreground">Guest</p>
                  <p className="text-sm text-foreground">{guest}</p>
                </div>
                {openTrip("self-start")}
              </aside>
            ) : null}
          </GlassPanel>
        );
      }}
    </Live>
  );
}
