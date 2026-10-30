import type { Metadata } from "next";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassHeader, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedNav } from "@/shared/admin/filters/SegmentedPills";
import { CharterList } from "@/features/owner-dashboard/components/CharterList";
import { RequestCard } from "@/features/owner-dashboard/components/RequestCard";
import { splitCharters } from "@/features/owner-dashboard/owner-analytics";
import { waitingOnYou } from "@/features/owner-dashboard/owner-charter-page";
import {
  getMyCharters,
  getMyOwnerView,
  getMyRequests,
  requireOwnerPortal,
} from "@/features/owner-dashboard/owner.data";

export const metadata: Metadata = { title: "Charters · Owner portal" };

const VIEWS = [
  {
    key: "requests",
    label: "Requests",
    emptyTitle: "No requests",
    empty: "KOS asks you here before booking your boat.",
  },
  {
    key: "upcoming",
    label: "Upcoming",
    emptyTitle: "Nothing booked ahead",
    empty: "Booked charters on your boats show here.",
  },
  {
    key: "past",
    label: "Past",
    emptyTitle: "No past charters",
    empty: "Charters show here once they've sailed.",
  },
  {
    key: "cancelled",
    label: "Cancelled",
    emptyTitle: "No cancelled charters",
    empty: "Cancelled charters on your boats show here.",
  },
] as const;

type View = (typeof VIEWS)[number]["key"];

const hrefFor = (key: View) => `/owner/charters?view=${key}`;

/**
 * Charters (PORTALS 4.1): Requests · Upcoming · Past · Cancelled, each with
 * its count. Opens on the first tab with something in it (Requests while
 * any wait on them), so the first thing an owner sees isn't an empty box.
 * Every row opens its charter page.
 */
export default async function OwnerChartersPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const [, params, owner, charters, requests] = await Promise.all([
    requireOwnerPortal(),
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
  const asked = VIEWS.find((v) => v.key === params.view)?.key;
  const view: View =
    asked ??
    (waiting.length > 0
      ? "requests"
      : (VIEWS.find((v) => v.key !== "requests" && counts[v.key] > 0)?.key ?? "upcoming"));
  const current = VIEWS.find((v) => v.key === view)!;
  const rows = view === "requests" ? answered : groups[view];

  return (
    <GlassPage width="site">
      <GlassHeader title="Charters" />
      <div className="flex flex-col gap-5">
        {/* The pills under the title, like the staff list pages. A big count can still
            outgrow a phone: then they scroll and fade in their own track, not the page. */}
        <SegmentedNav
          label="Show"
          activeHref={hrefFor(view)}
          links={VIEWS.map((v) => ({
            href: hrefFor(v.key),
            label: v.label,
            // No count on an empty tab.
            count: counts[v.key] > 0 ? counts[v.key] : undefined,
          }))}
          // On a phone the pills share the row, like the portal's tabs, so all four fit.
          fill
        />

        {view === "requests"
          ? waiting.map((r) => (
              <RequestCard key={r.tripBoatId} view={r} now={now} readOnly={owner.viewOnly} />
            ))
          : null}
        {rows.length > 0 ? (
          <GlassPanel flush>
            <CharterList charters={rows} showMoney={owner.canSeeMoney} now={now} />
          </GlassPanel>
        ) : view !== "requests" || waiting.length === 0 ? (
          <EmptyState title={current.emptyTitle}>{current.empty}</EmptyState>
        ) : null}
      </div>
    </GlassPage>
  );
}
