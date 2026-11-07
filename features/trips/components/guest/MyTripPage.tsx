import Image from "next/image";
import Link from "next/link";
import { formatInTimeZone } from "date-fns-tz";
import { format, parseISO } from "date-fns";
import { Anchor, CalendarDays, MapPin, MessageSquareText, Sparkles, Users } from "lucide-react";

import type { ChatThread } from "@/features/chat/chat.types";
import { ThreadView } from "@/features/chat/components/ThreadView";
import { PayTripPanel } from "@/features/payments/components/guest/PayTripPanel";
import { ArrowLink } from "@/features/profile/components/ArrowLink";
import { BillingPortalButton } from "@/features/profile/components/BillingPortalButton";
import { surface } from "@/features/profile/components/surface";
import { TripStatusBadge } from "@/features/profile/components/trips/TripStatusBadge";
import { TRIP_FALLBACK_IMAGE } from "@/features/profile/trip-presentation";
import type { CheckoutReturn, MyTripVM } from "@/features/trips/my-trips.types";
import { formatBoatWhen, PAYMENT_METHOD_LABELS } from "@/features/trips/trip-presentation";
import { Button } from "@/shared/components/ui/button";
import { STRIPE_PAYMENT_METHODS, type PaymentMethod } from "@/shared/domain/values";
import { formatCents } from "@/shared/money/cents";
import { CheckoutReturnBanner } from "./CheckoutReturnBanner";
import { guestNextStep } from "./guest-status";

/**
 * The guest's trip page (/profile/trips/[id]), in the booking-page layout:
 * - the header: the trip number above the boat's name, and one status line
 *   with the next step (no stepper);
 * - the trip on the left (each boat: when, guests, where to meet; the
 *   occasion and notes; the messages with the KOS team, the trip's updates
 *   among them; what to know, gratuity not included, rule 4.3);
 * - the price in the right rail: every line, the service fee among them
 *   (rule 4.1), what's paid, the balance and when it's due, and Pay; then
 *   each payment and refund, adding up to what's paid.
 */

const STRIPE_METHODS: readonly PaymentMethod[] = STRIPE_PAYMENT_METHODS;
export function MyTripPage({
  trip,
  messages,
  viewer,
  checkout,
  requested = false,
}: {
  trip: MyTripVM;
  /** The trip's thread with the KOS team; null while the trip is still in checkout. */
  messages: ChatThread | null;
  viewer: { email: string; emailVerified: boolean };
  /** Back from Stripe (?paid=): what the return found. */
  checkout: { sessionId: string; result: CheckoutReturn } | null;
  /** Just sent from the booking page (?requested=1). */
  requested?: boolean;
}) {
  const { money } = trip;
  const title =
    trip.boats.length > 1 ? `${trip.boatName} + ${trip.boats.length - 1} more` : trip.boatName;
  // The card portal knows only Stripe payments (a bank debit still clearing is one).
  const paidAtStripe = trip.payments.some(
    (p) => p.state === "PROCESSING" || (p.method !== null && STRIPE_METHODS.includes(p.method))
  );

  return (
    <article className="space-y-8">
      <ArrowLink href="/profile/trips" direction="back">
        All trips
      </ArrowLink>

      {checkout ? (
        <CheckoutReturnBanner
          tripId={trip.tripId}
          sessionId={checkout.sessionId}
          initial={checkout.result}
        />
      ) : null}
      {requested && trip.stage === "REQUESTED" ? (
        <div role="status" className="rounded-2xl bg-slate-100 px-5 py-4">
          <p className="font-semibold text-primary">Request sent</p>
          <p className="mt-1 text-sm text-slate-600">
            We&apos;ll check the date with the owner and email you the link to pay. Nothing is
            charged until then.
          </p>
        </div>
      ) : null}

      {/* Header: the number above the name, then the status line. */}
      <header className="space-y-4">
        <div className="relative aspect-[16/9] overflow-hidden rounded-2xl bg-slate-100 sm:aspect-[21/9]">
          <Image
            src={trip.image || TRIP_FALLBACK_IMAGE}
            alt={trip.boatName}
            fill
            priority
            className="object-cover"
            sizes="(max-width: 1024px) 100vw, 880px"
          />
          <div className="absolute inset-0 bg-linear-to-t from-black/70 via-black/15 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-5 sm:p-7">
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-white/80">
              {trip.tripRef}
            </p>
            <h1 className="mt-1 text-2xl font-black tracking-tight text-white drop-shadow-md sm:text-3xl">
              {title}
            </h1>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <TripStatusBadge trip={trip} />
          <p className="text-[15px] leading-6 text-slate-700">{guestNextStep(trip)}</p>
        </div>
      </header>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_340px]">
        {/* Trip */}
        <div className="space-y-8">
          <section aria-labelledby="trip-heading" className="space-y-4">
            <h2 id="trip-heading" className="text-lg font-bold text-primary">
              Trip details
            </h2>
            {trip.boats.map((boat) => (
              <div key={`${boat.boatId}-${boat.startsAt.toISOString()}`} className="space-y-1">
                {trip.boats.length > 1 ? (
                  <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-muted-foreground">
                    {boat.name}
                  </p>
                ) : null}
                <dl className="divide-y divide-gray-200 border-y border-gray-200">
                  <Fact icon={CalendarDays} label="When">
                    {formatBoatWhen(boat.startsAt, boat.endsAt, trip.timezone, {
                      year: true,
                      zone: true,
                    })}
                  </Fact>
                  <Fact icon={Users} label="Guests">
                    {boat.guestCount} {boat.guestCount === 1 ? "guest" : "guests"} · Captain
                    included
                  </Fact>
                  <Fact icon={MapPin} label="Meet at">
                    {boat.pickupLocation ||
                      boat.dockInfo ||
                      "We'll send the dock with your trip details"}
                  </Fact>
                </dl>
                <div className="pt-2">
                  <Button asChild variant="soft" size="sm">
                    <Link href={`/boats/${boat.boatId}`}>
                      <Anchor />
                      View boat
                    </Link>
                  </Button>
                </div>
              </div>
            ))}
            {trip.occasion || trip.guestNotes ? (
              <dl className="divide-y divide-gray-200 border-y border-gray-200">
                {trip.occasion ? (
                  <Fact icon={Sparkles} label="Occasion">
                    {trip.occasion}
                  </Fact>
                ) : null}
                {trip.guestNotes ? (
                  <Fact icon={MessageSquareText} label="Your notes">
                    <span className="whitespace-pre-line">{trip.guestNotes}</span>
                  </Fact>
                ) : null}
              </dl>
            ) : null}
          </section>

          {messages ? (
            <section
              id="messages"
              aria-labelledby="messages-heading"
              className="scroll-mt-28 space-y-4"
            >
              <h2 id="messages-heading" className="text-lg font-bold text-primary">
                Messages
              </h2>
              <div className={`overflow-hidden pt-5 ${surface}`}>
                <ThreadView
                  thread={messages}
                  empty="Questions about this trip? Message the KOS Yachts team here."
                />
              </div>
            </section>
          ) : null}

          <section aria-labelledby="know-heading" className="space-y-2">
            <h2 id="know-heading" className="text-lg font-bold text-primary">
              Good to know
            </h2>
            <ul className="space-y-2 text-[15px] leading-7 text-slate-700">
              <li>Every KOS Yachts charter has a licensed captain on board.</li>
              <li>
                Your trip details, with where to meet and what to bring, arrive 48 hours before you
                sail.
              </li>
              <li>{trip.gratuityNote}</li>
            </ul>
            {messages ? null : (
              <p className="pt-2 text-sm text-slate-500">
                Questions about this trip?{" "}
                <Link href="/contact" className="font-semibold text-primary hover:underline">
                  Contact us
                </Link>
                .
              </p>
            )}
          </section>
        </div>

        {/* Price, in the right rail */}
        <aside
          className={`space-y-5 p-5 sm:p-6 lg:sticky lg:top-[calc(var(--header-h)+2.5rem)] lg:self-start ${surface}`}
        >
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-muted-foreground">
            Price
          </h2>
          {trip.lines.length > 0 ? (
            <dl className="space-y-2 text-sm">
              {trip.lines.map((line, i) => (
                <Row key={`${line.label}-${i}`} label={line.label} cents={line.amountCents} />
              ))}
              <Row label="Total" cents={money.totalCents} strong divided />
              {money.refundedCents > 0 ? (
                <Row label="Refunded" cents={-money.refundedCents} />
              ) : null}
              {money.paidCents > 0 || trip.stage !== "REQUESTED" ? (
                <Row label="Paid" cents={money.paidCents} />
              ) : null}
              {money.clearingCents > 0 ? (
                <Row label="Clearing" cents={money.clearingCents} />
              ) : null}
              {trip.stage !== "CANCELLED" && trip.stage !== "LOST" ? (
                <Row
                  label={
                    money.balanceCents > 0 && money.dueDate
                      ? `Balance, due ${format(parseISO(money.dueDate), "MMM d")}`
                      : "Balance"
                  }
                  cents={money.balanceCents}
                  strong
                />
              ) : null}
            </dl>
          ) : (
            <p className="text-sm leading-6 text-slate-600">
              We&apos;re pricing your trip. The total, with everything included, appears here and in
              your email.
            </p>
          )}

          {trip.canPay ? (
            <PayTripPanel
              tripId={trip.tripId}
              options={money.options}
              dueDate={money.dueDate}
              email={viewer.email}
              emailVerified={viewer.emailVerified}
              initialOption={trip.openCheckoutOption}
              finishing={trip.inCheckout}
            />
          ) : null}

          {trip.payments.length > 0 || trip.refunds.length > 0 ? (
            <div className="space-y-2 border-t border-gray-200 pt-4">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-muted-foreground">
                Payments
              </h3>
              <ul className="space-y-1.5 text-sm">
                {trip.payments.map((p, i) => (
                  <li key={i} className="flex items-baseline justify-between gap-3">
                    <span className="text-slate-600">
                      {p.receivedAt
                        ? formatInTimeZone(p.receivedAt, trip.timezone, "MMM d")
                        : "Clearing"}
                      {p.method ? ` · ${PAYMENT_METHOD_LABELS[p.method]}` : ""}
                    </span>
                    <span className="tabular-nums text-slate-800">
                      {formatCents(p.amountCents)}
                    </span>
                  </li>
                ))}
                {trip.refunds.map((r, i) => (
                  <li key={`refund-${i}`} className="flex items-baseline justify-between gap-3">
                    <span className="text-slate-600">
                      {r.dispute
                        ? "Card dispute"
                        : r.status === "PENDING"
                          ? "Refund on its way"
                          : "Refund"}
                      {r.refundedAt
                        ? ` · ${formatInTimeZone(r.refundedAt, trip.timezone, "MMM d")}`
                        : ""}
                    </span>
                    <span className="tabular-nums text-slate-800">
                      {formatCents(-r.amountCents)}
                    </span>
                  </li>
                ))}
              </ul>
              {paidAtStripe ? (
                <div className="pt-2">
                  <BillingPortalButton />
                </div>
              ) : null}
            </div>
          ) : null}
        </aside>
      </div>
    </article>
  );
}

function Fact({
  icon: Icon,
  label,
  children,
}: {
  icon: typeof CalendarDays;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-4 py-3.5">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
      <dt className="w-24 shrink-0 text-sm text-slate-500">{label}</dt>
      <dd className="text-[15px] text-slate-800">{children}</dd>
    </div>
  );
}

function Row({
  label,
  cents,
  strong = false,
  divided = false,
}: {
  label: string;
  cents: number;
  strong?: boolean;
  /** A hairline above the row: the total sets itself apart from the lines it sums. */
  divided?: boolean;
}) {
  return (
    <div
      className={`flex items-baseline justify-between gap-4 ${divided ? "border-t border-gray-200 pt-2" : ""}`}
    >
      <dt className={strong ? "font-semibold text-primary" : "text-slate-600"}>{label}</dt>
      <dd className={`tabular-nums ${strong ? "font-semibold text-primary" : "text-slate-800"}`}>
        {formatCents(cents)}
      </dd>
    </div>
  );
}
