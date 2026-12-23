import type { Metadata } from "next";
import Link from "next/link";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { OffersTable } from "@/features/offers/components/admin/OffersTable";
import { getOffersPage } from "@/features/offers/offers.data";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { SectionNewButton } from "@/shared/admin/components/section-frame/SectionNewButton";
import { Button } from "@/shared/components/ui/button";
import { ADMIN_MARKETING_AREA } from "@/shared/lib/constants/navigation-data";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Offers · Marketing · Admin" };

const NEW_OFFER = "/admin/marketing/offers/new";

/**
 * Marketing > Offers: every promo code, with how often it's redeemed and booked. Whoever sends
 * campaigns reads it; whoever may give a discount creates them here too. With none yet, the one
 * gold button is in the empty state instead of the title row.
 */
export default async function OffersPage() {
  await requirePage(...ADMIN_PAGE_ACCESS.offers);
  const { offers, canEdit } = await getOffersPage();
  const none = offers.length === 0;
  return (
    <GlassPage>
      <SectionFrame area={ADMIN_MARKETING_AREA}>
        <GlassHeader
          title="Offers"
          actions={
            canEdit && !none ? <SectionNewButton label="New offer" href={NEW_OFFER} /> : null
          }
        />
        {none ? (
          <EmptyState
            title="No offers yet"
            action={
              canEdit ? (
                <Button asChild size="pill">
                  <Link href={NEW_OFFER}>New offer</Link>
                </Button>
              ) : null
            }
          >
            {canEdit
              ? "Create a promo code customers can redeem for a discount on a charter."
              : "Offers created by an admin appear here."}
          </EmptyState>
        ) : (
          <OffersTable offers={offers} now={new Date()} />
        )}
      </SectionFrame>
    </GlassPage>
  );
}
