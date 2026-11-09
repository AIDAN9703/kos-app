import type { ChatThread } from "@/features/chat/chat.types";
import { ArrowLink } from "@/features/profile/components/ArrowLink";
import { ProfileCard } from "@/features/profile/components/ProfileCard";
import { relativeDeparture } from "@/features/profile/trip-presentation";
import type { CheckoutReturn, MyTripVM } from "@/features/trips/my-trips.types";
import { BeforeYouGoCard } from "./BeforeYouGoCard";
import { BoatCard } from "./BoatCard";
import { CaptainCard } from "./CaptainCard";
import { CheckoutReturnBanner } from "./CheckoutReturnBanner";
import { GettingThereCard } from "./GettingThereCard";
import { tripBar } from "./guest-status";
import { HelpCard } from "./HelpCard";
import { MessagesCard } from "./MessagesCard";
import { PriceCard } from "./PriceCard";
import { TripActionBar } from "./TripActionBar";
import { TripFactsCard } from "./TripFactsCard";
import { TripHero } from "./TripHero";
import { TripStatusCard } from "./TripStatusCard";

/**
 * The guest's trip page (/profile/trips/[id]), a reservation:
 * - the photo header: the trip number, the boat, when and how many;
 * - the main column: where it stands and what happens next, the trip's
 *   facts, its messages with the KOS team, the captain and where to meet,
 *   what to know before the day (gratuity not included, rule 4.3), the boat;
 * - the side, sticky: the price as a receipt with Pay (#pay), then help.
 * On a phone it's one column in that order, the price after the messages,
 * with a bar along the bottom for the one thing to do next. Just after a
 * request is sent, a thank-you sits above it all.
 */
export function MyTripPage({
  trip,
  messages,
  viewer,
  checkout,
  requested = false,
  now,
}: {
  trip: MyTripVM;
  /** The trip's thread with the KOS team; null while the trip is still in checkout. */
  messages: ChatThread | null;
  viewer: { email: string; emailVerified: boolean };
  /** Back from Stripe (?paid=): what the return found. */
  checkout: { sessionId: string; result: CheckoutReturn } | null;
  /** Just sent from the booking page (?requested=1). */
  requested?: boolean;
  /** When the page was read: every "today", countdown and due word is against it. */
  now: Date;
}) {
  const closed = trip.stage === "LOST" || trip.stage === "CANCELLED";
  const done = closed || trip.stage === "COMPLETED";
  const countdown = done ? null : relativeDeparture(trip, now);
  const messagesHref = trip.inCheckout ? "/contact" : `/profile/messages/${trip.tripId}`;
  const bar = tripBar(trip, { emailVerified: viewer.emailVerified, countdown });
  const captained = trip.boats.some((b) => b.captain !== null);

  return (
    // The frame leaves room under the footer for the phone's bar (ProfileFrame).
    <article className="flex flex-col gap-5 lg:pb-12">
      <ArrowLink href="/profile/trips" direction="back" className="self-start">
        My trips
      </ArrowLink>

      {checkout ? (
        <CheckoutReturnBanner
          tripId={trip.tripId}
          sessionId={checkout.sessionId}
          initial={checkout.result}
        />
      ) : null}
      {requested && trip.stage === "REQUESTED" ? (
        // A thank-you only: the status card below says what happens next.
        <div role="status">
          <ProfileCard>
            <p className="text-base font-semibold text-primary">Thanks, your request is in</p>
          </ProfileCard>
        </div>
      ) : null}

      <TripHero trip={trip} countdown={countdown} />

      <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-8">
        <div className="max-lg:contents lg:flex lg:flex-col lg:gap-5">
          <TripStatusCard
            trip={trip}
            now={now}
            messagesHref={messagesHref}
            className="max-lg:order-1"
          />
          <TripFactsCard trip={trip} className="max-lg:order-2" />
          {messages ? <MessagesCard thread={messages} className="max-lg:order-3" /> : null}
          {done ? (
            // After the trip, the captain who sailed it; never a dock or a promise.
            trip.stage === "COMPLETED" && captained ? (
              <CaptainCard boats={trip.boats} className="max-lg:order-5" />
            ) : null
          ) : (
            <div className="grid gap-5 max-lg:order-5 md:grid-cols-2">
              <CaptainCard boats={trip.boats} />
              <GettingThereCard trip={trip} now={now} />
            </div>
          )}
          {done ? null : <BeforeYouGoCard trip={trip} className="max-lg:order-6" />}
          {trip.boats.length > 0 ? (
            <BoatCard boats={trip.boats} className="max-lg:order-7" />
          ) : null}
        </div>
        <div className="max-lg:contents lg:sticky lg:top-[calc(var(--header-h)+1.5rem)] lg:flex lg:flex-col lg:gap-5">
          <PriceCard trip={trip} viewer={viewer} className="max-lg:order-4" />
          <HelpCard messagesHref={messagesHref} className="max-lg:order-8" />
        </div>
      </div>

      {bar ? <TripActionBar tripId={trip.tripId} bar={bar} /> : null}
    </article>
  );
}
