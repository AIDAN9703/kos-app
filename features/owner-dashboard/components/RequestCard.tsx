import Image from "next/image";
import Link from "next/link";
import { Clock, Info, MapPin } from "lucide-react";
import type { OwnerCharterView } from "@/features/trips/owner-answer.types";
import { formatBoatLocal } from "@/shared/lib/utils/date-helpers";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCentsAsWholeDollars } from "@/shared/lib/utils/money-utils";
import { answerByLine, charterParty, charterWhen, lateLine } from "../owner-charter-page";
import { BOAT_FALLBACK_IMAGE } from "../owner-presentation";
import { AnswerButtons } from "./AnswerButtons";

/**
 * One request waiting on the owner (PORTALS 9.10): the boat, when, who and
 * where, what they'd earn (the Owner role only: payCents is null for a
 * manager), the deadline (red in the last hour), and Yes, I can / Can't do
 * it. The date opens the charter page.
 */
export function RequestCard({ view: v, now }: { view: OwnerCharterView; now: Date }) {
  const late = v.answer.state === "LATE";
  const notBooked = v.stage === "REQUESTED" || v.stage === "QUOTED";
  return (
    <article
      className="glass-panel flex flex-col overflow-hidden p-0"
      aria-label={`${v.boatName}, ${charterWhen(v)}`}
    >
      <div className="relative h-28 w-full sm:h-32">
        <Image
          src={v.boatImage || BOAT_FALLBACK_IMAGE}
          alt=""
          fill
          sizes="(max-width: 768px) 100vw, 768px"
          className="object-cover"
        />
        <div className="absolute inset-0 bg-linear-to-t from-background/80 to-transparent" />
        <p className="absolute right-4 bottom-2.5 left-4 truncate text-sm font-semibold text-foreground sm:left-5">
          {v.boatName}
        </p>
      </div>
      <div className="flex flex-col gap-3 px-4 pt-3.5 pb-4 sm:px-5">
        <div className="flex flex-col gap-0.5">
          <h3 className="text-[17px] font-semibold leading-snug text-foreground">
            <Link href={`/owner/charters/${v.tripBoatId}`} className="hover:underline">
              {charterWhen(v)}
            </Link>
          </h3>
          <p className="text-sm text-foreground/85">{charterParty(v)}</p>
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
        {v.payCents !== null || late || v.answer.dueAt ? (
          <div className="flex flex-col gap-1.5 border-y border-glass-border py-3">
            {v.payCents !== null ? (
              <p className="text-[15px] font-semibold text-foreground">
                You&apos;d earn{" "}
                <span className="text-lg tabular-nums">
                  {formatCentsAsWholeDollars(v.payCents)}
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
        />
      </div>
    </article>
  );
}
