import Image from "next/image";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { formatBoatLocal } from "@/shared/lib/utils/date-helpers";
import type { OwnerCharter } from "../owner.types";

/**
 * The Overview's hero over the owner's boat photo (PORTALS 9.10), time first
 * with no money: the next charter, then two chips, charters in the next 90
 * days and the weekend days still open in the next four weeks.
 */
export function OwnerHero({
  photo,
  next,
  chartersNext90,
  openWeekendDays,
}: {
  photo: string | null;
  next: OwnerCharter | null;
  chartersNext90: number;
  openWeekendDays: number;
}) {
  return (
    <section className="glass-panel relative isolate flex flex-col gap-5 overflow-hidden p-6 md:p-8" aria-labelledby="next-h">
      <div aria-hidden className="absolute inset-y-0 right-0 -z-10 w-full md:w-[62%]">
        <Image
          src={photo || "/images/boats/aerial6.jpg"}
          alt=""
          fill
          priority
          sizes="(min-width: 768px) 62vw, 100vw"
          className="object-cover object-center"
        />
        <div className="absolute inset-0 bg-linear-to-r from-background via-background/65 to-transparent" />
        <div className="absolute inset-0 bg-linear-to-t from-background/75 via-transparent to-transparent" />
        <div className="absolute inset-0 bg-background/45 md:hidden" />
      </div>
      <div className="absolute inset-0 -z-20 bg-background" />

      <div className="flex flex-col gap-1.5">
        <h1 id="next-h" className="text-sm font-medium text-muted-foreground">
          Next charter
        </h1>
        {next ? (
          <Link href={`/owner/charters/${next.id}`} className="group flex flex-col gap-0.5 text-foreground">
            <span className="text-4xl leading-tight font-semibold tracking-tight">
              {formatBoatLocal(next.startsAt, next.timezone, "EEE MMM d")}
            </span>
            <span className="inline-flex items-center gap-1.5 text-lg font-semibold">
              {formatBoatLocal(next.startsAt, next.timezone, "h:mm a")} · {next.boatName}
              <ChevronRight aria-hidden className="size-4 transition-transform group-hover:translate-x-0.5" />
            </span>
          </Link>
        ) : (
          <p className="text-2xl font-semibold tracking-tight text-foreground">Your first charter will show here</p>
        )}
      </div>

      <div className="grid max-w-md grid-cols-2 gap-2.5">
        <Link
          href="/owner/charters"
          className="flex flex-col gap-1 rounded-2xl border border-glass-border bg-glass-strong px-4 py-3 backdrop-blur-md transition-[filter] hover:brightness-125"
        >
          <span className="text-xs text-muted-foreground">Charters, next 90 days</span>
          <span className="text-2xl font-semibold text-foreground tabular-nums">{chartersNext90}</span>
        </Link>
        <a
          href="#outlook"
          className="flex flex-col gap-1 rounded-2xl border border-glass-border bg-glass-strong px-4 py-3 backdrop-blur-md transition-[filter] hover:brightness-125"
        >
          <span className="text-xs text-muted-foreground">Open weekend days, next 4 weeks</span>
          <span className="text-2xl font-semibold text-foreground tabular-nums">{openWeekendDays}</span>
        </a>
      </div>
    </section>
  );
}
