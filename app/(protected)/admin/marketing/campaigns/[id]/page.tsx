import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { DraftCampaign } from "@/features/marketing/components/DraftCampaign";
import { SentCampaign } from "@/features/marketing/components/SentCampaign";
import { getCampaignEditor, getCampaignOffers } from "@/features/marketing/marketing.data";
import { getIdeaSms } from "@/features/marketing/studio.data";
import { GlassPage } from "@/shared/admin/components/glass";
import { can, requirePage } from "@/shared/lib/utils/auth-utils";
import { isUuid } from "@/shared/lib/utils/general-utils";
import { oneParam } from "@/shared/lib/utils/page-errors";

export const metadata: Metadata = { title: "Campaign · Marketing · Admin" };

/**
 * One campaign: a draft's sections, or what came of one that's scheduled or sent. The mailing
 * address is a setting, so a missing one can be typed in here only with settings:edit, the
 * permission updateMailingAddress checks. The draft is keyed by the campaign, so a copy opens in
 * a fresh page with its own saving. ?offer=, once, is the offer just made for the draft (Create
 * offer).
 */
export default async function CampaignPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePage(...ADMIN_PAGE_ACCESS.campaigns);
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [editor, offers, ideaSms] = await Promise.all([
    getCampaignEditor(id),
    getCampaignOffers(),
    getIdeaSms(id),
  ]);
  if (!editor) notFound();
  const { sentBy, bookings, textResults, pending, pendingRemovals, ...draft } = editor;
  const { testAddressesOnly, smsConnected, ...shown } = draft;
  const now = new Date();
  const myFirstName = session.user.name?.split(/\s+/)[0] || "there";
  return (
    <GlassPage>
      {editor.campaign.status === "DRAFT" ? (
        <DraftCampaign
          key={editor.campaign.id}
          {...shown}
          offers={offers}
          madeOfferId={oneParam((await searchParams).offer) ?? null}
          pending={pending}
          pendingRemovals={pendingRemovals}
          testAddressesOnly={testAddressesOnly}
          smsConnected={smsConnected}
          ideaSms={ideaSms}
          canEditAddress={can(session.user, { settings: ["edit"] })}
          myEmail={session.user.email}
          myFirstName={myFirstName}
          readAt={now}
        />
      ) : (
        <SentCampaign
          {...shown}
          sentBy={sentBy}
          bookings={bookings}
          textResults={textResults}
          myFirstName={myFirstName}
          now={now}
        />
      )}
    </GlassPage>
  );
}
