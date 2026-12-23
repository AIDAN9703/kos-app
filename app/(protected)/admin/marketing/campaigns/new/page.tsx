import type { Metadata } from "next";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { StartCampaign } from "@/features/marketing/components/suite/StartCampaign";
import {
  CAMPAIGNS_PATH,
  resultsWords,
  whenWords,
} from "@/features/marketing/components/suite/suite-words";
import { CANT_GO_IN_EMAIL } from "@/features/marketing/domain/campaign-offer";
import { campaignLabel } from "@/features/marketing/domain/campaign-words";
import { getCampaignOffers, getMarketingOverview } from "@/features/marketing/marketing.data";
import { daySchema } from "@/features/marketing/marketing.validation";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { Badge } from "@/shared/components/ui/badge";
import { teamToday } from "@/shared/domain/local-time";
import { localDayWords } from "@/shared/domain/when-words";
import { requirePage } from "@/shared/lib/utils/auth-utils";
import { oneParam } from "@/shared/lib/utils/page-errors";

export const metadata: Metadata = { title: "New campaign · Marketing · Admin" };

/**
 * Start a campaign. ?day= plans it for that day (the calendar's "Start one for this day"); one
 * that has passed is left out, and said so. ?offer= puts that offer in it ("Email this offer").
 */
export default async function NewCampaignPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePage(...ADMIN_PAGE_ACCESS.campaigns);
  const query = await searchParams;
  const [offers, { recent }] = await Promise.all([getCampaignOffers(), getMarketingOverview()]);
  const now = new Date();
  const picked = daySchema.safeParse(oneParam(query.day));
  const passed = picked.success && picked.data < teamToday(now);
  const day = picked.success && !passed ? picked.data : null;
  const asked = oneParam(query.offer);
  const offer = offers.find((o) => o.id === asked) ?? null;
  const forAnyone = offers.filter((o) => o.openTo === "ANYONE");
  // A copy keeps its own offer, so with one picked there's nothing to copy.
  const sent = offer
    ? []
    : recent.map((c) => ({
        id: c.id,
        label: campaignLabel(c),
        line: `Sent ${whenWords(c, now)}${c.results ? ` · ${resultsWords(c.results)}` : ""}`,
      }));
  return (
    <GlassPage>
      <GlassHeader
        back={CAMPAIGNS_PATH}
        title="What do you want to send?"
        meta={
          day || offer ? (
            <>
              {day ? <Badge>{`For ${localDayWords(day, now)}`}</Badge> : null}
              {offer ? <Badge tone="offer">{offer.code}</Badge> : null}
            </>
          ) : null
        }
      />
      <StartCampaign
        day={day}
        offerId={offer?.id ?? null}
        holidayOfferId={forAnyone.length === 1 ? forAnyone[0].id : null}
        sent={sent}
        problem={
          asked && !offer
            ? CANT_GO_IN_EMAIL
            : passed
              ? "That day has passed. Start it here, and pick a new day in the draft."
              : null
        }
      />
    </GlassPage>
  );
}
