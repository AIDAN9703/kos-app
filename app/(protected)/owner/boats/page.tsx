import type { Metadata } from "next";
import { GlassPage, ListTitle } from "@/shared/admin/components/glass";
import { FleetGrid } from "@/features/owner-dashboard/components/FleetGrid";
import { NoBoatsYet } from "@/features/owner-dashboard/components/NoBoatsYet";
import { buildOwnerAnalytics } from "@/features/owner-dashboard/owner-analytics";
import { attentionItems } from "@/features/owner-dashboard/owner-insights";
import {
  getMyBoats,
  getMyCharters,
  getMyOwnerView,
  requireOwnerPortal,
} from "@/features/owner-dashboard/owner.data";

export const metadata: Metadata = { title: "My boats · Owner portal" };

/** My boats (PORTALS 4.1): every boat as a site boat card, each opening its page. */
export default async function OwnerBoatsPage() {
  await requireOwnerPortal();
  const [view, boats, charters] = await Promise.all([
    getMyOwnerView(),
    getMyBoats(),
    getMyCharters(),
  ]);
  const now = new Date();
  const live = boats.filter((b) => b.active).length;
  const { byBoat } = buildOwnerAnalytics(charters, boats, now);

  return (
    <GlassPage width="site">
      {/* The title with the round + (the theme's primary), like the staff list pages. With no
          boats yet, the "No boats yet" panel has the same step: one is enough. An admin's
          read-only "Open as owner" gets no +: listing a boat is a write. */}
      <header className="mb-5 flex flex-col gap-1.5">
        <ListTitle
          title="My boats"
          add={
            boats.length > 0 && !view.viewOnly
              ? { label: "List a boat", href: "/list-your-boat/start" }
              : undefined
          }
        />
        {boats.length > 0 ? (
          <p className="text-[13px] text-muted-foreground">
            {boats.length} {boats.length === 1 ? "boat" : "boats"} · {live} live on kosyachts.com
          </p>
        ) : null}
      </header>
      {boats.length === 0 ? (
        <NoBoatsYet readOnly={view.viewOnly} />
      ) : (
        <FleetGrid
          boats={boats}
          performance={byBoat}
          flags={attentionItems(boats, now)}
          now={now}
        />
      )}
    </GlassPage>
  );
}
