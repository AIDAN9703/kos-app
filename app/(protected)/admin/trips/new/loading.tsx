import { GlassPage } from "@/shared/admin/components/glass";

/**
 * Its own skeleton, so the board's list skeleton doesn't flash while the
 * composer loads: the title, the form's panels and the price rail.
 */
export default function NewTripLoading() {
  return (
    <GlassPage>
      <div className="mb-4 flex items-center gap-4">
        <div className="size-10 animate-pulse rounded-full bg-glass-strong" />
        <div className="h-7 w-36 animate-pulse rounded-full bg-glass-strong" />
      </div>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="flex flex-col gap-5">
          <div className="glass-panel h-32 animate-pulse" />
          <div className="glass-panel h-48 animate-pulse" />
          <div className="glass-panel h-28 animate-pulse" />
        </div>
        <div className="glass-panel h-44 animate-pulse" />
      </div>
    </GlassPage>
  );
}
