import type { ChatThread } from "@/features/chat/chat.types";
import { ArrowLink } from "@/features/profile/components/ArrowLink";
import { relativeDeparture } from "@/features/profile/trip-presentation";
import type { CheckoutReturn, MyTripVM } from "@/features/trips/my-trips.types";
import { Notice } from "@/shared/components/blocks/notice";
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

/** A section of the main column after the first: a hairline over it, then room. */
const ruled = "border-t border-border pt-8";

/**
 * The guest's trip page (/profile/trips/[id]), a reservation on the white
 * page:
 * - the header: the boat's photo, then the boat with its status tag, when
 *   and how many;
 * - the main column, in sections split by hairlines: where it stands and
 *   what happens next, the trip's facts, its messages with the KOS team, the
 *   captain and where to meet, what to know before the day (gratuity not
 *   included, rule 4.3), the boat;
 * - the side, sticky: the price card with Pay (#pay, the page's one card),
 *   then help.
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
  const messagesHref = trip.inCheckout ? "/faq#contact" : `/profile/messages/${trip.tripId}`;
  const bar = tripBar(trip, { emailVerified: viewer.emailVerified, countdown });
  const captained = trip.boats.some((b) => b.captain !== null);

  return (
    // The frame leaves room under the footer for the phone's bar (ProfileFrame).
    <article>
      <ArrowLink href="/profile/trips" direction="back">
        My trips
      </ArrowLink>

      {checkout ? (
        <CheckoutReturnBanner
          tripId={trip.tripId}
          sessionId={checkout.sessionId}
          initial={checkout.result}
          className="mt-6"
        />
      ) : null}
      {requested && trip.stage === "REQUESTED" ? (
        // A thank-you only: the status below says what happens next.
        <Notice role="status" tone="success" title="Thanks, your request is in" className="mt-6" />
      ) : null}

      <TripHero trip={trip} countdown={countdown} className="mt-6" />

      <div className="mt-10 flex flex-col gap-8 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-16">
        <div className="max-lg:contents lg:flex lg:flex-col lg:gap-8">
          <TripStatusCard
            trip={trip}
            now={now}
            messagesHref={messagesHref}
            className="max-lg:order-1"
          />
          <TripFactsCard trip={trip} className={`${ruled} max-lg:order-2`} />
          {messages ? (
            <MessagesCard thread={messages} className={`${ruled} max-lg:order-3`} />
          ) : null}
          {done ? (
            // After the trip, the captain who sailed it; never a dock or a promise.
            trip.stage === "COMPLETED" && captained ? (
              <section className={`${ruled} max-lg:order-5`}>
                <CaptainCard boats={trip.boats} />
              </section>
            ) : null
          ) : (
            <section className={`${ruled} grid gap-8 max-lg:order-5 md:grid-cols-2`}>
              <CaptainCard boats={trip.boats} />
              <GettingThereCard trip={trip} now={now} />
            </section>
          )}
          {done ? null : <BeforeYouGoCard trip={trip} className={`${ruled} max-lg:order-6`} />}
          {trip.boats.length > 0 ? (
            <BoatCard boats={trip.boats} className={`${ruled} max-lg:order-7`} />
          ) : null}
        </div>
        <div className="max-lg:contents lg:sticky lg:top-[calc(var(--header-h)+2rem)]">
          <PriceCard trip={trip} viewer={viewer} className="max-lg:order-4" />
          <HelpCard messagesHref={messagesHref} className="max-lg:order-8 lg:mt-8" />
        </div>
      </div>

      {bar ? <TripActionBar tripId={trip.tripId} bar={bar} /> : null}
    </article>
  );
}
