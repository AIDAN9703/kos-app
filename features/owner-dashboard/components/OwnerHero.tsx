import Image from "next/image";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { GLASS_HERO_SIZES, GlassHero, GlassStat } from "@/shared/admin/components/glass";
import { formatBoatLocal } from "@/shared/lib/utils/date-helpers";
import type { OwnerCharter } from "../owner.types";

/** A stat that opens what it counts. */
const statLink =
  "rounded-2xl outline-none transition-[filter] hover:brightness-125 focus-visible:ring-2 focus-visible:ring-ring";

/**
 * The Overview's hero over the owner's boat photo (PORTALS 9.10), time first
 * with no money: the next charter, then two stats, charters in the next 90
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
    <GlassHero
      labelledBy="next-h"
      photo={
        <Image
          src={photo || "/images/boats/aerial6.jpg"}
          alt=""
          fill
          priority
          sizes={GLASS_HERO_SIZES}
          className="object-cover"
        />
      }
    >
      <div className="flex flex-col gap-6 p-5 md:p-8">
        <div className="flex flex-col gap-1.5">
          <h1 id="next-h" className="text-sm font-medium text-muted-foreground">
            Next charter
          </h1>
          {next ? (
            <Link
              href={`/owner/charters/${next.id}`}
              className="group flex flex-col gap-0.5 text-foreground"
            >
              <span className="text-4xl leading-tight font-semibold tracking-tight">
                {formatBoatLocal(next.startsAt, next.timezone, "EEE MMM d")}
              </span>
              <span className="text-lg font-semibold">
                {formatBoatLocal(next.startsAt, next.timezone, "h:mm a")} · {next.boatName}
                <ChevronRight
                  aria-hidden
                  className="ml-1 inline size-4 align-[-2px] transition-transform group-hover:translate-x-0.5"
                />
              </span>
            </Link>
          ) : (
            <p className="text-2xl font-semibold tracking-tight text-foreground">
              Your first charter will show here
            </p>
          )}
        </div>

        <div className="grid max-w-md grid-cols-2 gap-2.5">
          <Link href="/owner/charters" className={statLink}>
            <GlassStat
              size="lg"
              label="Charters, next 90 days"
              value={chartersNext90}
              className="h-full"
            />
          </Link>
          <a href="#outlook" className={statLink}>
            <GlassStat
              size="lg"
              label="Open weekend days, next 4 weeks"
              value={openWeekendDays}
              className="h-full"
            />
          </a>
        </div>
      </div>
    </GlassHero>
  );
}
