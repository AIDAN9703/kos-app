import type { Metadata } from "next";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { OfferForm } from "@/features/offers/components/admin/OfferForm";
import { copyDraft, newDraft } from "@/features/offers/components/admin/offer-form-state";
import { getOfferFormFacts, getOfferPage } from "@/features/offers/offers.data";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { teamToday } from "@/shared/domain/local-time";
import { requirePage } from "@/shared/lib/utils/auth-utils";
import { oneParam } from "@/shared/lib/utils/page-errors";

export const metadata: Metadata = { title: "New offer · Marketing · Admin" };

/**
 * Make an offer. ?from= starts from another one ("Copy into a new offer"): the same deal from
 * today, with a code of its own to give. One that isn't there any more starts a blank one.
 */
export default async function NewOfferPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePage(...ADMIN_PAGE_ACCESS.editOffer);
  const from = oneParam((await searchParams).from);
  const { serviceFeeBps } = await getOfferFormFacts();
  const copied = from ? await getOfferPage(from) : null;
  const now = new Date();
  const today = teamToday(now);
  return (
    <GlassPage>
      <GlassHeader back="/admin/marketing/offers" title="New offer" />
      <OfferForm
        key={copied?.id ?? "new"}
        start={copied ? copyDraft(copied, today) : newDraft(today)}
        serviceFeeBps={serviceFeeBps}
        now={now}
      />
    </GlassPage>
  );
}
