"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Loader2, Phone } from "lucide-react";
import { CopyableText } from "@/shared/admin/components/CopyableText";
import { Button } from "@/shared/components/ui/button";
import { cn, formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import {
  answersForOwner,
  canAskAgain,
  needsAnotherBoat,
  type OwnerLineTone,
} from "../../domain/owner-job";
import { askOwnerAgainAction } from "../../trip.actions";
import type { TripPageVM } from "../../trip-page.types";
import type { NextVerb } from "@/features/pipeline/domain/next-move";
import { useTripDialogs } from "./TripDialogs";
import { useTripRunner } from "./TripRunner";

type Boat = TripPageVM["boats"][number];

const TONE: Record<OwnerLineTone, string> = {
  ok: "font-semibold text-success",
  wait: "font-medium text-foreground",
  late: "font-semibold text-warning",
  no: "font-semibold text-destructive",
  muted: "text-muted-foreground",
};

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
export function OwnerLine({
  trip,
  boat,
  editable,
}: {
  trip: TripPageVM;
  boat: Boat;
  editable: boolean;
}) {
  const open = useTripDialogs();
  const run = useTripRunner();
  const [asking, setAsking] = useState(false);
  const isAdmin = trip.viewer.basePath === "/admin/trips";
  const name = boat.ownerIsHouse ? boat.ownerLabel : boat.ownerName;
  const phone = boat.ownerPhone;
  const next = trip.next;
  const job = { kind: boat.ownerJob };
  const inHeader = (verb: NextVerb) =>
    next.kind === "do" && next.verb === verb && next.boat?.tripBoatId === boat.tripBoatId;
  const live = editable && boat.removedAt === null;

  const answer =
    live && answersForOwner(job) && !inHeader("ANSWER_FOR_OWNER") ? (
      <Button
        key="answer"
        variant="glass"
        size="pill-sm"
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
        size="pill-sm"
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
    live &&
    boat.ownerJob === "DECLINED" &&
    boat.ownerDeclineReason === "PRICE" &&
    trip.viewer.canSetOwnerPay ? (
      <Button
        key="pay"
        variant="glass"
        size="pill-sm"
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
        size="pill-sm"
        onClick={() => open({ kind: "offer-boat", tripBoatId: boat.tripBoatId })}
      >
        Offer another boat
      </Button>
    ) : null;
  // While the clock runs Ask again comes first; once it's staff's job, Answer for does.
  const buttons =
    boat.ownerJob === "WAITING" ? [askAgain, answer] : [answer, askAgain, changePay, offer];

  return (
    <div className="flex flex-col gap-1 border-b border-glass-border py-2.5 pl-1 last:border-b-0">
      <div className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="w-28 shrink-0 text-[13px] text-muted-foreground">Owner</span>
        <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold">
          {isAdmin ? (
            <Link
              href={`/admin/people/owners/${boat.ownerAccountId}`}
              className="underline-offset-4 hover:underline"
            >
              {name}
            </Link>
          ) : (
            <span>{name}</span>
          )}
          {phone ? (
            <span className="flex items-center gap-1 font-normal">
              <a
                href={`tel:${phone.replace(/[^\d+]/g, "")}`}
                aria-label={`Call ${name}`}
                className="grid size-7 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
              >
                <Phone className="size-3.5" />
              </a>
              <CopyableText
                value={formatPhoneNumberForDisplay(phone)}
                label="phone"
                className="text-sm text-foreground"
              />
            </span>
          ) : null}
        </span>
        {/* On a phone the line has already wrapped under "Owner": the answer reads from the left. */}
        <span className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1.5 pr-1 text-right text-[13px] max-sm:ml-0 max-sm:basis-full max-sm:justify-start max-sm:text-left">
          <span className={cn("flex min-w-0 items-start gap-1.5", TONE[boat.ownerStatus.tone])}>
            {boat.ownerStatus.tone === "ok" ? <Check className="mt-0.5 size-4 shrink-0" /> : null}
            {boat.ownerStatus.text}
          </span>
          {buttons}
        </span>
      </div>
      {boat.ownerConfirmationNote ? (
        <p className="pr-1 text-right text-xs text-muted-foreground max-sm:text-left">
          {boat.ownerConfirmationNote}
        </p>
      ) : null}
    </div>
  );
}
