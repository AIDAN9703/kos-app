"use client";

import Link from "next/link";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import type { ChatThread } from "../chat.types";
import { awaitingReply } from "../domain/unread";
import { Live, POLL_OPEN_MS } from "./Live";
import { AwaitingReply } from "./TeamInboxRow";
import { ThreadBody } from "./ThreadView";

/**
 * The staff trip page's Messages (PORTALS 9.3): the trip's thread with its
 * guest, as the KOS team reads it, in a glass panel a link can open
 * (#messages: the team's emails), with the lines capped so the page goes on
 * below. "Awaiting reply" while the guest's message is the newest (updates
 * aside), read from the same live rows as the thread, so it comes and goes
 * as lines arrive. Open in Messages opens the same thread beside the inbox
 * in this portal (`messagesBase`).
 */
export function TripMessagesPanel({
  thread,
  messagesBase,
}: {
  thread: ChatThread;
  messagesBase: "/admin/messages" | "/brokers/messages";
}) {
  return (
    <Live feed={thread} poll={POLL_OPEN_MS}>
      {(synced) => (
        <GlassPanel
          id="messages"
          title="Messages"
          flush
          className="scroll-mt-6"
          aside={
            <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
              {awaitingReply(synced.rows) ? <AwaitingReply /> : null}
              <Button asChild variant="glass" size="pill-sm">
                <Link href={`${messagesBase}/${thread.tripId}`}>Open in Messages</Link>
              </Button>
            </div>
          }
        >
          <ThreadBody
            thread={thread}
            synced={synced}
            layout="panel"
            empty={`No messages with ${thread.guestName || "the guest"} yet.`}
          />
        </GlassPanel>
      )}
    </Live>
  );
}
