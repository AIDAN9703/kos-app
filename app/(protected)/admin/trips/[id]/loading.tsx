import { GlassColumns, GlassPage } from "@/shared/admin/components/glass";

/** The trip page's skeleton (PORTALS 9.3): the header, then Trip details, the timeline and the money card. */
export default function TripLoading() {
  return (
    <GlassPage>
      <div className="flex flex-col gap-5">
        <div className="glass-panel h-[309px] animate-pulse" />
        <GlassColumns
          sideFirst
          side={<div className="glass-panel h-24 animate-pulse xl:h-[780px]" />}
        >
          <div className="glass-panel h-[496px] animate-pulse" />
          <div className="glass-panel h-72 animate-pulse" />
        </GlassColumns>
      </div>
    </GlassPage>
  );
}
