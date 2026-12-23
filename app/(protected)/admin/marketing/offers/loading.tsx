import { Bar, TicketSkeleton } from "@/features/offers/components/admin/skeletons";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { ADMIN_MARKETING_AREA } from "@/shared/lib/constants/navigation-data";

/** Offers loading: the Marketing menu and the title stay put while the tickets load. */
export default function OffersLoading() {
  return (
    <GlassPage>
      <SectionFrame area={ADMIN_MARKETING_AREA}>
        <GlassHeader title="Offers" />
        <div aria-busy className="flex flex-col gap-5">
          <Bar className="h-10 w-64 max-w-full bg-glass-strong" />
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20.5rem),1fr))] gap-4 sm:gap-5">
            {[0, 1, 2, 3].map((i) => (
              <TicketSkeleton key={i} />
            ))}
          </div>
        </div>
      </SectionFrame>
    </GlassPage>
  );
}
