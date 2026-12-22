import { SettingsFrame } from "@/features/settings/components/SettingsFrame";
import { AdminListShell } from "@/shared/admin/components/AdminListShell";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";

/** Blog loading: the settings rail and the Blog title stay put while the posts load. */
export default function BlogLoading() {
  return (
    <GlassPage fill>
      <SettingsFrame fill>
        <AdminListShell
          toolbar={
            <>
              <GlassHeader
                title="Blog"
                actions={
                  <div className="h-10 w-10 animate-pulse rounded-full bg-glass-strong sm:w-32" />
                }
              />
              <div className="flex flex-wrap items-center gap-3 pb-5">
                <div className="h-10 max-w-md flex-[1_1_180px] animate-pulse rounded-full bg-glass-inset" />
                <div className="h-10 w-96 max-w-full animate-pulse rounded-full bg-glass-inset" />
              </div>
            </>
          }
        >
          <div className="glass-panel flex h-64 items-center justify-center">
            <div className="h-12 w-12 animate-spin rounded-full border-4 border-border border-t-primary" />
          </div>
        </AdminListShell>
      </SettingsFrame>
    </GlassPage>
  );
}
