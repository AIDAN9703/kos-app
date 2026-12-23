import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { AdminListShell } from "@/shared/admin/components/AdminListShell";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { ADMIN_MARKETING_AREA } from "@/shared/lib/constants/navigation-data";

/**
 * Mailing list loading: the Marketing rail and the title stay put while the
 * list loads; Add contacts sits beside the title, the ⋯ at the toolbar's end.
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
              <div className="flex flex-wrap items-center gap-2.5 pb-5">
                <div className="h-10 min-w-[180px] max-w-md flex-[1_1_180px] animate-pulse rounded-full bg-glass-inset" />
                <div className="h-10 min-w-0 animate-pulse rounded-full bg-glass-inset max-sm:order-1 max-sm:basis-[calc(100%-3.125rem)] sm:max-w-80 sm:flex-[100_1_13rem]" />
                <div className="h-10 w-32 shrink-0 animate-pulse rounded-full bg-glass-inset xl:w-44" />
                <div className="ml-auto size-10 shrink-0 animate-pulse rounded-full bg-glass-inset max-sm:order-2" />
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
