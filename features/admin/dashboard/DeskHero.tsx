import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import type { DeskNumbers, TrendMonth } from "@/features/admin/dashboard.types";
import { GlassStat } from "@/shared/admin/components/glass";
import { formatCentsCompact } from "@/shared/lib/utils/money-utils";
import { plural } from "./format";

/** The fleet rafted up on dark water: room on the left for the number. */
const PHOTO = "/images/boats/aerial6.jpg";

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

/** A headline chip that opens where its number comes from. */
function StatLink({ href, label, value }: { href: string; label: string; value: ReactNode }) {
  return (
    <Link
      href={href}
      className="rounded-2xl outline-none transition-[filter] hover:brightness-125 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <GlassStat size="lg" label={label} value={value} className="h-full" />
    </Link>
  );
}

/** "$9,804 · 4 trips": the amount, with how many trips in small text beside it. */
function AmountOn({ cents, trips }: { cents: number; trips: number }) {
  return (
    <>
      {formatCentsCompact(cents)}
      {trips > 0 ? (
        <span className="ml-1.5 text-xs font-medium tracking-normal text-muted-foreground">
          · {plural(trips, "trip")}
        </span>
      ) : null}
    </>
  );
}

/**
 * The top of Today (PORTALS 9.1): this sail month's booked value (Reserved,
 * Confirmed and Completed trips) with its trend, over the fleet photo, and
 * four chips, each opening where it came from:
 * - KOS revenue this month (Money's Report comes in wave 5, so it opens nothing yet)
 * - To collect: guests' balances still owed → Money, To collect
 * - Waiting on owners: owner boats without their owner's OK → Needs you
 *   (the Trips board gets a Waiting-on filter in wave 2)
 * - Zelle to send: owner pay to send by hand → Money, To pay
 * No greeting and no New trip button: New trip is in the + menu.
 */
export function DeskHero({
  trend,
  numbers,
  waitingOnOwners,
  zelle,
}: {
  trend: TrendMonth[];
  numbers: DeskNumbers;
  /** Null when Needs you didn't load: the chip shows a dash. */
  waitingOnOwners: number | null;
  zelle: { cents: number; trips: number } | null;
}) {
  const name = monthName(numbers.month);

  return (
    <section aria-labelledby="desk-booked" className="glass-panel relative isolate overflow-hidden p-0">
      <div aria-hidden className="absolute inset-y-0 right-0 -z-10 w-full md:w-[60%]">
        <Image src={PHOTO} alt="" fill priority sizes="(min-width: 768px) 60vw, 100vw" className="object-cover object-[50%_55%]" />
        {/* Fade into the panel on the left and bottom so text sits on dark water. */}
        <div className="absolute inset-0 bg-linear-to-r from-background via-background/60 to-transparent" />
        <div className="absolute inset-0 bg-linear-to-t from-background/70 via-transparent to-transparent" />
      </div>
      <div className="absolute inset-0 -z-20 bg-background" />

      <div className="flex flex-col justify-end gap-7 p-5 md:min-h-[300px] md:p-9">
        <div>
          <h1 id="desk-booked" className="text-sm font-medium text-muted-foreground">
            Booked in {name}
          </h1>
          <div className="mt-2.5 flex flex-wrap items-end gap-x-7 gap-y-3">
            <p className="text-5xl font-semibold leading-none tracking-tight tabular-nums text-foreground md:text-6xl">
              {formatCentsCompact(numbers.bookedCents)}
            </p>
            <Spark values={trend.map((m) => m.bookedCents)} />
          </div>
        </div>

        {/* Fixed-width chips from the left; the photo keeps the right. 2×2 on phones. */}
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-[repeat(4,minmax(0,200px))]">
          <GlassStat size="lg" label={`KOS revenue, ${name}`} value={formatCentsCompact(numbers.kosRevenueCents)} />
          <StatLink
            href="/admin/money?tab=collect"
            label="To collect"
            value={<AmountOn cents={numbers.owed.dueCents} trips={numbers.owed.trips} />}
          />
          <StatLink href="/admin#needs-you" label="Waiting on owners" value={waitingOnOwners ?? "—"} />
          <StatLink
            href="/admin/money?tab=pay"
            label="Zelle to send"
            value={zelle ? <AmountOn cents={zelle.cents} trips={zelle.trips} /> : "—"}
          />
        </div>
      </div>
    </section>
  );
}
