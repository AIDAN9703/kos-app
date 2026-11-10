import Image from "next/image";
import Link from "next/link";
import { Clock, Info, MapPin } from "lucide-react";
import type { OwnerCharterView } from "@/features/trips/owner-answer.types";
import { GlassPanel } from "@/shared/admin/components/glass";
import { formatBoatLocal } from "@/shared/lib/utils/date-helpers";
import { cn, formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import { formatCentsAsWholeDollars } from "@/shared/lib/utils/money-utils";
import { answerByLine, charterParty, charterWhen, lateLine } from "../owner-charter-page";
import { BOAT_FALLBACK_IMAGE } from "../owner-presentation";
import { AnswerButtons } from "./AnswerButtons";

/**
 * One request waiting on the owner (PORTALS 9.10): the boat, when, the
 * guest with their email and phone, the party and where, the trip price
 * (A2), what they'd earn (the Owner role only: payCents is null for a
 * manager), the deadline (red in the last hour), and Yes, I can / Can't do
 * it. The date opens the charter page. The boat's photo is framed beside
 * the words (across the top on a phone), with nothing laid over it.
 * `readOnly` (an admin's "Open as owner") turns the answer buttons off.
 */
export function RequestCard({
  view: v,
  now,
  readOnly = false,
}: {
  view: OwnerCharterView;
  now: Date;
  readOnly?: boolean;
}) {
  const late = v.answer.state === "LATE";
  const notBooked = v.stage === "REQUESTED" || v.stage === "QUOTED";
  return (
    <GlassPanel flush className="sm:flex-row">
      {/* Inset 8px with the card's radius less the inset, like a framed hero photo. */}
      <div className="relative m-2 mb-0 h-36 shrink-0 overflow-hidden rounded-[calc(var(--panel-radius)_-_0.5rem)] sm:mr-0 sm:mb-2 sm:h-auto sm:min-h-44 sm:w-56 md:w-64">
        <Image
          src={v.boatImage || BOAT_FALLBACK_IMAGE}
          alt=""
          fill
          sizes="(max-width: 640px) 100vw, 256px"
          className="object-cover"
        />
      </div>
      <article
        aria-label={`${v.boatName}, ${charterWhen(v, now)}`}
        className="flex min-w-0 flex-1 flex-col gap-3 p-5"
      >
        <div className="flex flex-col gap-0.5">
          <p className="truncate text-[13px] font-medium text-muted-foreground">{v.boatName}</p>
          <h3 className="text-lg leading-snug font-semibold text-foreground">
            <Link
              href={`/owner/charters/${v.tripBoatId}`}
              className="underline-offset-4 hover:underline"
            >
              {charterWhen(v, now)}
            </Link>
          </h3>
          <p className="text-sm text-foreground/85">
            {[v.guest.name, charterParty(v)].filter(Boolean).join(" · ")}
          </p>
          {v.guest.email || v.guest.phone ? (
            <p className="flex flex-wrap gap-x-3 text-sm text-muted-foreground">
              {v.guest.email ? (
                <a
                  href={`mailto:${v.guest.email}`}
                  className="break-all underline-offset-4 hover:underline"
                >
                  {v.guest.email}
                </a>
              ) : null}
              {v.guest.phone ? (
                <a href={`tel:${v.guest.phone}`} className="underline-offset-4 hover:underline">
                  {formatPhoneNumberForDisplay(v.guest.phone)}
                </a>
              ) : null}
            </p>
          ) : null}
          {v.place ? (
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <MapPin aria-hidden className="size-3.5 shrink-0" />
              {v.place}
            </p>
          ) : null}
        </div>
        <p className="flex items-start gap-2 text-[13px] leading-snug text-muted-foreground">
          <Info aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {notBooked
            ? "Not booked yet: the guest pays after you say yes"
            : "Booked, and the charter changed: confirm you can still do it"}
        </p>
        {v.payCents !== null || v.guestPriceCents !== null || late || v.answer.dueAt ? (
          <div className="flex flex-col gap-1.5 border-y border-glass-border py-3">
            {v.payCents !== null ? (
              <p className="text-[15px] font-semibold text-foreground">
                You&apos;d earn{" "}
                <span className="text-lg text-success tabular-nums">
                  {formatCentsAsWholeDollars(v.payCents)}
                </span>
              </p>
            ) : null}
            {v.guestPriceCents !== null ? (
              <p className="text-sm text-muted-foreground">
                Trip price{" "}
                <span className="font-medium text-foreground tabular-nums">
                  {formatCentsAsWholeDollars(v.guestPriceCents)}
                </span>
              </p>
            ) : null}
            {late ? (
              <p className="text-sm text-muted-foreground">
                The answer window has passed. {lateLine(v)}
              </p>
            ) : v.answer.dueAt ? (
              <p
                className={cn(
                  "flex items-center gap-1.5 text-sm font-medium",
                  v.answer.dueSoon ? "text-destructive" : "text-foreground/85"
                )}
              >
                <Clock aria-hidden className="size-3.5 shrink-0" />
                {answerByLine(v.answer.dueAt, v.timezone, now)}
              </p>
            ) : null}
          </div>
        ) : null}
        <AnswerButtons
          via={{ kind: "portal", tripBoatId: v.tripBoatId }}
          boatName={v.boatName}
          dayLabel={formatBoatLocal(v.startsAt, v.timezone, "MMM d")}
          readOnly={readOnly}
          className="sm:max-w-md"
        />
      </article>
    </GlassPanel>
  );
}
