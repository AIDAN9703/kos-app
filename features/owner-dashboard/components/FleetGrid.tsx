import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatBoatLocal } from "@/shared/lib/utils/date-helpers";
import {
  BOAT_FALLBACK_IMAGE,
  categoryLabel,
  listingChip,
  ownerBoatHref,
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

/** The status chip over a boat photo, in the glass palette. */
export function StatusChip({ boat, className }: { boat: OwnerBoat; className?: string }) {
  const chip = listingChip(boat);
  return (
    <PhotoChip tone={chip.tone} className={className}>
      {chip.label}
    </PhotoChip>
  );
}

/**
 * The owner's boats as photo cards: status, this year's hours and charters,
 * the next charter, any flags. No money: that lives on Earnings (PORTALS 4.1).
 */
export function FleetGrid({
  boats,
  performance,
  flags,
}: {
  boats: OwnerBoat[];
  performance: BoatPerformance[];
  /** Attention items, for a per-boat flag count. */
  flags: AttentionItem[];
}) {
  const byId = new Map(performance.map((p) => [p.boatId, p]));

  return (
    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {boats.map((boat) => {
        const perf = byId.get(boat.id);
        const flagged = flags.filter((f) => f.id.startsWith(`${boat.id}:`));
        return (
          <li key={boat.id}>
            <Link
              href={ownerBoatHref(boat)}
              className="group glass-panel block overflow-hidden p-0 transition-[transform,filter] duration-300 hover:-translate-y-0.5 hover:brightness-110"
            >
              <div className="relative aspect-[16/10]">
                <Image
                  src={boat.mainImage || BOAT_FALLBACK_IMAGE}
                  alt={boat.name}
                  fill
                  className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                  sizes="(max-width: 640px) 100vw, (max-width: 1280px) 50vw, 420px"
                />
                <div className="absolute inset-0 bg-linear-to-t from-background/85 via-background/10 to-transparent" />
                <StatusChip boat={boat} className="absolute top-3 left-3" />
                {flagged.length > 0 ? (
                  <PhotoChip tone="warning" className="absolute top-3 right-3">
                    {flagged.length} to fix
                  </PhotoChip>
                ) : null}
                <div className="absolute inset-x-4 bottom-3">
                  {/* Boat names run long: two lines before it cuts off. */}
                  <h3 className="line-clamp-2 text-lg leading-snug font-semibold text-foreground">
                    {boat.name}
                  </h3>
                  <p className="truncate text-sm text-foreground/75">
                    {[
                      categoryLabel(boat.category),
                      `${boat.lengthFt} ft`,
                      `${boat.capacity} guests`,
                    ].join(" · ")}
                  </p>
                </div>
              </div>
              <dl className="grid grid-cols-3 gap-2 px-4 py-3.5 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">Hours this year</dt>
                  <dd className="font-semibold text-foreground tabular-nums">{perf?.hours ?? 0}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Charters</dt>
                  <dd className="font-semibold text-foreground tabular-nums">
                    {perf?.charters ?? 0}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Next</dt>
                  <dd className="font-semibold text-foreground">
                    {perf?.nextCharter
                      ? formatBoatLocal(
                          perf.nextCharter.startsAt,
                          perf.nextCharter.timezone,
                          "MMM d"
                        )
                      : "—"}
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
