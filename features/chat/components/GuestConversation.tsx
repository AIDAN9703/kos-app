import type { MyTripVM } from "@/features/trips/my-trips.types";
import type { ChatThread } from "../chat.types";
import { ConversationHeader } from "./ConversationHeader";
import { ThreadView } from "./ThreadView";

/**
 * One trip's conversation in the guest's Messages: the trip at the top,
 * then the thread with the KOS Yachts team. Beside the list from 1024px; on
 * a phone it's its own screen over the site's header, clear of the notch
 * and the home bar, until the back arrow.
 */
export function GuestConversation({ trip, thread }: { trip: MyTripVM; thread: ChatThread }) {
  return (
    <section
      aria-label={`Messages about ${trip.tripRef}`}
      className="fixed inset-0 z-[60] flex flex-col bg-white pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] lg:static lg:z-auto lg:min-h-0 lg:bg-transparent lg:p-0"
    >
      <ConversationHeader trip={trip} />
      <ThreadView
        thread={thread}
        layout="pane"
        empty={
          <>
            <p className="font-semibold text-slate-900">No messages yet</p>
            <p className="mt-0.5">Ask the KOS Yachts team anything about this trip.</p>
          </>
        }
      />
    </section>
  );
}
