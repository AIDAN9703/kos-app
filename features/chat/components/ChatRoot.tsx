"use client";

import { createContext, useContext, type ReactNode } from "react";
import { Badge } from "@/shared/components/ui/badge";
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
 * The frame's unread count, or nothing at none: the round count badge, in
 * the corner of an icon (`corner`: the Messages circle, the avatar, ringed
 * in the page's color so it stands off the icon) or after a label (a menu's
 * or the profile rail's Messages). A screen reader hears it with the link's
 * label ("Messages, 3 unread").
 */
export function UnreadCount({ corner = false }: { corner?: boolean }) {
  const shown = unreadBadge(useContext(Unread));
  if (!shown) return null;
  const count = (
    <Badge tone="count">
      <span className="sr-only">, </span>
      {shown}
      <span className="sr-only"> unread</span>
    </Badge>
  );
  return corner ? (
    <span className="absolute -right-1 -top-1 flex rounded-full ring-2 ring-background">
      {count}
    </span>
  ) : (
    count
  );
}
