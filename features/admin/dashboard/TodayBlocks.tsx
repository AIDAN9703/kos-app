import type { TrendMonth } from "@/features/admin/dashboard.types";
import { getCrewOptions } from "@/features/profiles/profiles.data";
import { waitingOnOwners, zelleToSend } from "@/features/reports/domain/needs-you";
import { getNeedsYou } from "@/features/reports/needs-you.data";
import { getDeskNumbers, getRevenueTrend } from "@/features/reports/reports.data";
import { getNextSevenDays, getRecentMoney } from "@/features/reports/today.data";
import { DeskHero } from "./DeskHero";
import { NeedsYou } from "./NeedsYou";
import { NextSevenDays } from "./NextSevenDays";
import { RecentMoney } from "./RecentMoney";

/**
 * Today's blocks, each reading its own doors so it loads, and fails, on its
 * own (the page wraps each in Suspense and a BlockBoundary). The doors read
 * once per request, so blocks that share a read (Needs you feeds the hero's
 * Waiting on owners and Zelle to send) don't repeat it.
 */

/** The trend per month, every region added together, oldest first. */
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

export async function HeroBlock() {
  const [numbers, trend, needs] = await Promise.all([
    getDeskNumbers({}),
    getRevenueTrend({ months: 12 }),
    // Two chips count Needs you; if it fails, they show a dash and the hero still shows.
    getNeedsYou().catch(() => null),
  ]);
  return (
    <DeskHero
      numbers={numbers}
      trend={byMonth(trend)}
      waitingOnOwners={needs ? waitingOnOwners(needs.rows) : null}
      zelle={needs ? zelleToSend(needs.rows) : null}
    />
  );
}

export async function NeedsYouBlock() {
  const [needs, week, crew] = await Promise.all([
    getNeedsYou(),
    // The empty state's "Next departure" and the captain picker are extras: Needs you shows without them.
    getNextSevenDays().catch(() => null),
    getCrewOptions().catch(() => ({ captains: [], crew: [] })),
  ]);
  return (
    <NeedsYou
      initial={needs}
      captains={crew.captains}
      nextDeparture={week?.nextDeparture ?? null}
    />
  );
}

export async function NextSevenDaysBlock() {
  return <NextSevenDays data={await getNextSevenDays()} />;
}

export async function RecentMoneyBlock({ className }: { className?: string }) {
  return <RecentMoney lines={await getRecentMoney()} className={className} />;
}
