import { notFound } from "next/navigation";
import { KOS_CONTACT_PHONE } from "@/features/messaging/templates/draft";
import { OwnerCharterPage } from "@/features/owner-dashboard/components/OwnerCharterPage";
import { charterPayoutWords, lastPayoutFor } from "@/features/owner-dashboard/payout-words";
import { getMyCharters, getMyCharterView, getMyOwnerView } from "@/features/owner-dashboard/owner.data";
import { getMyPayoutSetup, getMyPayouts } from "@/features/owner-payouts/owner-payouts.data";
import { BackButton } from "@/shared/admin/components/BackButton";
import { GlassPage } from "@/shared/admin/components/glass";
import { AccessDenied } from "@/shared/lib/errors";
import { requireOwner } from "@/shared/lib/utils/auth-utils";

/**
 * One charter in the owner portal (PORTALS 9.11): the shared charter page,
 * answering through the portal door. Another owner's charter is a 404.
 */
export default async function OwnerCharterRoute({ params }: { params: Promise<{ tripBoatId: string }> }) {
  const [, { tripBoatId }] = await Promise.all([requireOwner(), params]);
  const [owner, view] = await Promise.all([
    getMyOwnerView(),
    getMyCharterView(tripBoatId).catch((error: unknown) => {
      if (error instanceof AccessDenied && error.status === 404) notFound();
      throw error;
    }),
  ]);

  // The payout word for the Owner role, once the charter pays (8.7).
  let payout = null;
  let lastPayout = null;
  let deciding = false;
  if (owner.canSeeMoney) {
    const [charters, setup, payouts] = await Promise.all([
      getMyCharters({ boatId: view.boatId }),
      getMyPayoutSetup(),
      getMyPayouts(),
    ]);
    const charter = charters.find((c) => c.id === view.tripBoatId);
    lastPayout = lastPayoutFor(payouts.history, view.tripBoatId);
    if (charter && charter.status !== "REQUEST") {
      deciding = charter.payState === "DECIDING";
      payout = charterPayoutWords(
        charter,
        { method: setup.payoutMethod, bankLast4: setup.stripeBankLast4 },
        payouts.history,
        new Date()
      );
    }
  }

  return (
    <GlassPage backdrop={view.boatImage}>
      <div className="mx-auto mb-4 w-full max-w-3xl">
        <BackButton href="/owner/charters" />
      </div>
      <OwnerCharterPage
        view={view}
        frame={{ kind: "portal" }}
        payout={payout}
        lastPayout={lastPayout}
        deciding={deciding}
        kosPhone={KOS_CONTACT_PHONE}
      />
    </GlassPage>
  );
}
