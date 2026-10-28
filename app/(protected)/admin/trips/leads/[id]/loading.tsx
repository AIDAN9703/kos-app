import { GlassPage } from "@/shared/admin/components/glass";

/** The lead face's skeleton (PORTALS 9.3): the header, then the panels. */
export default function LeadLoading() {
  return (
    <GlassPage>
      <div className="glass-panel mb-5 h-[216px] animate-pulse" />
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
        <div className="glass-panel h-24 animate-pulse xl:order-last xl:col-span-4" />
        <div className="flex flex-col gap-5 xl:col-span-8">
          <div className="glass-panel h-56 animate-pulse" />
          <div className="glass-panel h-72 animate-pulse" />
        </div>
      </div>
    </GlassPage>
  );
}
