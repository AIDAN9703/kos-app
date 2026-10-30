import { GlassColumns, GlassPage } from "@/shared/admin/components/glass";

/**
 * Its own skeleton, so the board's list skeleton doesn't flash while the
 * composer loads: the title, the form's panels and the price rail, laid out
 * as the composer is (GlassColumns).
 */
export default function NewTripLoading() {
  return (
    <GlassPage>
      <div role="status" aria-label="Loading" className="mb-5 flex items-center gap-4">
        <div className="size-10 animate-pulse rounded-full bg-glass-strong" />
        <div className="h-7 w-36 animate-pulse rounded-full bg-glass-strong" />
      </div>
      <GlassColumns side={<div className="glass-panel h-44 animate-pulse" />}>
        <div className="glass-panel h-32 animate-pulse" />
        <div className="glass-panel h-48 animate-pulse" />
        <div className="glass-panel h-28 animate-pulse" />
      </GlassColumns>
    </GlassPage>
  );
}
