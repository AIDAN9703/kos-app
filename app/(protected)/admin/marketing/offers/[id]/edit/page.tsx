import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { OfferForm } from "@/features/offers/components/admin/OfferForm";
import { draftOf } from "@/features/offers/components/admin/offer-form-state";
import { getOfferFormFacts, getOfferPage } from "@/features/offers/offers.data";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Change an offer · Marketing · Admin" };

/**
 * Changing an offer: the same page that makes one. Once a trip has it or people were emailed it,
 * the code, the deal and who it's for are shown and can't be touched; its days, limit, guests, name and place on the
 * website can.
 */
export default async function EditOfferPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePage(...ADMIN_PAGE_ACCESS.editOffer);
  const { id } = await params;
  const offer = await getOfferPage(id);
  if (!offer) notFound();
  const { serviceFeeBps } = await getOfferFormFacts();
  return (
    <GlassPage>
      <GlassHeader back={`/admin/marketing/offers/${offer.id}`} title={`Change ${offer.code}`} />
      <OfferForm
        key={offer.id}
        start={draftOf(offer)}
        edited={{
          id: offer.id,
          locked: offer.locked,
          emailed: offer.emailed,
          turnedOff: offer.status === "TURNED_OFF",
          used: offer.used,
          booked: offer.booked,
        }}
        serviceFeeBps={serviceFeeBps}
        now={new Date()}
      />
    </GlassPage>
  );
}
