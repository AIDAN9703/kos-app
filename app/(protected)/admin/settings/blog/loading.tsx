import { SettingsTabs } from "@/features/settings/components/SettingsTabs";
import { AdminListShell } from "@/shared/admin/components/AdminListShell";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";

/** The Blog tab loading: the Settings title and tabs stay put while the posts load. */
export default function BlogLoading() {
  return (
    <GlassPage fill compact>
      <AdminListShell
        toolbar={
          <>
            <GlassHeader title="Settings" />
            <SettingsTabs />
            <div className="flex flex-wrap items-center gap-3 pb-4">
              <div className="size-10 animate-pulse rounded-full bg-glass-strong" />
              <div className="h-10 max-w-md flex-[1_1_180px] animate-pulse rounded-full bg-glass-inset" />
              <div className="h-10 w-56 animate-pulse rounded-full bg-glass-inset" />
            </div>
          </>
        }
      >
        <div className="glass-panel flex h-64 items-center justify-center">
          <div className="h-12 w-12 animate-spin rounded-full border-4 border-border border-t-primary" />
        </div>
      </AdminListShell>
    </GlassPage>
  );
}
