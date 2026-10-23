import { GlassPage } from "@/shared/admin/components/glass";

/** Its own skeleton, so the board's list skeleton doesn't flash while the composer loads. */
export default function NewTripLoading() {
  return (
    <GlassPage>
      <div className="glass-panel flex h-64 items-center justify-center">
        <div className="h-12 w-12 animate-spin rounded-full border-4 border-border border-t-primary" />
      </div>
    </GlassPage>
  );
}
