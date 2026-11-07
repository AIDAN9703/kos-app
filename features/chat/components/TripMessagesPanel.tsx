import { GlassPanel } from "@/shared/admin/components/glass";
import type { ChatThread } from "../chat.types";
import { ThreadView } from "./ThreadView";

/**
 * The staff trip page's Messages (PORTALS 9.3): the trip's thread with its
 * guest, as the KOS team reads it, in a glass panel a link can open
 * (#messages: Messages' rows and the team's emails).
 */
export function TripMessagesPanel({ thread }: { thread: ChatThread }) {
  return (
    <GlassPanel id="messages" title="Messages" flush className="scroll-mt-6">
      <ThreadView
        thread={thread}
        empty={`No messages with ${thread.guestName || "the guest"} yet. Write to them here.`}
      />
    </GlassPanel>
  );
}
