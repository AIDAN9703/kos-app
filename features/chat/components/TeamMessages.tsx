"use client";

import Link from "next/link";
import { useState } from "react";
import { useNow } from "@/features/admin/hooks/useNow";
import { BoatPhoto } from "@/features/profile/components/BoatPhoto";
import { StageBadge } from "@/features/trips/components/shared/StageBadge";
import { dayWords } from "@/shared/domain/when-words";
import { withZoneIfAway } from "@/shared/domain/zone";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";
import { KeyValueList, KeyValueRow } from "@/shared/components/blocks/key-value";
import { Button } from "@/shared/components/ui/button";
import { Separator } from "@/shared/components/ui/separator";
import { Tab, TabList } from "@/shared/components/ui/tabs";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { cn } from "@/shared/lib/utils/general-utils";
import type { ChatInboxRow, ChatThread, LiveRows } from "../chat.types";
import { startWords } from "./chat-words";
import { Live, POLL_OPEN_MS } from "./Live";
import { LiveStopped } from "./LiveStopped";
import { TeamInboxRow } from "./TeamInboxRow";
import { ThreadHeader } from "./ThreadHeader";
import { ThreadView } from "./ThreadView";
import { TripDetailsSheet } from "./TripDetailsSheet";

type Show = "all" | "awaiting" | "unread";

/**
 * The team's Messages (admin and broker; PORTALS 3.6, 5.1), in one glass
 * panel of panes split by hairlines, live: the trips someone has written
 * on, newest first, with tabs for the ones awaiting a reply (the guest wrote
 * the newest message; a trip update after it doesn't answer it) and the
 * ones with lines the team hasn't read; then the open `thread`, and from
 * 1280px its trip (from the conversation's row; below that, Trip opens it
 * in a sheet). A row opens its conversation in this portal (`base`). The
 * list page never opens one by itself: the team shares one read mark, so a
 * glance would clear it for everyone. On a phone the list and a thread are
 * each their own screen. A trip outside the inbox's newest 100, or with no
 * lines yet, has no row: the header names the guest and Open trip stands
 * in for the details.
 */
export function TeamMessages({
  inbox,
  thread,
  readAt,
  base,
  tripsBase,
}: {
  inbox: LiveRows<ChatInboxRow>;
  thread?: ChatThread;
  readAt: Date;
  base: "/admin/messages" | "/brokers/messages";
  tripsBase: "/admin/trips" | "/brokers/trips";
}) {
  const now = useNow(readAt);
  const [show, setShow] = useState<Show>("all");
  return (
    <Live feed={inbox} poll={POLL_OPEN_MS}>
      {({ rows, stopped }) => {
        if (rows.length === 0 && !thread) {
          return (
            <div className="flex flex-col gap-5">
              <EmptyState title="No messages yet">
                A guest&apos;s messages show here. Write to one from their trip&apos;s page.
              </EmptyState>
              {stopped ? <LiveStopped /> : null}
            </div>
          );
        }

        const awaiting = rows.filter((row) => row.last_writer === "GUEST");
        const unread = rows.filter((row) => row.unread > 0);
        const shown = show === "awaiting" ? awaiting : show === "unread" ? unread : rows;
        const tabs: { value: Show; label: string; count: number }[] = [
          { value: "all", label: "All", count: rows.length },
          { value: "awaiting", label: "Awaiting reply", count: awaiting.length },
          { value: "unread", label: "Unread", count: unread.length },
        ];
        const row = thread ? (rows.find((r) => r.trip_id === thread.tripId) ?? null) : null;
        const tripHref = thread ? `${tripsBase}/${thread.tripId}` : null;

        return (
          <GlassPanel
            flush
            className={cn(
              "h-[calc(100svh-12rem)] min-h-[560px] lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] 2xl:grid-cols-[380px_minmax(0,1fr)]",
              (row || !thread) &&
                "xl:grid-cols-[340px_minmax(0,1fr)_340px] 2xl:grid-cols-[380px_minmax(0,1fr)_380px]"
            )}
          >
            <nav
              aria-label="Conversations"
              className={cn(
                "flex min-h-0 flex-1 flex-col lg:border-r lg:border-glass-border",
                thread && "max-lg:hidden"
              )}
            >
              <div className="shrink-0 px-4 pt-2 lg:px-6">
                <TabList role="group" aria-label="Filter conversations">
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
                    ? "No messages yet."
                    : show === "awaiting"
                      ? "Nothing awaiting a reply."
                      : "You're all caught up."}
                </p>
              ) : (
                <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                  {shown.map((r) => (
                    <li key={r.trip_id}>
                      <TeamInboxRow
                        row={r}
                        now={now}
                        href={`${base}/${r.trip_id}`}
                        selected={r.trip_id === thread?.tripId}
                      />
                    </li>
                  ))}
                </ul>
              )}
              {stopped ? <LiveStopped className="shrink-0 px-4 py-3 lg:px-6" /> : null}
            </nav>

            {thread && tripHref ? (
              <section aria-label="Thread" className="flex min-h-0 flex-1 flex-col">
                <ThreadHeader
                  glass
                  back={base}
                  image={row?.main_image ?? null}
                  title={thread.guestName || "Unnamed guest"}
                  subtitle={
                    row
                      ? [
                          row.boat_name,
                          row.starts_at ? startWords(row.starts_at, row.timezone, now) : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || null
                      : null
                  }
                  details={
                    row ? (
                      <TripDetailsSheet label="Trip">
                        <TeamTripDetails row={row} tripHref={tripHref} now={now} />
                      </TripDetailsSheet>
                    ) : (
                      <Button asChild variant="secondary" size="chip">
                        <Link href={tripHref}>Open trip</Link>
                      </Button>
                    )
                  }
                />
                <ThreadView
                  thread={thread}
                  empty={`No messages with ${thread.guestName || "the guest"} yet.`}
                />
              </section>
            ) : (
              <div className="hidden min-h-0 flex-col items-center justify-center px-6 text-center lg:flex xl:col-span-2">
                <p className="text-lead font-semibold">Select a conversation</p>
                <p className="mt-1 text-meta text-muted-foreground">
                  Pick a guest on the left to read and reply.
                </p>
              </div>
            )}

            {row && tripHref ? (
              <aside
                aria-label="Trip"
                className="hidden min-h-0 overflow-y-auto border-l border-glass-border p-6 xl:block"
              >
                <TeamTripDetails row={row} tripHref={tripHref} now={now} />
              </aside>
            ) : null}
          </GlassPanel>
        );
      }}
    </Live>
  );
}

/**
 * The open conversation's trip, from its inbox row: the photo and boat,
 * Open trip (the panel's one primary), then the guest, stage, day, time and
 * number.
 */
function TeamTripDetails({
  row,
  tripHref,
  now,
}: {
  row: ChatInboxRow;
  tripHref: string;
  now: Date;
}) {
  return (
    <div>
      <h2 className="text-lead font-semibold">Trip</h2>
      <BoatPhoto
        src={row.main_image}
        alt={row.boat_name ?? ""}
        sizes="(min-width: 1536px) 332px, 352px"
        className="mt-4 aspect-[4/3] w-full rounded-card"
      />
      <p className="mt-4 text-lead font-semibold">{row.boat_name ?? "Boat to be confirmed"}</p>
      <Button asChild className="mt-5 w-full">
        <Link href={tripHref}>Open trip</Link>
      </Button>
      <Separator className="my-6" />
      <KeyValueList>
        <KeyValueRow label="Guest" value={row.guest_name || "Unnamed guest"} />
        <KeyValueRow label="Status" value={<StageBadge stage={row.stage} />} />
        <KeyValueRow
          label="Date"
          value={row.starts_at ? dayWords(row.starts_at, row.timezone, now) : "To be confirmed"}
        />
        {row.starts_at ? (
          <KeyValueRow label="Time" value={withZoneIfAway(row.starts_at, row.timezone, "h:mm a")} />
        ) : null}
        <KeyValueRow label="Trip" value={formatTripRef(row.number)} />
      </KeyValueList>
    </div>
  );
}
