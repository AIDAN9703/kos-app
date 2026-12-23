import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { AdminListShell } from "@/shared/admin/components/AdminListShell";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { ADMIN_MARKETING_AREA } from "@/shared/lib/constants/navigation-data";

/**
 * Mailing list loading: the Marketing rail and the title stay put while the
 * list loads; Add people sits beside the title, the ⋯ at the toolbar's end.
 */
export default function MailingListLoading() {
  return (
    <GlassPage fill>
      <SectionFrame area={ADMIN_MARKETING_AREA} fill>
        <AdminListShell
          toolbar={
            <>
              <GlassHeader
                title="Mailing list"
                actions={
                  <div className="h-10 w-10 animate-pulse rounded-full bg-glass-inset sm:w-32" />
                }
              />
              <div className="flex flex-wrap items-center gap-3 pb-5">
                <div className="h-10 max-w-md flex-[1_1_180px] animate-pulse rounded-full bg-glass-inset" />
                <div className="h-10 w-80 max-w-full animate-pulse rounded-full bg-glass-inset" />
                <div className="ml-auto size-10 animate-pulse rounded-full bg-glass-inset" />
              </div>
            </>
          }
        >
          <div className="glass-panel flex h-64 items-center justify-center">
            <div className="h-12 w-12 animate-spin rounded-full border-4 border-border border-t-primary" />
          </div>
        </AdminListShell>
      </SectionFrame>
    </GlassPage>
  );
}
