import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money/cents";
import {
  TRIP_TONE_CLASSES,
  dueDateLabel,
  myTripHref,
  tripDate,
  type TripTone,
} from "../../trip-presentation";
import type { MyTripCard } from "@/features/trips/my-trips.types";
import type { AttentionItem } from "../../profile.types";
import { Section } from "../Section";
import { surfaceInteractive } from "../surface";

/**
 * Trips waiting on the customer, as a row of small cards: a trip ready to
 * book, or a balance to pay. Hidden when there's nothing to do.
 */
export function TodoCards({ items }: { items: AttentionItem[] }) {
  if (items.length === 0) return null;
  return (
    <Section id="to-do" title="To do">
      <ul className="grid gap-3 sm:grid-cols-2">
        {items.map((item) => {
          const card = describe(item);
          return (
            <li key={card.key}>
              <Link
                href={card.href}
                className={`group flex h-full flex-col p-5 ${surfaceInteractive}`}
              >
                <span
                  className={cn(
                    "self-start rounded-full px-2.5 py-0.5 text-xs font-semibold",
                    TRIP_TONE_CLASSES[card.tone]
                  )}
                >
                  {card.chip}
                </span>
                <p className="mt-3 font-semibold leading-snug text-primary">{card.title}</p>
                <p className="mt-1 text-sm leading-6 text-slate-500">{card.detail}</p>
                <span className="mt-auto inline-flex items-center gap-1.5 pt-4 text-sm font-semibold text-primary">
                  {card.cta}
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/** What reserving the date takes: the deposit, or the full price inside the balance window. */
function payToBookWords(payNow: MyTripCard["payNow"]): string {
  if (!payNow) return "Pay to reserve your date.";
  return payNow.option === "DEPOSIT"
    ? `Pay the ${formatCents(payNow.amountCents)} deposit to reserve your date.`
    : `Pay ${formatCents(payNow.amountCents)} to reserve your date.`;
}

function describe(item: AttentionItem): {
  key: string;
  chip: string;
  tone: TripTone;
  title: string;
  detail: string;
  cta: string;
  href: string;
} {
  switch (item.kind) {
    case "pay_to_book":
      return {
        key: `book-${item.trip.tripId}`,
        chip: "Ready to book",
        tone: "accent",
        title: item.trip.boatName,
        detail: `${tripDate(item.trip)} · ${payToBookWords(item.trip.payNow)}`,
        cta: "Pay to book",
        href: myTripHref(item.trip.tripId),
      };
    case "balance":
      return {
        key: `balance-${item.trip.tripId}`,
        chip: "Balance due",
        tone: "warning",
        title: `${formatCents(item.trip.balanceCents)} · ${item.trip.boatName}`,
        detail: item.trip.dueDate
          ? `${tripDate(item.trip)} · Due by ${dueDateLabel(item.trip.dueDate)}.`
          : `${tripDate(item.trip)} · Due before the trip.`,
        cta: "Pay the balance",
        href: myTripHref(item.trip.tripId),
      };
  }
}
