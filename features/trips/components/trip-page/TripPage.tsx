import { GlassPage } from "@/shared/admin/components/glass";
import type { CrewOption, TripPageVM } from "../../trip-page.types";
import { MoneyCard } from "./MoneyCard";
import { PriceEditor } from "./PriceEditor";
import { TripDetailsPanel } from "./TripDetailsPanel";
import { TripDialogsProvider } from "./TripDialogs";
import { TripEditingProvider } from "./TripEditing";
import { TripHeader } from "./TripHeader";
import { TripRunnerProvider } from "./TripRunner";
import { TripTimeline } from "./TripTimeline";

/**
 * The staff trip page (PORTALS 9.3): one booking in one reading order. The
 * header across the top (the guest, the trip's stage and summary, the gold
 * next step); below it, Trip details and the Timeline on the left (8 of 12
 * columns) and the money card on the right, staying in place as you scroll.
 * Below 1280px it's one column, the money card first. Facts are edited a row
 * at a time in Trip details; the pencil on Guest pays opens the price
 * editor at the top of the left column. Nothing is shown twice.
 */
export function TripPage({
  trip,
  crew,
  staff,
}: {
  trip: TripPageVM;
  /** Crew who can be put on a boat (the Captain picker loads its own choices). */
  crew: CrewOption[];
  /** Who the trip can be assigned to (viewers with trip:assign), else empty. */
  staff: { userId: string; name: string }[];
}) {
  return (
    <TripRunnerProvider>
      <TripEditingProvider>
        <TripDialogsProvider trip={trip}>
          <GlassPage>
            <TripHeader trip={trip} staff={staff} />
            <div className="mt-5 grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
              <aside
                aria-label="Money"
                className="min-w-0 xl:sticky xl:top-6 xl:col-span-4 xl:col-start-9 xl:row-start-1"
              >
                <MoneyCard trip={trip} />
              </aside>
              <div className="flex min-w-0 flex-col gap-5 xl:col-span-8 xl:col-start-1 xl:row-start-1">
                <PriceEditor trip={trip} />
                <TripDetailsPanel trip={trip} crew={crew} />
                <TripTimeline trip={trip} />
              </div>
            </div>
          </GlassPage>
        </TripDialogsProvider>
      </TripEditingProvider>
    </TripRunnerProvider>
  );
}
