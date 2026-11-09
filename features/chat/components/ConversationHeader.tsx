import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { BoatPhoto } from "@/features/profile/components/BoatPhoto";
import { TripStatusBadge } from "@/features/profile/components/trips/TripStatusBadge";
import { dueDateLabel, myTripHref } from "@/features/profile/trip-presentation";
import type { MyTripVM } from "@/features/trips/my-trips.types";
import { formatBoatWhen } from "@/features/trips/trip-presentation";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money/cents";
import { payNowOf } from "@/shared/money/trip-money";

/**
 * The top of a conversation in the guest's Messages: which trip it's about
 * (the boat's photo and name, the trip's number, day and time, its status)
 * and View trip; on a phone, the way back to the list. While something can
 * be paid, a second line says what and when ("Balance $519.95 · was due
 * Nov 5", red once it's overdue) with Pay, which opens the trip's price.
 */
export function ConversationHeader({ trip }: { trip: MyTripVM }) {
  const first = trip.boats[0] ?? null;
  const title =
    trip.boats.length > 1 ? `${trip.boatName} + ${trip.boats.length - 1} more` : trip.boatName;
  const when = first
    ? formatBoatWhen(first.startsAt, first.endsAt, trip.timezone, { tight: true })
    : "Date to be confirmed";
  const tripHref = myTripHref(trip.tripId);
  const status = (
    <TripStatusBadge
      trip={{ stage: trip.stage, balanceCents: trip.balanceCents, overdue: trip.overdue }}
    />
  );

  return (
    <header className="shrink-0 border-b border-slate-200/80 px-4 py-3 sm:px-5">
      <div className="flex items-center gap-3">
        <Link
          href="/profile/messages"
          aria-label="Back to messages"
          className="-ml-2 flex size-10 shrink-0 items-center justify-center rounded-full text-primary transition-colors hover:bg-slate-100 lg:hidden"
        >
          <ArrowLeft className="size-5" />
        </Link>
        <BoatPhoto
          src={first?.image ?? trip.image}
          alt=""
          sizes="48px"
          className="size-12 shrink-0 rounded-xl"
        />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="truncate text-base font-semibold text-primary">
              {title || "Your trip"}
            </h2>
            <span className="max-sm:hidden">{status}</span>
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <span className="sm:hidden">{status}</span>
            <p className="truncate text-[13px] text-slate-500">
              {trip.tripRef} · {when}
            </p>
          </div>
        </div>
        <Button asChild variant="soft" size="pill-sm" className="shrink-0 max-lg:h-10">
          <Link href={tripHref}>View trip</Link>
        </Button>
      </div>
      {trip.canPay ? (
        <div className="mt-3 flex items-center justify-between gap-3 border-t border-slate-200/80 pt-3">
          <p
            className={cn(
              "min-w-0 text-[13px]",
              trip.overdue ? "font-semibold text-destructive" : "text-slate-600"
            )}
          >
            {payWords(trip)}
          </p>
          <Button asChild size="pill-sm" className="shrink-0 max-lg:h-10">
            <Link href={`${tripHref}#pay`}>Pay</Link>
          </Button>
        </div>
      ) : null}
    </header>
  );
}

/** What's to pay: what reserves a quoted trip (as its Pay asks), else the balance and its due date. */
function payWords(trip: MyTripVM): string {
  const { money } = trip;
  const offer = trip.stage === "QUOTED" ? payNowOf(money.options) : null;
  if (offer) return `Pay ${formatCents(offer.amountCents)} to reserve your date`;
  const balance = `Balance ${formatCents(trip.balanceCents)}`;
  if (!money.dueDate) return balance;
  return `${balance} · ${trip.overdue ? "was due" : "due"} ${dueDateLabel(money.dueDate)}`;
}
