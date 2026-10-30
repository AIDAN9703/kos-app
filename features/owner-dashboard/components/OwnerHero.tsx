import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { GLASS_HERO_SIZES } from "@/shared/admin/components/glass";
import { cn } from "@/shared/lib/utils/general-utils";
import { ownerDay, tripTimeRange } from "../owner-presentation";
import type { OwnerCharter } from "../owner.types";

/**
 * The Overview's hero (PORTALS 9.10), time first with no money: the next
 * charter, then charters in the next 90 days and the weekend days still open
 * in the next four weeks. A navy feature card like /profile's KOS Points
 * card (the crest watermarked, a gold small-caps label, a big white date,
 * gold figures) with the boat's photo framed beside the words, or across
 * the top on a narrow card. With nothing ahead it names the last charter,
 * and only an owner with none at all reads "Your first charter".
 */
export function OwnerHero({
  photo,
  next,
  last,
  chartersNext90,
  openWeekendDays,
  now,
}: {
  photo: string | null;
  next: OwnerCharter | null;
  /** The most recent charter that sailed, for when nothing is ahead. */
  last: OwnerCharter | null;
  chartersNext90: number;
  openWeekendDays: number;
  now: Date;
}) {
  return (
    <section
      aria-labelledby="next-h"
      className="@container/hero relative isolate overflow-hidden rounded-panel bg-primary text-primary-foreground [box-shadow:var(--glass-shadow)]"
    >
      <div className="flex flex-col @2xl/hero:grid @2xl/hero:grid-cols-[minmax(0,1fr)_42%]">
        {/* Framed, not faded: inset 8px with the card's radius less the inset, so the corners run parallel. */}
        <div
          aria-hidden
          className="relative m-2 mb-0 h-40 overflow-hidden rounded-[calc(var(--panel-radius)_-_0.5rem)] @2xl/hero:order-last @2xl/hero:mb-2 @2xl/hero:ml-0 @2xl/hero:h-auto @2xl/hero:min-h-64"
        >
          <Image
            src={photo || "/images/boats/aerial6.jpg"}
            alt=""
            fill
            priority
            sizes={GLASS_HERO_SIZES}
            className="object-cover"
          />
        </div>

        <div className="relative flex min-w-0 flex-col justify-between gap-6 p-5 md:p-7">
          {/* The crest, off-centre and cropped, barely there. */}
          <Image
            src="/icons/transparent-white-newer-logo.png"
            alt=""
            width={260}
            height={260}
            aria-hidden
            className="pointer-events-none absolute -top-12 -right-16 -z-10 w-60 opacity-[0.07]"
          />

          <div className="flex flex-col gap-2">
            <h2
              id="next-h"
              className="text-[13px] font-semibold tracking-[0.16em] text-gold-glow [font-variant-caps:all-small-caps]"
            >
              Next charter
            </h2>
            {next ? (
              <Link
                href={`/owner/charters/${next.id}`}
                className="group flex flex-col gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-gold-glow"
              >
                <span className="text-4xl leading-tight font-bold tracking-tight sm:text-5xl">
                  {ownerDay(next.startsAt, next.timezone, now)}
                </span>
                <span className="text-[15px] font-medium text-primary-foreground/80">
                  {tripTimeRange(next)} · {next.boatName}
                  <ChevronRight
                    aria-hidden
                    className="ml-1 inline size-4 align-[-3px] transition-transform group-hover:translate-x-0.5"
                  />
                </span>
              </Link>
            ) : last ? (
              <div className="flex flex-col gap-1">
                <p className="text-3xl leading-tight font-bold tracking-tight text-balance sm:text-4xl">
                  No charters coming up
                </p>
                <Link
                  href={`/owner/charters/${last.id}`}
                  className="group text-[15px] font-medium text-pretty text-primary-foreground/80 underline-offset-4 outline-none hover:text-primary-foreground focus-visible:underline"
                >
                  Last: {ownerDay(last.startsAt, last.timezone, now)} · {last.boatName}
                  <ChevronRight
                    aria-hidden
                    className="ml-1 inline size-4 align-[-3px] transition-transform group-hover:translate-x-0.5"
                  />
                </Link>
              </div>
            ) : (
              <p className="text-3xl leading-tight font-bold tracking-tight text-balance sm:text-4xl">
                Your first charter will show here
              </p>
            )}
          </div>

          {/* Two figures in gold, split by a hairline; each opens what it counts. */}
          <div className="grid max-w-md grid-cols-2 divide-x divide-primary-foreground/15 border-t border-primary-foreground/15 pt-4">
            <HeroFigure
              href="/owner/charters?view=upcoming"
              value={chartersNext90}
              className="pr-4"
            >
              {chartersNext90 === 1 ? "Charter" : "Charters"} in the next 90 days
            </HeroFigure>
            <HeroFigure href="#outlook" value={openWeekendDays} className="pl-4">
              Weekend {openWeekendDays === 1 ? "day" : "days"} open in the next 4 weeks
            </HeroFigure>
          </div>
        </div>
      </div>
    </section>
  );
}

/** One gold figure on the navy card, the whole of it a link to what it counts ("3 charters in…"). */
function HeroFigure({
  href,
  value,
  children,
  className,
}: {
  href: string;
  value: number;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <Link
        href={href}
        className="-m-2 flex h-full flex-col gap-0.5 rounded-xl p-2 transition-colors outline-none hover:bg-primary-foreground/10 focus-visible:ring-2 focus-visible:ring-gold-glow"
      >
        <span className="text-3xl font-bold tracking-tight text-gold-glow tabular-nums">
          {value}
        </span>
        <span className="text-[13px] leading-snug text-primary-foreground/70">{children}</span>
      </Link>
    </div>
  );
}
