import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { newCampaignPath } from "@/features/marketing/components/suite/suite-words";
import { canGoInEmail } from "@/features/marketing/domain/campaign-offer";
import { offerDayWords } from "@/features/offers/domain/offer-rules";
import { OfferActions } from "@/features/offers/components/admin/OfferActions";
import { OfferMade } from "@/features/offers/components/admin/OfferMade";
import { OfferTicket } from "@/features/offers/components/admin/OfferTicket";
import { offerGroup, STATUS_CHIP } from "@/features/offers/components/admin/offer-words";
import {
  OfferDetailsPanel,
  OfferGuestsPanel,
  OfferMoneyPanel,
  OfferTripsPanel,
} from "@/features/offers/components/admin/offer-panels";
import { getOfferPage } from "@/features/offers/offers.data";
import { GlassColumns, GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { Badge } from "@/shared/components/ui/badge";
import { can, requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Offer · Marketing · Admin" };

/**
 * One offer: its ticket, its buttons, what it brought in, what can still change, and the trips
 * with it. What a viewer may not see (KOS's money, the guests, their trips) comes as null from
 * the door, and its panel isn't drawn. ?made=1, once, right after it's made.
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
  const { made } = await searchParams;
  const now = new Date();
  const chip = STATUS_CHIP[offer.status];
  const works = offerGroup(offer.status) !== "over";
  const emails = can(user, { marketing: ["send"] }) && canGoInEmail(offer);
  const details = <OfferDetailsPanel offer={offer} now={now} />;
  return (
    <GlassPage>
      <GlassHeader
        back="/admin/marketing/offers"
        title={offer.code}
        meta={
          <>
            <Badge tone={chip.tone}>{chip.label}</Badge>
            {offer.name !== offer.code ? (
              <span className="text-meta text-foreground">{offer.name}</span>
            ) : null}
          </>
        }
        actions={
          <OfferActions
            offer={offer}
            emailHref={emails ? newCampaignPath({ offer: offer.id }) : null}
          />
        }
      />
      {made && works ? (
        <OfferMade
          openTo={offer.openTo}
          title={
            offer.status === "LIVE"
              ? `${offer.code} is live.`
              : `${offer.code} starts ${offerDayWords(offer.startsAt, now)}.`
          }
        />
      ) : null}
      <GlassColumns
        sideFirst
        sideLabel="About this offer"
        header={<OfferTicket offer={offer} now={now} />}
        side={
          <>
            {offer.money && offer.booked > 0 ? (
              <OfferMoneyPanel money={offer.money} booked={offer.booked} />
            ) : null}
            {details}
            {offer.openTo === "PICKED" && offer.picked ? (
              <OfferGuestsPanel guests={offer.picked} />
            ) : null}
          </>
        }
      >
        {offer.trips ? <OfferTripsPanel trips={offer.trips} works={works} now={now} /> : null}
      </GlassColumns>
    </GlassPage>
  );
}
