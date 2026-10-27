"use client";

import Link from "next/link";
import { formatInTimeZone } from "date-fns-tz";
import { Check, Phone } from "lucide-react";
import { PersonRoleChips } from "@/features/people/components/PersonRoleChips";
import { CopyableText } from "@/shared/admin/components/CopyableText";
import { Button } from "@/shared/components/ui/button";
import type { TripPageVM } from "../../trip-page.types";
import { useTripDialogs } from "./TripDialogs";
import { useTripEditMode } from "./TripEditMode";

type Boat = TripPageVM["boats"][number];

/**
 * The owner line under a boat (PORTALS 9.3): who owns it (their owner face),
 * their phone for admins (tap to call, or copy), and where their OK stands:
 * "Said yes · Oct 18, 4:10 PM", or no answer yet with the time left and
 * Answer for {owner} (the dialog Needs you and the owner face use). Until
 * wave 4 asks owners on its own, staff record the yes the owner gave them.
 * A KOS fleet boat needs no OK until it's booked and close (ownerOkDue).
 * When the header's gold button already answers for this boat, the line
 * leaves it to the header.
 */
export function OwnerLine({ trip, boat, editable }: { trip: TripPageVM; boat: Boat; editable: boolean }) {
  const open = useTripDialogs();
  const { editing } = useTripEditMode();
  const isAdmin = trip.viewer.basePath === "/admin/trips";
  const name = boat.ownerIsHouse ? boat.ownerLabel : boat.ownerName;
  const phone = boat.ownerPhone;
  const next = trip.next;
  const inHeader =
    !editing && next.kind === "do" && next.verb === "ANSWER_FOR_OWNER" && next.boat?.tripBoatId === boat.tripBoatId;
  const fleetFree = boat.ownerIsHouse && !boat.ownerOkDue;

  return (
    <div className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-glass-inset px-4 py-2.5 text-sm sm:col-span-6 md:px-[18px]">
      {boat.ownerIsHouse ? null : <PersonRoleChips roles={["owner"]} />}
      {isAdmin ? (
        <Link href={`/admin/people/owners/${boat.ownerAccountId}`} className="font-semibold hover:underline">
          {name}
        </Link>
      ) : (
        <span className="font-semibold">{name}</span>
      )}
      {phone ? (
        <span className="flex items-center gap-1">
          <span className="text-muted-foreground" aria-hidden>
            ·
          </span>
          <a
            href={`tel:${phone.replace(/[^\d+]/g, "")}`}
            aria-label={`Call ${name}`}
            className="grid size-7 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
          >
            <Phone className="size-3.5" />
          </a>
          <CopyableText value={phone} label="phone" className="text-sm text-foreground" />
        </span>
      ) : null}
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 sm:ml-auto">
        {boat.ownerConfirmedAt ? (
          <span className="flex min-w-0 items-center gap-1.5 font-semibold text-success">
            <Check className="size-4 shrink-0" />
            Said yes
            <span className="font-medium text-muted-foreground">
              · {formatInTimeZone(boat.ownerConfirmedAt, trip.timezone, "MMM d, h:mm a")}
              {boat.ownerAnsweredVia === "PHONE" || boat.ownerAnsweredVia === "TEXT"
                ? ` · by ${boat.ownerAnsweredVia === "PHONE" ? "phone" : "text"}`
                : ""}
              {boat.ownerConfirmedBy ? ` · ${boat.ownerConfirmedBy} answered for them` : ""}
            </span>
          </span>
        ) : fleetFree ? (
          <span className="text-muted-foreground">No OK needed</span>
        ) : (
          <span className="text-muted-foreground">
            No answer yet{boat.ownerAnswerLeft ? ` · ${boat.ownerAnswerLeft}` : ""}
          </span>
        )}
        {editable && !boat.ownerConfirmedAt && !fleetFree && !inHeader ? (
          <Button
            variant="glass"
            size="sm"
            className="h-8 border-0 px-3.5 text-xs"
            onClick={() => open({ kind: "answer-for-owner", tripBoatId: boat.tripBoatId })}
          >
            Answer for {boat.ownerLabel}
          </Button>
        ) : null}
      </span>
      {boat.ownerConfirmationNote ? (
        <p className="basis-full text-xs text-muted-foreground">{boat.ownerConfirmationNote}</p>
      ) : null}
    </div>
  );
}
