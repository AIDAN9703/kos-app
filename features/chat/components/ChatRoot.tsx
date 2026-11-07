"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { ChatRootData } from "../chat.types";
import { unreadBadge, unreadTotal } from "../domain/unread";
import { Live, LiveRoot, POLL_COUNT_MS } from "./Live";

const Unread = createContext(0);

/**
 * A frame's messages (the admin and broker portals, the guest's profile):
 * the page's one Neon Realtime client (LiveRoot), and the person's unread
 * count, live (or, without Realtime, read again each minute), for every
 * count in the frame (UnreadCount) from one query. With no count (it
 * couldn't be read, or the page has no frame) every count is nothing.
 */
export function ChatRoot({
  realtimeUrl,
  unread,
  children,
}: ChatRootData & { children: ReactNode }) {
  return (
    <LiveRoot url={realtimeUrl}>
      {unread ? (
        <Live feed={unread} poll={POLL_COUNT_MS}>
          {({ rows }) => <Unread.Provider value={unreadTotal(rows)}>{children}</Unread.Provider>}
        </Live>
      ) : (
        children
      )}
    </LiveRoot>
  );
}

/**
 * The frame's unread count, or nothing at none: in the corner of an icon
 * (`corner`: the Messages circle, the avatar), or as a chip after a label
 * (a menu's or the profile rail's Messages). A screen reader hears it with
 * the link's label ("Messages, 3 unread").
 */
export function UnreadCount({ corner = false }: { corner?: boolean }) {
  const shown = unreadBadge(useContext(Unread));
  if (!shown) return null;
  const count = (
    <>
      <span className="sr-only">, </span>
      {shown}
      <span className="sr-only"> unread</span>
    </>
  );
  return corner ? (
    <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-foreground px-1 text-[10px] font-bold tabular-nums text-background ring-2 ring-background">
      {count}
    </span>
  ) : (
    <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-semibold tabular-nums text-primary-foreground">
      {count}
    </span>
  );
}
