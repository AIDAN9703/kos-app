import { formatDistanceToNowStrict } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import Image from "next/image";
import Link from "next/link";
import { Image as IKImage } from "@imagekit/next";
import { cn } from "@/shared/lib/utils/general-utils";
import { getImageKitProps } from "@/shared/lib/utils/imagekit";
import { formatCents } from "@/shared/money/cents";
import type { TripPageVM } from "../../trip-page.types";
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

/** The boat's photo on the right, fading into the panel so the words sit on dark water. */
function HeaderPhoto({ src }: { src: string }) {
  const className = "object-cover object-[50%_45%]";
  const ik = src.includes("ik.imagekit.io/") ? getImageKitProps(src, "secondary") : null;
  return (
    <div aria-hidden className="absolute inset-y-0 right-0 w-full md:w-[64%]">
      {ik ? (
        <IKImage
          src={ik.src}
          alt=""
          width={ik.width}
          height={ik.height}
          transformation={ik.transformation}
          sizes="(min-width: 768px) 64vw, 100vw"
          className={cn("absolute inset-0 h-full w-full", className)}
        />
      ) : (
        <Image src={src} alt="" fill priority sizes="(min-width: 768px) 64vw, 100vw" className={className} />
      )}
      <div className="absolute inset-0 bg-linear-to-r from-background via-background/55 to-transparent" />
      <div className="absolute inset-0 bg-linear-to-t from-background via-background/70 via-40% to-transparent" />
    </div>
  );
}

/**
 * The trip page's header (PORTALS 9.3, the booking page's design the user
 * chose): the boat's photo, the trip number above the guest's name (which
 * opens their person page), and only "Created X ago" under it. On the right,
 * the stage's one number and the verbs: the gold next step, Edit trip and
 * ⋯. Then the contact line. On a phone it stacks, and the gold button takes
 * the full width.
 */
export function TripHeader({
  trip,
  staff,
}: {
  trip: TripPageVM;
  staff: { userId: string; name: string }[];
}) {
  const head = headline(trip);
  const photo = activeBoats(trip).find((b) => b.image)?.image ?? trip.boats.find((b) => b.image)?.image ?? null;
  const name = trip.customer.name || "Unnamed guest";
  const personHref = trip.viewer.basePath === "/admin/trips" ? `/admin/people/${trip.customer.id}` : null;

  return (
    <section aria-labelledby="trip-title" className="glass-panel relative isolate p-0">
      {photo ? (
        <div aria-hidden className="absolute inset-0 -z-10 overflow-hidden rounded-[inherit]">
          <div className="absolute inset-0 bg-background" />
          <HeaderPhoto src={photo} />
        </div>
      ) : null}
      <div
        className={cn(
          "flex flex-wrap items-end justify-between gap-x-10 gap-y-5 px-4 pb-5 md:px-8",
          photo ? "pt-36 md:pt-28" : "pt-6"
        )}
      >
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-sm font-semibold tracking-wide text-muted-foreground tabular-nums">{trip.tripRef}</p>
          <h1 id="trip-title" className="truncate text-3xl font-semibold tracking-tight text-foreground md:text-[38px] md:leading-[1.15]">
            {personHref ? (
              <Link href={personHref} className="hover:underline">
                {name}
              </Link>
            ) : (
              name
            )}
          </h1>
          <p className="text-[13px] text-muted-foreground">
            Created <span className="tabular-nums">{formatDistanceToNowStrict(trip.createdAt)} ago</span>
          </p>
        </div>
        <div className="flex w-full flex-col gap-3.5 sm:w-auto sm:items-end">
          {head ? (
            <p className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 [text-shadow:0_2px_16px_rgb(0_0_0/0.6)] sm:justify-end">
              <span className="font-medium text-muted-foreground">{head.label}</span>
              <span className="text-3xl font-semibold leading-none tracking-tight tabular-nums text-foreground">
                {formatCents(head.cents)}
              </span>
              {head.when ? <span className="font-medium text-foreground/85">· {head.when}</span> : null}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <NextButton trip={trip} className="basis-full sm:basis-auto" />
            <TripHeaderActions trip={trip} />
          </div>
        </div>
      </div>
      <ContactBand trip={trip} staff={staff} />
    </section>
  );
}
