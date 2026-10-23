import { notFound } from "next/navigation";

import {
  getBoatFeedLink,
  listBoatBlocks,
  listExternalCalendars,
} from "@/features/availability/availability.data";
import { BoatBlocksList } from "@/features/availability/components/BoatBlocksList";
import { getBoatDetail } from "@/features/boats/boat.data";
import { regionName } from "@/features/boats/boat-presentation";
import { BoatCalendarView } from "@/features/boats/components/admin/BoatCalendarView";
import { GlassHeader, GlassPage, GlassPanel } from "@/shared/admin/components/glass";

export default async function BoatCalendarPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: boatId } = await params;
  const boat = await getBoatDetail(boatId);
  if (!boat) notFound();

  const [externalCalendars, blocks, feed] = [
    await listExternalCalendars(boatId),
    await listBoatBlocks(boatId),
    await getBoatFeedLink(boatId),
  ];
  const region = regionName(boat.regionId);

  return (
    <GlassPage compact>
      <GlassHeader
        back={`/admin/boats/${boatId}`}
        eyebrow="Calendar"
        title={boat.displayTitle || boat.name}
        meta={
          <>
            <span>{region ? `${region} time` : "No region yet"}</span>
            <span>·</span>
            <span>{boat.turnaroundMinutes} min turnaround after each trip and block</span>
          </>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <GlassPanel className="min-w-0">
          <BoatCalendarView
            boatId={boatId}
            boatName={boat.displayTitle || boat.name}
            timezone={boat.timezone}
            blocks={blocks}
            externalCalendars={externalCalendars}
            feed={feed}
          />
        </GlassPanel>
        <GlassPanel title="Blocked dates" aside={<span className="text-[11px] text-muted-foreground">from today</span>}>
          <BoatBlocksList blocks={blocks} timezone={boat.timezone} />
        </GlassPanel>
      </div>
    </GlassPage>
  );
}
