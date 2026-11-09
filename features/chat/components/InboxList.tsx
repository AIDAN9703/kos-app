"use client";

import { useState } from "react";
import { useNow } from "@/features/admin/hooks/useNow";
import { EmptyLine, EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";
import { RetryPill } from "@/shared/admin/components/RetryPill";
import { SegmentedPills } from "@/shared/admin/filters/SegmentedPills";
import type { ChatInboxRow, LiveRows } from "../chat.types";
import { Live, POLL_OPEN_MS } from "./Live";
import { TeamInboxRow } from "./TeamInboxRow";

type Show = "all" | "awaiting" | "unread";

/**
 * The team's Messages (PORTALS 3.6, 5.1): the trips someone has written on,
 * newest first, live. Pills narrow the list to the ones awaiting a reply
 * (the guest wrote the newest message; a trip update after it doesn't
 * answer it) or with lines the team hasn't read. A row opens
 * its conversation in this portal (`base`). It never opens one by itself:
 * the team shares one read mark, so a glance would clear it for everyone.
 * If live updates stop for good, it says so under the list.
 */
export function InboxList({
  inbox,
  readAt,
  base,
}: {
  inbox: LiveRows<ChatInboxRow>;
  readAt: Date;
  base: "/admin/messages" | "/brokers/messages";
}) {
  const now = useNow(readAt);
  const [show, setShow] = useState<Show>("all");
  return (
    <Live feed={inbox} poll={POLL_OPEN_MS}>
      {({ rows, stopped }) => {
        const awaiting = rows.filter((row) => row.last_writer === "GUEST");
        const unread = rows.filter((row) => row.unread > 0);
        const shown = show === "awaiting" ? awaiting : show === "unread" ? unread : rows;
        return (
          <div className="flex flex-col gap-5">
            {rows.length === 0 ? (
              <EmptyState title="No messages yet">
                A guest&apos;s messages show here. Write to one from their trip&apos;s page.
              </EmptyState>
            ) : (
              <>
                <SegmentedPills
                  label="Show"
                  value={show}
                  onChange={setShow}
                  options={[
                    { value: "all", label: "All", count: rows.length },
                    { value: "awaiting", label: "Awaiting reply", count: awaiting.length },
                    { value: "unread", label: "Unread", count: unread.length },
                  ]}
                />
                <GlassPanel flush>
                  {shown.length === 0 ? (
                    <EmptyLine className="p-5">
                      {show === "awaiting" ? "Nothing awaiting a reply." : "Nothing unread."}
                    </EmptyLine>
                  ) : (
                    <ul className="divide-y divide-glass-border">
                      {shown.map((row) => (
                        <li key={row.trip_id}>
                          <TeamInboxRow row={row} now={now} href={`${base}/${row.trip_id}`} />
                        </li>
                      ))}
                    </ul>
                  )}
                </GlassPanel>
              </>
            )}
            {stopped ? (
              <RetryPill onRetry={() => window.location.reload()}>Live updates stopped</RetryPill>
            ) : null}
          </div>
        );
      }}
    </Live>
  );
}
