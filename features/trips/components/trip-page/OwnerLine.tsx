"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Loader2, Phone } from "lucide-react";
import { PersonRoleChips } from "@/features/people/components/PersonRoleChips";
import { CopyableText } from "@/shared/admin/components/CopyableText";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { answersForOwner, canAskAgain, needsAnotherBoat, type OwnerLineTone } from "../../domain/owner-job";
import { askOwnerAgainAction } from "../../trip.actions";
import type { TripPageVM } from "../../trip-page.types";
import type { NextVerb } from "@/features/pipeline/domain/next-move";
import { useTripDialogs } from "./TripDialogs";
import { useTripEditMode } from "./TripEditMode";
import { useTripRunner } from "./TripRunner";

type Boat = TripPageVM["boats"][number];

const TONE: Record<OwnerLineTone, string> = {
  ok: "font-semibold text-success",
  wait: "font-medium text-foreground",
  late: "font-semibold text-warning",
  no: "font-semibold text-destructive",
  muted: "text-muted-foreground",
};

const lineButton = "h-8 border-0 px-3.5 text-xs";

/**
 * The owner line under a boat (PORTALS 9.3, 7.10): who owns it (their owner
 * face, for admins), their phone for admins (tap to call, or copy), and where
 * their OK stands, in ownerLineWords' words: "Said yes by link · Oct 18,
 * 4:10 PM", "Asked 40 min ago · answer by 6:00 PM", "No answer by 6:00 PM ·
 * date held until 8:00 PM", "Said no: not at this price", "KOS fleet · no OK
 * needed". Its buttons follow ownerJob: Ask again and Answer for {owner}
 * while an answer is out; after a no, Change pay and ask again (admins, for
 * "Not at this price") and Offer another boat. A step the header's gold
 * button already does for this boat is left to the header. Brokers get the
 * same line on their trips (they keep trip:confirm), without the phone.
 */
export function OwnerLine({ trip, boat, editable }: { trip: TripPageVM; boat: Boat; editable: boolean }) {
  const open = useTripDialogs();
  const run = useTripRunner();
  const { editing } = useTripEditMode();
  const [asking, setAsking] = useState(false);
  const isAdmin = trip.viewer.basePath === "/admin/trips";
  const name = boat.ownerIsHouse ? boat.ownerLabel : boat.ownerName;
  const phone = boat.ownerPhone;
  const next = trip.next;
  const job = { kind: boat.ownerJob };
  const inHeader = (verb: NextVerb) =>
    !editing && next.kind === "do" && next.verb === verb && next.boat?.tripBoatId === boat.tripBoatId;
  const live = editable && boat.removedAt === null;

  const answer =
    live && answersForOwner(job) && !inHeader("ANSWER_FOR_OWNER") ? (
      <Button
        key="answer"
        variant="glass"
        size="sm"
        className={lineButton}
        onClick={() => open({ kind: "answer-for-owner", tripBoatId: boat.tripBoatId })}
      >
        Answer for {boat.ownerLabel}
      </Button>
    ) : null;
  const askAgain =
    live && canAskAgain(job, boat.ownerIsHouse) ? (
      <Button
        key="ask"
        variant="glass"
        size="sm"
        className={lineButton}
        disabled={asking}
        onClick={async () => {
          setAsking(true);
          await run(() => askOwnerAgainAction(trip.tripId, { tripBoatId: boat.tripBoatId }));
          setAsking(false);
        }}
      >
        {asking ? <Loader2 className="size-3.5 animate-spin" /> : null}
        Ask again
      </Button>
    ) : null;
  const changePay =
    live && boat.ownerJob === "DECLINED" && boat.ownerDeclineReason === "PRICE" && trip.viewer.canSetOwnerPay ? (
      <Button
        key="pay"
        variant="glass"
        size="sm"
        className={lineButton}
        onClick={() => open({ kind: "owner-pay", tripBoatId: boat.tripBoatId })}
      >
        Change pay and ask again
      </Button>
    ) : null;
  const offer =
    live && needsAnotherBoat(job) && !inHeader("OFFER_ANOTHER_BOAT") ? (
      <Button
        key="offer"
        variant="glass"
        size="sm"
        className={lineButton}
        onClick={() => open({ kind: "offer-boat", tripBoatId: boat.tripBoatId })}
      >
        Offer another boat
      </Button>
    ) : null;
  // While the clock runs Ask again comes first; once it's staff's job, Answer for does.
  const buttons = boat.ownerJob === "WAITING" ? [askAgain, answer] : [answer, askAgain, changePay, offer];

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
        <span className={cn("flex min-w-0 items-center gap-1.5", TONE[boat.ownerStatus.tone])}>
          {boat.ownerStatus.tone === "ok" ? <Check className="size-4 shrink-0" /> : null}
          {boat.ownerStatus.text}
        </span>
        {buttons}
      </span>
      {boat.ownerConfirmationNote ? (
        <p className="basis-full text-xs text-muted-foreground">{boat.ownerConfirmationNote}</p>
      ) : null}
    </div>
  );
}
