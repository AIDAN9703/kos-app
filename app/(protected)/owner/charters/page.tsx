import { requireOwner } from "@/shared/lib/utils/auth-utils";
import { GlassHeader, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedNav } from "@/shared/admin/filters/SegmentedPills";
import { CharterList } from "@/features/owner-dashboard/components/CharterList";
import { RequestCard } from "@/features/owner-dashboard/components/RequestCard";
import { splitCharters } from "@/features/owner-dashboard/owner-analytics";
import { waitingOnYou } from "@/features/owner-dashboard/owner-charter-page";
import { getMyCharters, getMyOwnerView, getMyRequests } from "@/features/owner-dashboard/owner.data";

const VIEWS = [
  { key: "requests", label: "Requests", empty: "No requests right now. KOS asks you here before booking your boat." },
  { key: "upcoming", label: "Upcoming", empty: "Nothing booked on your boats right now." },
  { key: "past", label: "Past", empty: "No completed charters yet." },
  { key: "cancelled", label: "Cancelled", empty: "No cancelled charters." },
] as const;

type View = (typeof VIEWS)[number]["key"];

const hrefFor = (key: View) => (key === "upcoming" ? "/owner/charters" : `/owner/charters?view=${key}`);

/** Charters (PORTALS 4.1): Requests · Upcoming · Past · Cancelled. Every row opens its charter page. */
export default async function OwnerChartersPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const [, params, owner, charters, requests] = await Promise.all([
    requireOwner(),
    searchParams,
    getMyOwnerView(),
    getMyCharters(),
    getMyRequests(),
  ]);
  const now = new Date();
  const groups = splitCharters(charters, now);
  const waiting = waitingOnYou(requests);
  const waitingIds = new Set(waiting.map((r) => r.tripBoatId));
  // Requests: the asks still to answer as cards, then the ones answered and not booked yet.
  const answered = groups.requests.filter((c) => !waitingIds.has(c.id));
  const counts: Record<View, number> = {
    requests: waiting.length + answered.length,
    upcoming: groups.upcoming.length,
    past: groups.past.length,
    cancelled: groups.cancelled.length,
  };
  const view: View = VIEWS.some((v) => v.key === params.view) ? (params.view as View) : "upcoming";
  const current = VIEWS.find((v) => v.key === view)!;

  return (
    <GlassPage>
      <GlassHeader
        title="Charters"
        actions={
          <SegmentedNav
            label="Show"
            activeHref={hrefFor(view)}
            links={VIEWS.map((v) => ({ href: hrefFor(v.key), label: `${v.label} · ${counts[v.key]}` }))}
          />
        }
      />
      {view === "requests" ? (
        <div className="flex max-w-3xl flex-col gap-4">
          {waiting.map((r) => (
            <RequestCard key={r.tripBoatId} view={r} now={now} />
          ))}
          {answered.length > 0 || waiting.length === 0 ? (
            <GlassPanel className="p-0">
              <CharterList charters={answered} empty={current.empty} showMoney={owner.canSeeMoney} />
            </GlassPanel>
          ) : null}
        </div>
      ) : (
        <GlassPanel className="p-0">
          <CharterList charters={groups[view]} empty={current.empty} showMoney={owner.canSeeMoney} />
        </GlassPanel>
      )}
    </GlassPage>
  );
}
