import { Fragment } from "react";
import { formatDistanceToNowStrict } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import Image from "next/image";
import Link from "next/link";
import { Image as IKImage } from "@imagekit/next";
import { cn } from "@/shared/lib/utils/general-utils";
import { getImageKitProps } from "@/shared/lib/utils/imagekit";
import { BackButton } from "@/shared/admin/components/BackButton";
import { GLASS_HERO_SIZES, GlassHero, GlassStat } from "@/shared/admin/components/glass";
import { formatCents } from "@/shared/money/cents";
import type { TripPageVM } from "../../trip-page.types";
import { StageBadge } from "../shared/StageBadge";
import { ContactBand } from "./ContactBand";
import { NextButton } from "./NextButton";
import { activeBoats } from "./trip-page-rules";
import { TripHeaderActions } from "./TripHeaderActions";

/** "2026-10-31" → "Sat Oct 31". */
function dayWords(d: string): string {
  return formatInTimeZone(new Date(`${d}T12:00:00Z`), "UTC", "EEE MMM d");
}

/** The one number the header shows for the trip's stage (9.3), with when it's due. */
function headline(trip: TripPageVM): { label: string; cents: number; when: string | null } | null {
  const m = trip.money;
  if (m.refundDueCents > 0) return { label: "Refund due", cents: m.refundDueCents, when: null };
  switch (trip.stage) {
    case "REQUESTED":
    case "QUOTED":
      return m.totalCents > 0 ? { label: "Total", cents: m.totalCents, when: null } : null;
    case "RESERVED":
    case "CONFIRMED":
    case "COMPLETED":
      return m.balanceCents > 0
        ? {
            label: m.overdue ? "Balance overdue" : "Balance due",
            cents: m.balanceCents,
            when: m.dueDate ? dayWords(m.dueDate) : null,
          }
        : { label: "Paid", cents: m.paidCents, when: null };
    case "CANCELLED":
      return m.paidCents > 0 ? { label: "Kept", cents: m.paidCents, when: null } : null;
    case "LOST":
      return null;
  }
}

/** The boat's photo, filling the hero's photo box (GlassHero fades it into the glass). */
function HeaderPhoto({ src }: { src: string }) {
  const className = "absolute inset-0 h-full w-full object-cover object-[50%_45%]";
  const ik = src.includes("ik.imagekit.io/") ? getImageKitProps(src, "secondary") : null;
  return ik ? (
    <IKImage
      src={ik.src}
      alt=""
      width={ik.width}
      height={ik.height}
      transformation={ik.transformation}
      sizes={GLASS_HERO_SIZES}
      className={className}
    />
  ) : (
    <Image src={src} alt="" fill priority sizes={GLASS_HERO_SIZES} className={className} />
  );
}

/** The first boat (or "2 boats"), then ["Wed Oct 28", "9:00 AM–5:00 PM", "8 guests"]. */
function summary(trip: TripPageVM): { boat: string; when: string[] } | null {
  const boats = activeBoats(trip);
  const first = boats[0];
  if (!first) return null;
  const tz = trip.timezone;
  const sameDay =
    formatInTimeZone(first.startsAt, tz, "yyyy-MM-dd") ===
    formatInTimeZone(first.endsAt, tz, "yyyy-MM-dd");
  const guests = boats.reduce((n, b) => n + b.guestCount, 0);
  return {
    boat: boats.length > 1 ? `${boats.length} boats · ${first.boatName} and more` : first.boatName,
    when: [
      formatInTimeZone(first.startsAt, tz, "EEE MMM d"),
      `${formatInTimeZone(first.startsAt, tz, "h:mm a")}–${formatInTimeZone(first.endsAt, tz, sameDay ? "h:mm a" : "EEE h:mm a")}`,
      `${guests} ${guests === 1 ? "guest" : "guests"}`,
    ],
  };
}

/**
 * The trip page's header (PORTALS 9.3, reworked 2026-10-28): the same glass
 * as the panels under it, with the boat's photo fading in on the right.
 * The back arrow, the trip's reference and stage, the guest's name (it
 * opens their person page) and one summary line; then the stage's one
 * number on the left and the verbs on the right: the gold next step and ⋯.
 * The contact line runs along the bottom. On a phone it stacks, and the gold
 * button takes the full width.
 */
export function TripHeader({
  trip,
  staff,
}: {
  trip: TripPageVM;
  staff: { userId: string; name: string }[];
}) {
  const head = headline(trip);
  const photo =
    activeBoats(trip).find((b) => b.image)?.image ?? trip.boats.find((b) => b.image)?.image ?? null;
  const name = trip.customer.name || "Unnamed guest";
  const isAdmin = trip.viewer.basePath === "/admin/trips";
  const personHref = isAdmin ? `/admin/people/${trip.customer.id}` : null;
  const facts = summary(trip);

  return (
    <GlassHero labelledBy="trip-title" photo={photo ? <HeaderPhoto src={photo} /> : null}>
      <div className="flex flex-col gap-6 p-5 md:p-7">
        <div className="flex items-start gap-3 md:gap-4">
          <BackButton href={isAdmin ? "/admin/trips" : "/brokers"} />
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span className="font-semibold tracking-wide tabular-nums text-foreground/80">
                {trip.tripRef}
              </span>
              <StageBadge stage={trip.stage} />
              {/* A phone puts "Created" on its own line, without the dot. */}
              <span aria-hidden className="hidden sm:inline">
                ·
              </span>
              <span className="basis-full sm:basis-auto">
                Created{" "}
                <span className="tabular-nums">
                  {formatDistanceToNowStrict(trip.createdAt)} ago
                </span>
              </span>
            </div>
            <h1
              id="trip-title"
              className="truncate text-3xl font-semibold tracking-tight text-foreground md:text-[36px] md:leading-[1.15]"
            >
              {personHref ? (
                <Link href={personHref} className="underline-offset-4 hover:underline">
                  {name}
                </Link>
              ) : (
                name
              )}
            </h1>
            {facts ? (
              <div className="text-[15px] leading-snug text-foreground/90">
                <p className="font-medium text-foreground">{facts.boat}</p>
                {/* Each part stays whole on a phone ("1 guest", not "1" then "guest"). */}
                <p>
                  {facts.when.map((part, i) => (
                    <Fragment key={part}>
                      {i > 0 ? " · " : null}
                      <span className="whitespace-nowrap">{part}</span>
                    </Fragment>
                  ))}
                </p>
              </div>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-4">
          {head ? (
            <GlassStat
              size="lg"
              label={head.when ? `${head.label} · ${head.when}` : head.label}
              value={formatCents(head.cents)}
              className={cn(
                "min-w-48",
                head.label === "Balance overdue" && "ring-1 ring-warning/50"
              )}
            />
          ) : (
            <span />
          )}
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <NextButton trip={trip} className="min-w-0 flex-1 sm:flex-none" />
            <TripHeaderActions trip={trip} />
          </div>
        </div>
      </div>
      <ContactBand trip={trip} staff={staff} />
    </GlassHero>
  );
}
