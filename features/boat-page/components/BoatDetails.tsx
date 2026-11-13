import { Anchor, CalendarCheck, Fuel, MessageCircle, Zap, type LucideIcon } from "lucide-react";

import type { PublicBoat } from "@/features/boats/boat.types";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money";
import { BoatLocationMap } from "./BoatLocationMap";
import { AskAboutBoat } from "./BoatQuestionForm";
import { FoldedText, OfferList } from "./ShowMore";

/** The boat's type in a sentence: "Yacht charter in Miami Beach". */
export const BOAT_KIND: Record<PublicBoat["category"], string> = {
  YACHT: "Yacht",
  SAILBOAT: "Sailboat",
  PONTOON: "Pontoon",
  FISHING: "Fishing boat",
  SPEEDBOAT: "Speedboat",
  HOUSEBOAT: "Houseboat",
  JET_SKI: "Jet ski",
  OTHER: "Boat",
};

/** The first highlight: how the boat is booked. */
const HOW_TO_BOOK: Record<
  "instant" | "request" | "ask",
  { icon: LucideIcon; title: string; body: string }
> = {
  instant: {
    icon: Zap,
    title: "Instant Book",
    body: "Pick your time and pay to reserve your date straight away.",
  },
  request: {
    icon: CalendarCheck,
    title: "Request to book",
    body: "We check your date with the owner, then send you a link to pay. Nothing is charged before that.",
  },
  ask: {
    icon: MessageCircle,
    title: "Ask us about this boat",
    body: "It isn't bookable online yet. Send a question and we'll reply within 24 hours.",
  },
};

const DEFAULT_CANCELLATION =
  "Cancellations are handled case by case. We'll always work with you to find a solution, bad weather and safety concerns included.";

/** "48 hours", or "2 days" for whole days. */
function noticeLabel(hours: number): string {
  const days = hours / 24;
  if (hours >= 24 && Number.isInteger(days)) return `${days} day${days === 1 ? "" : "s"}`;
  return `${hours} hour${hours === 1 ? "" : "s"}`;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-border py-8">
      <h2 className="mb-5 text-heading font-semibold text-foreground">{title}</h2>
      {children}
    </section>
  );
}

/** A titled paragraph in "Things to know". */
function Note({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-[15px] font-semibold text-foreground">{title}</h3>
      <div className="mt-2 space-y-1.5 text-sm leading-6 whitespace-pre-line text-foreground/70">
        {children}
      </div>
    </div>
  );
}

/**
 * Everything the boat page says under its photos, beside the booking card:
 * what the boat is, how booking it works, the description, what's aboard,
 * its specifications, and what to know before the day. A section with
 * nothing to say isn't shown.
 */
export default function BoatDetails({
  boat,
  title,
  booking,
}: {
  boat: PublicBoat;
  /** The boat's name as the page shows it. */
  title: string;
  /** How this boat is booked today: paid for now, by request, or not online yet. */
  booking: "instant" | "request" | "ask";
}) {
  const facts = [
    boat.capacity ? `Up to ${boat.capacity} guests` : null,
    boat.lengthFt ? `${boat.lengthFt} ft` : null,
    boat.sleeps ? `Sleeps ${boat.sleeps}` : null,
    boat.yearBuilt ? `Built ${boat.yearBuilt}` : null,
  ].filter(Boolean);

  const highlights: { icon: LucideIcon; title: string; body: string }[] = [
    HOW_TO_BOOK[booking],
    {
      icon: Anchor,
      title: "Captain and crew included",
      body: "They run the boat, so everyone aboard gets to enjoy the day.",
    },
    ...(boat.fuelIncluded
      ? [{ icon: Fuel, title: "Fuel included", body: "No fuel charge on top of the price." }]
      : []),
  ];

  // "Standard features" is a filler line many boats carry: it says nothing, so it isn't shown.
  const features = (boat.features ?? []).filter(
    (feature) => feature.trim().toLowerCase() !== "standard features"
  );
  const safety = boat.safetyEquipment ?? [];
  const specs = [
    { label: "Make", value: boat.make },
    { label: "Model", value: boat.model },
    { label: "Year built", value: boat.yearBuilt },
    { label: "Length", value: boat.lengthFt ? `${boat.lengthFt} ft` : null },
    { label: "Capacity", value: boat.capacity ? `${boat.capacity} guests` : null },
    { label: "Sleeps", value: boat.sleeps ? `${boat.sleeps} guests` : null },
    { label: "Bathrooms", value: boat.bathrooms },
  ].filter((spec) => spec.value !== null && spec.value !== undefined && spec.value !== "");

  const bookingNotes = [
    boat.minRentalHours ? `${boat.minRentalHours}-hour minimum` : null,
    boat.advanceNoticeHours ? `Book at least ${noticeLabel(boat.advanceNoticeHours)} ahead` : null,
    "Pay by card or bank account",
    boat.cleaningFeeCents
      ? `${formatCents(boat.cleaningFeeCents, { showZeroCents: false })} cleaning fee, already in the price`
      : null,
    "Gratuity for the crew isn't included",
  ].filter((line): line is string => line !== null);
  const onTheDay = [
    { title: "House rules", body: boat.rules?.trim() },
    { title: "Departure and dock", body: boat.dockInfo?.trim() },
    { title: "Parking", body: boat.parkingInfo?.trim() },
  ].filter((note) => note.body);

  return (
    <article>
      <header className="pb-6">
        <h2 className="text-heading font-semibold text-foreground">
          {BOAT_KIND[boat.category]} charter{boat.locationLabel ? ` in ${boat.locationLabel}` : ""}
        </h2>
        {facts.length > 0 ? (
          <p className="mt-1 text-base text-foreground/70">{facts.join(" · ")}</p>
        ) : null}
      </header>

      <ul className="space-y-5 border-t border-border py-6">
        {highlights.map(({ icon: Icon, title, body }) => (
          <li key={title} className="flex gap-5">
            <Icon
              className="mt-0.5 size-6 shrink-0 text-foreground"
              strokeWidth={1.5}
              aria-hidden
            />
            <div>
              <p className="text-base font-semibold text-foreground">{title}</p>
              <p className="text-sm leading-6 text-foreground/65">{body}</p>
            </div>
          </li>
        ))}
      </ul>

      {boat.description?.trim() ? (
        <section className="border-t border-border py-8">
          <FoldedText text={boat.description.trim()} />
        </section>
      ) : null}

      {features.length > 0 || safety.length > 0 ? (
        <Section title="What this boat offers">
          {features.length > 0 ? <OfferList items={features} /> : null}
          {safety.length > 0 ? (
            <div className={features.length > 0 ? "mt-8" : undefined}>
              <h3 className="mb-3 text-[15px] font-semibold text-foreground">Safety equipment</h3>
              <OfferList items={safety} />
            </div>
          ) : null}
        </Section>
      ) : null}

      {specs.length > 0 ? (
        <Section title="The boat">
          <dl className="grid grid-cols-1 gap-x-10 sm:grid-cols-2">
            {specs.map((spec) => (
              <div
                key={spec.label}
                className="flex items-baseline justify-between gap-4 border-b border-border py-3 text-[15px]"
              >
                <dt className="text-foreground/65">{spec.label}</dt>
                <dd className="text-right font-semibold text-foreground">{spec.value}</dd>
              </div>
            ))}
          </dl>
        </Section>
      ) : null}

      <Section title="Things to know">
        <div
          className={cn(
            "grid grid-cols-1 gap-8 sm:grid-cols-2",
            onTheDay.length > 0 && "lg:grid-cols-3"
          )}
        >
          <Note title="Booking">
            {bookingNotes.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </Note>
          <Note title="Cancellation policy">
            <p>{boat.cancellationPolicy?.trim() || DEFAULT_CANCELLATION}</p>
          </Note>
          {onTheDay.map((note) => (
            <Note key={note.title} title={note.title}>
              <p>{note.body}</p>
            </Note>
          ))}
        </div>
      </Section>

      {boat.latitude !== null && boat.longitude !== null ? (
        <Section title="Where you'll board">
          <BoatLocationMap latitude={boat.latitude} longitude={boat.longitude} />
          <p className="mt-4 text-[15px] leading-6 text-foreground/70">
            We send the exact dock and where to park before your trip.
          </p>
        </Section>
      ) : null}

      {/* A boat that isn't bookable online already has the question form in place of the booking card. */}
      {booking === "ask" ? null : (
        <Section title="Have a question?">
          <p className="mb-4 text-[15px] leading-6 text-foreground/70">
            Ask about the boat, a date, or something special you have in mind. We reply within 24
            hours.
          </p>
          <AskAboutBoat boatId={boat.id} boatName={title} />
        </Section>
      )}
    </article>
  );
}
