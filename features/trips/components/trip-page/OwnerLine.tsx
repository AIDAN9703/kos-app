"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Loader2, Phone } from "lucide-react";
import { HIDDEN_OWNER } from "@/features/owner-accounts/domain/owner-name";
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

/** "Confirmed by phone": a yes's note that only repeats how it came. */
const ONLY_HOW =
  /^(confirmed|said yes|yes|ok)( (by|over|on) (the )?(phone|text|a text|sms|link|call|a call))?\.?$/i;

/**
 * The owner row under a boat (PORTALS 9.3, 7.10), shaped like the panel's
 * other rows: "Owner", who owns it on the right (their owner face, for
 * admins), and for admins their phone (copies on click) with a call button
 * where the pencils sit. Under it, one line says where their OK stands, in
 * ownerLineWords' words: "Said yes by phone · Tue, Oct 27", "Asked 40 min
 * ago · answer by 6:00 PM", "Said no: not at this price", "KOS fleet · no OK
 * needed". A broker, who reads "the owner" (5.1), gets that line as the
 * row's value. Its buttons follow ownerJob: Ask again and Answer for
 * {owner} while an answer is out (the team's, trip:confirm: a broker reads
 * that the team confirms it); after a no, Change pay and ask again (admins,
 * for "Not at this price") and Offer another boat. A step the header's gold
 * button already does for this boat is left to the header. The note staff
 * typed with a yes shows only when it says more than how they said it.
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
  const name = boat.ownerIsHouse ? boat.ownerLabel : boat.ownerName;
  const phone = boat.ownerPhone;
  const next = trip.next;
  const job = { kind: boat.ownerJob };
  const inHeader = (verb: NextVerb) =>
    next.kind === "do" && next.verb === verb && next.boat?.tripBoatId === boat.tripBoatId;
  const live = editable && boat.removedAt === null;
  const confirms = live && trip.viewer.canConfirm;

  const answer =
    confirms && answersForOwner(job) && !inHeader("ANSWER_FOR_OWNER") ? (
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
    confirms && canAskAgain(job, boat.ownerIsHouse) ? (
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

  const hidden = !boat.ownerIsHouse && boat.ownerName === HIDDEN_OWNER;
  const actions = buttons.filter(Boolean);
  const note =
    boat.ownerConfirmationNote && !ONLY_HOW.test(boat.ownerConfirmationNote.trim())
      ? boat.ownerConfirmationNote
      : !trip.viewer.canConfirm && boat.removedAt === null && answersForOwner(job)
        ? "The KOS team confirms with the owner."
        : null;
  const status = (
    <span className={cn("inline-flex min-w-0 items-start gap-1.5", TONE[boat.ownerStatus.tone])}>
      {boat.ownerStatus.tone === "ok" ? <Check className="mt-0.5 size-4 shrink-0" /> : null}
      {boat.ownerStatus.text}
    </span>
  );
  // The call button sits where the other rows' pencils do; a row with none keeps the room while
  // the panel can edit, so the values line up.
  const trailing = phone ? (
    <a
      href={`tel:${phone.replace(/[^\d+]/g, "")}`}
      aria-label={`Call ${name}, ${formatPhoneNumberForDisplay(phone)}`}
      title={formatPhoneNumberForDisplay(phone)}
      className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-glass-strong hover:text-foreground"
    >
      <Phone className="size-3.5" />
    </a>
  ) : editable ? (
    <span className="size-8 shrink-0" aria-hidden />
  ) : null;
  const indent = trailing ? "pr-11" : null;

  return (
    <div className="flex flex-col border-b border-glass-border py-1.5 last:border-b-0">
      <div className="flex min-h-12 items-center gap-3">
        <span className="max-w-28 shrink-0 text-[13px] text-muted-foreground sm:w-28">Owner</span>
        <span className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2 text-right text-sm font-semibold text-foreground">
          {hidden ? (
            <span className="text-[13px]">{status}</span>
          ) : boat.ownerAccountId ? (
            <Link
              href={`/admin/directory/owners/${boat.ownerAccountId}`}
              className="underline-offset-4 hover:underline"
            >
              {name}
            </Link>
          ) : (
            <span>{name}</span>
          )}
          {phone ? (
            <CopyableText
              value={formatPhoneNumberForDisplay(phone)}
              label="phone"
              className="text-sm font-normal text-muted-foreground"
            />
          ) : null}
        </span>
        {trailing}
      </div>
      {!hidden || actions.length > 0 ? (
        <div
          className={cn(
            "flex flex-wrap items-center justify-end gap-x-2 gap-y-1.5 pb-1.5 text-right text-[13px]",
            indent
          )}
        >
          {hidden ? null : status}
          {actions}
        </div>
      ) : null}
      {note ? (
        <p className={cn("pb-1.5 text-right text-xs text-muted-foreground", indent)}>{note}</p>
      ) : null}
    </div>
  );
}
