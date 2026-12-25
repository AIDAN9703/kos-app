import { Fragment } from "react";
import { formatDistanceToNowStrict } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import Image from "next/image";
import Link from "next/link";
import { Image as IKImage } from "@imagekit/next";
import type { AssignChoices } from "@/features/pipeline/domain/assign-picker";
import { getImageKitProps } from "@/shared/lib/utils/imagekit";
import { GLASS_HERO_SIZES, GlassHero, RecordTitle } from "@/shared/admin/components/glass";
import type { TripPageVM } from "../../trip-page.types";
import { StageBadge } from "../shared/StageBadge";
import { TEAM_TIMEZONE } from "@/shared/domain/local-time";
import { dayWords, timeRange } from "@/shared/domain/when-words";
import { awayZone } from "@/shared/domain/zone";
import { ContactBand } from "./ContactBand";
import { NextButton } from "./NextButton";
import { activeBoats } from "./trip-page-rules";
import { TripHeaderActions } from "./TripHeaderActions";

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
      // The first thing on the page: load it now, not lazily.
      priority
      className={className}
    />
  ) : (
    <Image src={src} alt="" fill priority sizes={GLASS_HERO_SIZES} className={className} />
  );
}

/**
 * The first boat (or "2 boats"), then ["Wed, Oct 28, 9:00 AM–5:00 PM", "8 guests"], as the When row
 * says it, its zone named where the clock isn't the team's ("9:00 AM–5:00 PM CST").
 */
function summary(trip: TripPageVM, now: Date): { boat: string; when: string[] } | null {
  const boats = activeBoats(trip);
  const first = boats[0];
  if (!first) return null;
  const guests = boats.reduce((n, b) => n + b.guestCount, 0);
  const tz = trip.timezone;
  const away = awayZone(first.startsAt, tz) ?? awayZone(first.endsAt, tz);
  return {
    boat: boats.length > 1 ? `${boats.length} boats · ${first.boatName} and more` : first.boatName,
    when: [
      `${dayWords(first.startsAt, tz, now)}, ${timeRange(first.startsAt, first.endsAt, tz)}${away ? ` ${away}` : ""}`,
      `${guests} ${guests === 1 ? "guest" : "guests"}`,
    ],
  };
}

/**
 * The trip page's header (PORTALS 9.3, reworked 2026-10-28): the same glass
 * as the panels under it, with the boat's photo fading in on the right.
 * RecordTitle: the back arrow, the trip's reference, stage and age, the
 * guest's name (it opens their person page) and one summary line; then the
 * verbs: the gold next step and ⋯. The contact line runs along the bottom.
 * No money here: what's due is said once, in the Money card (2026-11-02,
 * Aidan: the header's "Balance due" repeated the card's gold box). The
 * verbs sit on the right in a row under the title, as on the person page;
 * on a phone the gold button fills what ⋯ leaves.
 */
export function TripHeader({ trip, assign }: { trip: TripPageVM; assign: AssignChoices | null }) {
  const now = new Date();
  const photo =
    activeBoats(trip).find((b) => b.image)?.image ?? trip.boats.find((b) => b.image)?.image ?? null;
  const name = trip.customer.name || "Unnamed guest";
  const isAdmin = trip.viewer.basePath === "/admin/trips";
  const personHref = isAdmin ? `/admin/directory/${trip.customer.id}` : null;
  const facts = summary(trip, now);

  return (
    <GlassHero labelledBy="trip-title" photo={photo ? <HeaderPhoto src={photo} /> : null}>
      <div className="flex flex-col gap-5 p-5">
        <RecordTitle
          id="trip-title"
          back={isAdmin ? "/admin/trips" : "/brokers"}
          above={
            <>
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
              {trip.termsAcceptedAt ? (
                <>
                  <span aria-hidden className="hidden sm:inline">
                    ·
                  </span>
                  <span>
                    Terms accepted{" "}
                    <span className="tabular-nums">
                      {formatInTimeZone(trip.termsAcceptedAt, TEAM_TIMEZONE, "MMM d, yyyy")}
                    </span>
                  </span>
                </>
              ) : null}
            </>
          }
          title={
            personHref ? (
              <Link href={personHref} className="underline-offset-4 hover:underline">
                {name}
              </Link>
            ) : (
              name
            )
          }
          meta={
            facts ? (
              <>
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
              </>
            ) : null
          }
        />
        {/* A row of its own, low in the hero where the photo has faded, so ⋯ reads on a bright
            photo too. Hidden when neither shows (no step and no ⋯ for this viewer). */}
        <div className="flex items-center justify-end gap-2 empty:hidden">
          <NextButton trip={trip} className="min-w-0 flex-1 sm:flex-none" />
          <TripHeaderActions trip={trip} />
        </div>
      </div>
      <ContactBand trip={trip} assign={assign} />
    </GlassHero>
  );
}
