import { GlassColumns, GlassPage } from "@/shared/admin/components/glass";

/** The trip page's skeleton (PORTALS 9.3): the header over Messages, Trip details and the timeline, the money card beside them. */
export default function TripLoading() {
  return (
    <GlassPage>
      <GlassColumns
        sideFirst
        header={<div className="glass-panel h-[309px] animate-pulse" />}
        side={<div className="glass-panel h-24 animate-pulse xl:h-[780px]" />}
      >
        <div className="glass-panel h-72 animate-pulse" />
        <div className="glass-panel h-[496px] animate-pulse" />
        <div className="glass-panel h-72 animate-pulse" />
      </GlassColumns>
    </GlassPage>
  );
}
