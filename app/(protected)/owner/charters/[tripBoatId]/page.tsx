import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { KOS_CONTACT_PHONE } from "@/features/messaging/templates/draft";
import { OwnerCharterPage } from "@/features/owner-dashboard/components/OwnerCharterPage";
import { ownerDay } from "@/features/owner-dashboard/owner-presentation";
import { charterPayoutWords, lastPayoutFor } from "@/features/owner-dashboard/payout-words";
import {
  getMyCharters,
  getMyCharterView,
  getMyOwnerView,
  requireOwnerPortal,
} from "@/features/owner-dashboard/owner.data";
import { getMyPayoutSetup, getMyPayouts } from "@/features/owner-payouts/owner-payouts.data";
import { GlassPage } from "@/shared/admin/components/glass";
import { AccessDenied } from "@/shared/lib/errors";

/** "Wed, Oct 28 · KOS-1005 · Owner portal": the same read as the page (cached). */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ tripBoatId: string }>;
}): Promise<Metadata> {
  const { tripBoatId } = await params;
  const view = await getMyCharterView(tripBoatId).catch(() => null);
  return {
    title: view
      ? `${ownerDay(view.startsAt, view.timezone, new Date())} · ${view.tripRef} · Owner portal`
      : "Charter · Owner portal",
  };
}

/**
 * One charter in the owner portal (PORTALS 9.11): the shared charter page,
 * answering through the portal door. Another owner's charter is a 404.
 */
export default async function OwnerCharterRoute({
  params,
}: {
  params: Promise<{ tripBoatId: string }>;
}) {
  const [, { tripBoatId }] = await Promise.all([requireOwnerPortal(), params]);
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
    <GlassPage width="site">
      <OwnerCharterPage
        view={view}
        frame={{ kind: "portal", readOnly: owner.viewOnly }}
        payout={payout}
        lastPayout={lastPayout}
        deciding={deciding}
        kosPhone={KOS_CONTACT_PHONE}
      />
    </GlassPage>
  );
}
