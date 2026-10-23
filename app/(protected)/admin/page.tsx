import type { TrendMonth } from "@/features/admin/dashboard.types";
import { ActivityLog } from "@/features/admin/dashboard/ActivityLog";
import { DeskCalendar } from "@/features/admin/dashboard/DeskCalendar";
import { DeskHero } from "@/features/admin/dashboard/DeskHero";
import { NeedsAttention } from "@/features/admin/dashboard/NeedsAttention";
import {
  getDeskNumbers,
  getNeedsAttention,
  getRecentActivity,
  getRevenueTrend,
} from "@/features/reports/reports.data";
import { getStaffCalendar } from "@/features/trips/calendar.data";
import { gridQueryRange, weekGridDays } from "@/features/trips/components/calendar/calendar-days";
import { GlassPage } from "@/shared/admin/components/glass";
import { REGION_IDS, type RegionId } from "@/shared/domain/values";
import { getSession } from "@/shared/lib/utils/auth-utils";

export const dynamic = "force-dynamic";

/** Each block rises in on load, one after another. */
const rise = "animate-in fade-in-0 slide-in-from-bottom-2 fill-mode-both duration-500";

function regionFrom(raw: string | string[] | undefined): RegionId | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return (REGION_IDS as readonly string[]).includes(value ?? "") ? (value as RegionId) : null;
}

/** The trend per month, every region on the desk added together, oldest first. */
function byMonth(rows: Awaited<ReturnType<typeof getRevenueTrend>>): TrendMonth[] {
  const months = new Map<string, TrendMonth>();
  for (const r of rows) {
    const m = months.get(r.month) ?? { month: r.month, bookedCents: 0, revenueCents: 0, trips: 0 };
    m.bookedCents += r.bookedCents;
    m.revenueCents += r.revenueCents;
    m.trips += r.trips;
    months.set(r.month, m);
  }
  return [...months.values()].sort((a, b) => (a.month < b.month ? -1 : 1));
}

/**
 * The desk: greeting, the region filter and the headline numbers over the
 * fleet photo; below, this week and next as a calendar and what needs a
 * person on the left, with money activity running the full height on the
 * right. Booked means Reserved, Confirmed and Completed trips, by the month
 * they sail.
 */
export default async function AdminDashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const regionId = regionFrom((await searchParams).region);
  const now = new Date();
  const days = weekGridDays(now, 2);
  const range = gridQueryRange(days);
  const [session, numbers, trend, attention, calendar, activity] = await Promise.all([
    getSession(),
    getDeskNumbers({ regionId }),
    getRevenueTrend({ months: 12, regionId }),
    getNeedsAttention(),
    getStaffCalendar({ from: range.from, to: range.to, regionId }),
    getRecentActivity({ limit: 60 }),
  ]);
  const firstName = session?.user?.name?.split(/\s+/)[0] ?? null;
  // The region narrows the numbers, the trend and the calendar; these two lists stay company-wide.
  const everyRegion = regionId ? "All regions" : undefined;

  return (
    <GlassPage compact>
      <div className="flex w-full flex-col gap-5 pb-10">
        <div className={rise}>
          <DeskHero firstName={firstName} trend={byMonth(trend)} numbers={numbers} regionId={regionId} />
        </div>

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="flex min-w-0 flex-col gap-5">
            <div className={`${rise} delay-100`}>
              <DeskCalendar days={days} data={calendar} />
            </div>
            <div className={`${rise} delay-200`}>
              <NeedsAttention items={attention} now={now} note={everyRegion} />
            </div>
          </div>

          {/* Pinned to the left column's height on wide screens, scrolling inside. */}
          <div className={`${rise} relative min-h-[420px] delay-150`}>
            <ActivityLog items={activity} now={now} note={everyRegion} className="xl:absolute xl:inset-0" />
          </div>
        </div>
      </div>
    </GlassPage>
  );
}
