import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { categoryLabel } from "@/features/boats/boat-presentation";
import { cn } from "@/shared/lib/utils/general-utils";
import {
  BOAT_FALLBACK_IMAGE,
  listingChip,
  ownerBoatHref,
  ownerDay,
  type ChipTone,
} from "../owner-presentation";
import type { AttentionItem } from "../owner-insights";
import type { BoatPerformance, OwnerBoat } from "../owner.types";

const CHIP_TONES: Record<ChipTone, string> = {
  success: "bg-success-soft/90 text-success ring-success/30",
  warning: "bg-warning-soft/90 text-warning ring-warning/30",
  info: "bg-info-soft/90 text-info ring-info/30",
  muted: "bg-background/70 text-foreground/80 ring-glass-border",
  destructive: "bg-destructive-soft/90 text-destructive ring-destructive/30",
};

/** A chip over a photo: the same shape as ToneChip, a little denser and blurred so it reads on any picture. */
function PhotoChip({
  tone,
  className,
  children,
}: {
  tone: ChipTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-xs font-semibold whitespace-nowrap ring-1 ring-inset backdrop-blur-md",
        CHIP_TONES[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

/** The listing chip over a boat photo (Live, Draft, With KOS…). */
export function StatusChip({ boat, className }: { boat: OwnerBoat; className?: string }) {
  const chip = listingChip(boat);
  return (
    <PhotoChip tone={chip.tone} className={className}>
      {chip.label}
    </PhotoChip>
  );
}

/**
 * The owner's boats as the website's boat cards (the Featured Fleet): the
 * photo with only its listing chip on it, the name and a muted "Yacht ·
 * 55 ft · Up to 12 guests" under it, then this year's charters and hours and the
 * next charter under a hairline, and any flags. No money: that lives on
 * Earnings (PORTALS 4.1).
 */
export function FleetGrid({
  boats,
  performance,
  flags,
  now = new Date(),
}: {
  boats: OwnerBoat[];
  performance: BoatPerformance[];
  /** Attention items, for a per-boat flag count. */
  flags: AttentionItem[];
  now?: Date;
}) {
  const byId = new Map(performance.map((p) => [p.boatId, p]));

  return (
    <ul className="grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
      {boats.map((boat) => {
        const perf = byId.get(boat.id);
        const flagged = flags.filter((f) => f.id.startsWith(`${boat.id}:`));
        return (
          <li key={boat.id}>
            <Link
              href={ownerBoatHref(boat)}
              className="group flex flex-col gap-3.5 rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background"
            >
              <div className="relative aspect-[3/2] overflow-hidden rounded-2xl bg-glass-strong [box-shadow:var(--glass-shadow)]">
                <Image
                  src={boat.mainImage || BOAT_FALLBACK_IMAGE}
                  alt=""
                  fill
                  className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                  sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 380px"
                />
                <StatusChip boat={boat} className="absolute top-3 left-3" />
              </div>
              <div className="flex flex-col gap-0.5">
                {/* Boat names run long: two lines before it cuts off. */}
                <h3 className="line-clamp-2 text-lg leading-snug font-semibold text-foreground underline-offset-4 group-hover:underline">
                  {boat.name}
                </h3>
                <p className="truncate text-sm text-muted-foreground">
                  {[
                    categoryLabel(boat.category),
                    `${boat.lengthFt} ft`,
                    `Up to ${boat.capacity} guests`,
                  ].join(" · ")}
                </p>
                {flagged.length > 0 ? (
                  <p className="text-[13px] font-medium text-warning">
                    {flagged.length === 1 ? "1 thing to fix" : `${flagged.length} things to fix`}
                  </p>
                ) : null}
              </div>
              <dl className="grid grid-cols-3 gap-3 border-t border-glass-border pt-3 text-sm">
                <div>
                  <dt className="text-xs leading-snug text-muted-foreground">Charters this year</dt>
                  <dd className="font-semibold text-foreground tabular-nums">
                    {perf?.charters ?? 0}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs leading-snug text-muted-foreground">Hours this year</dt>
                  <dd className="font-semibold text-foreground tabular-nums">{perf?.hours ?? 0}</dd>
                </div>
                <div>
                  <dt className="text-xs leading-snug text-muted-foreground">Next charter</dt>
                  <dd className="font-semibold text-foreground">
                    {perf?.nextCharter
                      ? ownerDay(perf.nextCharter.startsAt, perf.nextCharter.timezone, now)
                      : "None"}
                  </dd>
                </div>
              </dl>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
