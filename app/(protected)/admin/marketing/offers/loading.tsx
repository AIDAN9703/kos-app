import { Bar, OffersTableSkeleton } from "@/features/offers/components/admin/skeletons";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { ADMIN_MARKETING_AREA } from "@/shared/lib/constants/navigation-data";

/** Offers loading: the Marketing menu and the title stay put while the table loads. */
export default function OffersLoading() {
  return (
    <GlassPage>
      <SectionFrame area={ADMIN_MARKETING_AREA}>
        <GlassHeader title="Offers" />
        <div aria-busy className="flex flex-col gap-5">
          <Bar className="h-10 w-96 max-w-full bg-glass-strong" />
          <OffersTableSkeleton />
        </div>
      </SectionFrame>
    </GlassPage>
  );
}
