import type { ChatThread } from "@/features/chat/chat.types";
import { TripMessagesPanel } from "@/features/chat/components/TripMessagesPanel";
import type { AssignChoices } from "@/features/pipeline/domain/assign-picker";
import { GlassPage } from "@/shared/admin/components/glass";
import type { CrewOption, TripPageVM } from "../../trip-page.types";
import { MoneyCard } from "./MoneyCard";
import { PriceEditor } from "./PriceEditor";
import { TripColumns } from "./TripColumns";
import { TripDetailsPanel } from "./TripDetailsPanel";
import { TripDialogsProvider } from "./TripDialogs";
import { TripEditingProvider } from "./TripEditing";
import { TripHeader } from "./TripHeader";
import { TripRunnerProvider } from "./TripRunner";
import { TripTimeline } from "./TripTimeline";

/**
 * The staff trip page (PORTALS 9.3): one booking in one reading order. The
 * header across the top (the guest, the trip's stage and summary, the gold
 * next step); below it, Messages with the guest, Trip details and the
 * Timeline on the left (8 of 12 columns) and the money card on the right,
 * staying in place as you scroll when it fits (TripColumns). Below 1280px it's one column, the money card
 * first. Facts are edited a row at a time in Trip details; the pencil on
 * Guest pays opens the price editor at the top of the left column. Nothing
 * is shown twice.
 */
export function TripPage({
  trip,
  messages,
  crew,
  assign,
}: {
  trip: TripPageVM;
  /** The trip's thread with its guest, as the team reads it. */
  messages: ChatThread;
  /** Crew who can be put on a boat (the Captain picker loads its own choices). */
  crew: CrewOption[];
  /** Who the trip can be assigned to (viewers with trip:assign), else null. */
  assign: AssignChoices | null;
}) {
  return (
    <TripRunnerProvider>
      <TripEditingProvider>
        <TripDialogsProvider trip={trip}>
          <GlassPage>
            <div className="flex flex-col gap-5">
              <TripHeader trip={trip} assign={assign} />
              <TripColumns side={<MoneyCard trip={trip} />}>
                <PriceEditor trip={trip} />
                <TripMessagesPanel
                  thread={messages}
                  messagesBase={
                    trip.viewer.basePath === "/brokers/trips"
                      ? "/brokers/messages"
                      : "/admin/messages"
                  }
                />
                <TripDetailsPanel trip={trip} crew={crew} />
                <TripTimeline trip={trip} />
              </TripColumns>
            </div>
          </GlassPage>
        </TripDialogsProvider>
      </TripEditingProvider>
    </TripRunnerProvider>
  );
}
