import { GlassPage, ListTitle } from "@/shared/admin/components/glass";
import { FleetGrid } from "@/features/owner-dashboard/components/FleetGrid";
import { NoBoatsYet } from "@/features/owner-dashboard/components/NoBoatsYet";
import { buildOwnerAnalytics } from "@/features/owner-dashboard/owner-analytics";
import { attentionItems } from "@/features/owner-dashboard/owner-insights";
import {
  getMyBoats,
  getMyCharters,
  requireOwnerPortal,
} from "@/features/owner-dashboard/owner.data";

export default async function OwnerBoatsPage() {
  await requireOwnerPortal();
  const [boats, charters] = await Promise.all([getMyBoats(), getMyCharters()]);
  const live = boats.filter((b) => b.active).length;
  const { byBoat } = buildOwnerAnalytics(charters, boats);

  return (
    <GlassPage compact>
      {/* The title with the round gold +, like the staff list pages. With no boats yet,
          the "No boats yet" panel has the same button: one is enough. */}
      <header className="mb-4 flex flex-col gap-1.5">
        <ListTitle
          title="My boats"
          add={
            boats.length > 0 ? { label: "List a boat", href: "/list-your-boat/start" } : undefined
          }
        />
        {boats.length > 0 ? (
          <p className="text-[13px] text-muted-foreground">
            {boats.length} {boats.length === 1 ? "boat" : "boats"} · {live} live on kosyachts.com
          </p>
        ) : null}
      </header>
      {boats.length === 0 ? (
        <NoBoatsYet />
      ) : (
        <FleetGrid boats={boats} performance={byBoat} flags={attentionItems(boats)} />
      )}
    </GlassPage>
  );
}
