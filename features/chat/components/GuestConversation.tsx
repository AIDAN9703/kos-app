import type { MyTripVM } from "@/features/trips/my-trips.types";
import type { ChatThread } from "../chat.types";
import { whenWords } from "./chat-words";
import { ThreadHeader } from "./ThreadHeader";
import { ThreadView } from "./ThreadView";
import { TripDetails, TripDetailsRail } from "./TripDetailsRail";
import { TripDetailsSheet } from "./TripDetailsSheet";

/**
 * One trip's conversation in the guest's Messages, as two of
 * GuestInboxList's panes: the thread with the KOS Yachts team, then from
 * 1280px the trip's details beside it (below that, Details opens them in a
 * sheet). On a phone the thread is its own screen over the site's header,
 * clear of the notch, until the back arrow.
 */
export function GuestConversation({ trip, thread }: { trip: MyTripVM; thread: ChatThread }) {
  const first = trip.boats[0] ?? null;
  const title =
    trip.boats.length > 1 ? `${trip.boatName} + ${trip.boats.length - 1} more` : trip.boatName;
  return (
    <>
      <section
        aria-label={`Messages about ${trip.tripRef}`}
        className="fixed inset-0 z-[60] flex flex-col bg-background pt-[env(safe-area-inset-top)] lg:static lg:z-auto lg:min-h-0 lg:pt-0"
      >
        <ThreadHeader
          back="/profile/messages"
          image={first?.image ?? trip.image}
          title={title || "Your trip"}
          subtitle={
            first
              ? whenWords(first.startsAt, first.endsAt, trip.timezone, thread.readAt)
              : "Date to be confirmed"
          }
          details={
            <TripDetailsSheet label="Details">
              <TripDetails trip={trip} />
            </TripDetailsSheet>
          }
        />
        <ThreadView
          thread={thread}
          layout="pane"
          empty="Ask the KOS Yachts team anything about this trip."
        />
      </section>
      <TripDetailsRail trip={trip} className="hidden xl:block" />
    </>
  );
}
