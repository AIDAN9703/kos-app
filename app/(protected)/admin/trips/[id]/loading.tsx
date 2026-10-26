import { GlassPage } from "@/shared/admin/components/glass";

/** The trip page's skeleton (PORTALS 9.3): the header, then Trip details, the timeline and the money card. */
export default function TripLoading() {
  return (
    <GlassPage>
      <div className="glass-panel h-[248px] animate-pulse" />
      <div className="mt-5 grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
        <div className="glass-panel h-24 animate-pulse xl:col-span-4 xl:col-start-9 xl:row-start-1 xl:h-[520px]" />
        <div className="flex flex-col gap-5 xl:col-span-8 xl:col-start-1 xl:row-start-1">
          <div className="glass-panel h-80 animate-pulse" />
          <div className="glass-panel h-72 animate-pulse" />
        </div>
      </div>
    </GlassPage>
  );
}
