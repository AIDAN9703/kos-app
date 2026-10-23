import Image from "next/image";
import Link from "next/link";
import { Plus } from "lucide-react";
import type { DeskNumbers, TrendMonth } from "@/features/admin/dashboard.types";
import { REGION_IDS, type RegionId } from "@/shared/domain/values";
import { GlassStat } from "@/shared/admin/components/glass";
import { SegmentedNav } from "@/shared/admin/filters";
import { Button } from "@/shared/components/ui/button";
import { formatCentsCompact } from "@/shared/lib/utils/money-utils";
import { plural } from "./format";

/** The fleet rafted up on dark water: room on the left for the greeting. */
const PHOTO = "/images/boats/aerial6.jpg";

const REGION_LABELS: Record<RegionId, string> = {
  miami: "Miami",
  chicago: "Chicago",
  connecticut: "Connecticut",
  greece: "Greece",
};

/** "2026-10" → "October". */
function monthName(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });
}

/** Booked value by month, as a glowing gold line with a soft fill under it. */
function Spark({ values }: { values: number[] }) {
  const max = Math.max(...values, 1);
  const pts = values.map((v, i) => [(i / Math.max(values.length - 1, 1)) * 100, 46 - (v / max) * 40] as const);
  const line = pts.map(([x, y]) => `${x},${y}`).join(" ");
  const [lastX, lastY] = pts[pts.length - 1] ?? [100, 46];
  return (
    <svg viewBox="0 0 100 50" preserveAspectRatio="none" aria-hidden className="h-14 w-44 overflow-visible">
      <defs>
        <linearGradient id="desk-spark-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.35" />
          <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,50 ${line} 100,50`} fill="url(#desk-spark-fill)" />
      <polyline
        points={line}
        fill="none"
        stroke="var(--primary)"
        strokeWidth="2"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        style={{ filter: "drop-shadow(0 0 6px var(--primary))" }}
      />
      <circle cx={lastX} cy={lastY} r="3" fill="var(--primary)" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/**
 * The top of the desk: greeting, the region pills and New trip; this sail
 * month's booked value (Reserved, Confirmed and Completed trips) with its
 * trend; and the other headline numbers as frosted chips, over the fleet
 * photo. The region filter narrows these numbers, the trend and the
 * calendar below; Needs attention and Activity stay company-wide and say
 * "All regions" while a region is picked.
 */
export function DeskHero({
  firstName,
  trend,
  numbers,
  regionId,
}: {
  firstName: string | null;
  trend: TrendMonth[];
  numbers: DeskNumbers;
  regionId: RegionId | null;
}) {
  const name = monthName(numbers.month);
  const regionLinks = [
    { href: "/admin", label: "All regions" },
    ...REGION_IDS.map((r) => ({ href: `/admin?region=${r}`, label: REGION_LABELS[r] })),
  ];

  return (
    <section className="glass-panel relative isolate overflow-hidden p-0">
      <div aria-hidden className="absolute inset-y-0 right-0 -z-10 w-full md:w-[60%]">
        <Image src={PHOTO} alt="" fill priority sizes="(min-width: 768px) 60vw, 100vw" className="object-cover object-[50%_55%]" />
        {/* Fade into the panel on the left and bottom so text sits on dark water. */}
        <div className="absolute inset-0 bg-linear-to-r from-background via-background/60 to-transparent" />
        <div className="absolute inset-0 bg-linear-to-t from-background/70 via-transparent to-transparent" />
      </div>
      <div className="absolute inset-0 -z-20 bg-background" />

      <div className="flex flex-col gap-8 p-6 md:p-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-3xl font-semibold tracking-tight text-foreground md:text-4xl">
            Welcome back{firstName ? `, ${firstName}` : ""} 👋
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedNav
              label="Region"
              size="sm"
              links={regionLinks}
              activeHref={regionId ? `/admin?region=${regionId}` : "/admin"}
              className="max-w-full overflow-x-auto"
            />
            <Button
              asChild
              className="h-10 gap-1.5 rounded-full px-5 text-sm font-semibold shadow-[0_8px_30px_-8px_var(--primary)]"
            >
              <Link href="/admin/trips/new">
                <Plus className="size-4" />
                New trip
              </Link>
            </Button>
          </div>
        </div>

        <div>
          <p className="text-sm text-muted-foreground">Booked in {name}</p>
          <div className="mt-2 flex flex-wrap items-end gap-x-6 gap-y-3">
            <p className="text-5xl font-semibold leading-none tracking-tight tabular-nums text-foreground md:text-6xl">
              {formatCentsCompact(numbers.bookedCents)}
            </p>
            <Spark values={trend.map((m) => m.bookedCents)} />
          </div>
        </div>

        {/* Fixed-width chips from the left; the photo keeps the right. */}
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-[repeat(4,minmax(0,200px))]">
          <GlassStat size="lg" label={`KOS revenue, ${name}`} value={formatCentsCompact(numbers.kosRevenueCents)} />
          <GlassStat
            size="lg"
            label="Outstanding balances"
            value={
              <>
                <span className={numbers.owed.dueCents > 0 ? "text-destructive" : undefined}>
                  {formatCentsCompact(numbers.owed.dueCents)}
                </span>
                <span className="ml-1.5 text-xs font-medium text-muted-foreground">
                  {plural(numbers.owed.trips, "trip")}
                </span>
              </>
            }
          />
          <GlassStat size="lg" label="Total users" value={numbers.totalUsers.toLocaleString()} />
          <GlassStat size="lg" label="Total boats" value={numbers.totalBoats.toLocaleString()} />
        </div>
      </div>
    </section>
  );
}
