import type { ChatThread } from "@/features/chat/chat.types";
import { ArrowLink } from "@/features/profile/components/ArrowLink";
import { relativeDeparture } from "@/features/profile/trip-presentation";
import type { CheckoutReturn, MyTripVM } from "@/features/trips/my-trips.types";
import { BeforeYouGoCard } from "./BeforeYouGoCard";
import { CaptainCard } from "./CaptainCard";
import { CheckoutReturnBanner } from "./CheckoutReturnBanner";
import { GettingThereCard } from "./GettingThereCard";
import { tripBar } from "./guest-status";
import { HelpCard } from "./HelpCard";
import { MessagesCard } from "./MessagesCard";
import { PriceCard } from "./PriceCard";
import { TripActionBar } from "./TripActionBar";
import { TripFactsCard } from "./TripFactsCard";
import { TripNextSteps, TripStatus } from "./TripStatusCard";

/** A section of the main column after the first: a hairline over it, then room. */
const ruled = "border-t border-border pt-8";

/**
 * The guest's trip page (/profile/trips/[id]), on the white page. It is also
 * what a guest lands on after paying or sending a request, so it opens with
 * where the trip stands:
 * - the top: the status as the page's title, one sentence, what a payment
 *   just did (back from checkout), and the one next action;
 * - the main column, in sections split by hairlines: the trip (each boat,
 *   its date, time and guests, the confirmation code), what happens next,
 *   its messages with the KOS team, the captain and where to meet, and what
 *   to know before the day (gratuity not included, rule 4.3);
 * - the side, sticky: the price card with Pay (#pay, the page's one card),
 *   then help.
 * Each thing is said once. On a phone it's one column in that order, the
 * price after the messages, with a bar along the bottom for the one thing to
 * do next.
 */
export function MyTripPage({
  trip,
  messages,
  viewer,
  checkout,
  now,
}: {
  trip: MyTripVM;
  /** The trip's thread with the KOS team; null while the trip is still in checkout. */
  messages: ChatThread | null;
  viewer: { email: string; emailVerified: boolean };
  /** Back from Stripe (?paid=): what the return found. */
  checkout: { sessionId: string; result: CheckoutReturn } | null;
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

      <TripStatus trip={trip} now={now} messagesHref={messagesHref} className="mt-6">
        {checkout ? (
          <CheckoutReturnBanner
            tripId={trip.tripId}
            sessionId={checkout.sessionId}
            initial={checkout.result}
            className="mt-4"
          />
        ) : null}
      </TripStatus>

      <div className="mt-10 flex flex-col gap-8 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-16">
        <div className="max-lg:contents lg:flex lg:flex-col lg:gap-8">
          <TripFactsCard trip={trip} countdown={countdown} className="max-lg:order-1" />
          <TripNextSteps trip={trip} now={now} className={`${ruled} max-lg:order-2`} />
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
