import { GlassPage } from "@/shared/admin/components/glass";

/** The lead face's skeleton (PORTALS 9.3): the header, What they asked, then the timeline. */
export default function LeadLoading() {
  return (
    <GlassPage>
      <div className="flex flex-col gap-5">
        <div className="glass-panel h-[170px] animate-pulse" />
        <div className="glass-panel h-52 animate-pulse" />
        <div className="glass-panel h-80 animate-pulse" />
      </div>
    </GlassPage>
  );
}
