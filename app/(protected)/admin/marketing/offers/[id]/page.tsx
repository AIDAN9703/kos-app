import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { newCampaignPath } from "@/features/marketing/components/suite/suite-words";
import { canGoInEmail } from "@/features/marketing/domain/campaign-offer";
import { offerButton } from "@/features/marketing/lib/campaign-email";
import { getCampaignsPage } from "@/features/marketing/marketing.data";
import { OfferActions } from "@/features/offers/components/admin/OfferActions";
import { OfferMade } from "@/features/offers/components/admin/OfferMade";
import { OfferShare } from "@/features/offers/components/admin/OfferShare";
import { offerGroup, STATUS_CHIP } from "@/features/offers/components/admin/offer-words";
import { OfferBody, OfferFigures } from "@/features/offers/components/admin/offer-panels";
import { offerDayWords } from "@/features/offers/domain/offer-rules";
import { getOfferPage } from "@/features/offers/offers.data";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { Badge } from "@/shared/components/ui/badge";
import { can, requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Offer · Marketing · Admin" };

/**
 * One offer: its buttons, how it's going, its link and QR code while it works, its redemptions,
 * its terms and the campaigns with it.
 * What a viewer may not see (KOS's money, the customers, their trips) comes as null from the door,
 * and its panel isn't drawn. ?made=1, once, right after it's created.
 */
export default async function OfferPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user } = await requirePage(...ADMIN_PAGE_ACCESS.offers);
  const { id } = await params;
  const offer = await getOfferPage(id);
  if (!offer) notFound();
  const sends = can(user, { marketing: ["send"] });
  const campaigns = sends
    ? (await getCampaignsPage()).campaigns.filter((c) => c.offerCode === offer.code)
    : [];
  const { made } = await searchParams;
  const now = new Date();
  const chip = STATUS_CHIP[offer.status];
  const works = offerGroup(offer.status) !== "over";
  return (
    <GlassPage>
      <GlassHeader
        back="/admin/marketing/offers"
        title={offer.name}
        meta={
          <>
            {offer.name !== offer.code ? <Badge tone="offer">{offer.code}</Badge> : null}
            <Badge tone={chip.tone}>{chip.label}</Badge>
          </>
        }
        actions={
          <OfferActions
            offer={offer}
            emailHref={sends && canGoInEmail(offer) ? newCampaignPath({ offer: offer.id }) : null}
          />
        }
      />
      {made && works ? (
        <OfferMade
          openTo={offer.openTo}
          title={
            offer.status === "LIVE"
              ? `${offer.code} is active`
              : `${offer.code} is scheduled to start ${offerDayWords(offer.startsAt, now)}`
          }
        />
      ) : null}
      <div className="flex flex-col gap-5">
        <OfferFigures offer={offer} now={now} />
        {works ? <OfferShare code={offer.code} url={offerButton(offer.code).url} /> : null}
        <OfferBody offer={offer} campaigns={campaigns} works={works} now={now} />
      </div>
    </GlassPage>
  );
}
