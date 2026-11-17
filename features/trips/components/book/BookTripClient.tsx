"use client";

import { useId, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, Loader2 } from "lucide-react";

import {
  quoteBoatPriceAction,
  requestToBookAction,
  startInstantBookAction,
} from "@/features/payments/checkout.actions";
import { TermsTick } from "@/features/trips/components/guest/TermsTick";
import type { BoatQuote } from "@/features/trips/my-trips.types";
import { Button } from "@/shared/components/ui/button";
import { Checkbox } from "@/shared/components/ui/checkbox";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { PriceLines } from "@/shared/components/ui/price-lines";
import { Section } from "@/shared/components/ui/section";
import { Textarea } from "@/shared/components/ui/textarea";
import { formatCents } from "@/shared/money/cents";
import { SERVICE_FEE_NOTE } from "@/shared/money/lines";
import { AccountDialog } from "./AccountDialog";
import { AddOnsPicker, type BookingAddOn } from "./AddOnsPicker";
import { GoodToKnow } from "./GoodToKnow";
import { ReservedBadge } from "./ReservedBadge";

/** The add-ons with a quantity, as the server takes them. */
function picked(quantities: Record<string, number>) {
  return Object.entries(quantities)
    .filter(([, quantity]) => quantity > 0)
    .map(([addOnId, quantity]) => ({ addOnId, quantity }));
}

/**
 * The booking page. Under its title, on the left, top to bottom: the boat and
 * the picked time (`children`, rendered on the server), the add-ons and the
 * guest's notes. On the right: the price with the button that books, and
 * what's good to know. On a phone the right side follows the left.
 *
 * An Instant Book boat is booked and paid in full now (rule 8.2); any other
 * boat sends a request, and the owner's yes sends the link to pay. The price
 * is the server's (quoteBoatPrice), asked again when the add-ons change.
 * Booking needs the terms tick (recorded on the trip). Someone who isn't
 * signed in is asked who they are when they press the button (AccountDialog),
 * and the booking carries on from there, so it never leaves the page.
 */
export function BookTripClient({
  boat,
  initialQuote,
  user,
  children,
}: {
  boat: { id: string; href: string; addOns: BookingAddOn[] };
  initialQuote: BoatQuote;
  /** Null until the visitor signs in, on this page. `named`: the account says who they are. */
  user: { email: string; emailVerified: boolean; named: boolean } | null;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const id = useId();
  const [quote, setQuote] = useState(initialQuote);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [occasion, setOccasion] = useState("");
  const [notes, setNotes] = useState("");
  const [smsConsent, setSmsConsent] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The "Your details" dialog is up. */
  const [asking, setAsking] = useState(false);
  /** They signed in (or proved their email) in that dialog, before the page's own data caught up. */
  const [signedIn, setSignedIn] = useState(false);
  const [pricing, startPricing] = useTransition();
  /** The newest price asked for: an older answer that lands after it is dropped. */
  const pricingRound = useRef(0);
  /** Counts the page's checks of the time: each one starts the badge's countdown over. */
  const [checks, setChecks] = useState(0);

  const trip = {
    boatId: boat.id,
    startsAt: quote.startsAt,
    endsAt: quote.endsAt,
    guestCount: quote.guestCount,
  };
  const instant = quote.instantBook;
  const blocked = quote.problems.some((problem) => problem.hard);
  // Booking needs a proven email and a name the crew can use.
  const ready = signedIn || (user?.emailVerified === true && user.named);

  /** Asks the server for the price and whether the time is still free. */
  function reprice(addOns: Record<string, number>, then?: () => void) {
    const round = ++pricingRound.current;
    startPricing(async () => {
      const result = await quoteBoatPriceAction({ ...trip, addOns: picked(addOns) });
      then?.();
      if (round !== pricingRound.current) return;
      if (result.success && result.data) setQuote(result.data);
      else setError(result.error ?? "We couldn't update the price.");
    });
  }

  /** The button: the terms tick first, then who's booking, then the booking itself. */
  function press() {
    if (!agreed) return setError("Tick the box to agree to the Terms of Service.");
    setError(null);
    if (!ready) return setAsking(true);
    void book();
  }

  async function book() {
    setBusy(true);
    setError(null);
    const input = {
      boat: trip,
      addOns: picked(quantities),
      occasion: occasion.trim() || null,
      guestNotes: notes.trim() || null,
      smsConsent,
      termsAgreed: agreed,
    };
    const result = instant ? await startInstantBookAction(input) : await requestToBookAction(input);
    if (result.success && result.data) {
      // Instant Book goes to Stripe to pay; a request goes to its trip.
      if ("url" in result.data) window.location.assign(result.data.url);
      else router.push(`/profile/trips/${result.data.tripId}`);
      return;
    }
    setBusy(false);
    // An email that turned out unproven: the dialog asks for the code.
    if (result.needsEmailVerification) {
      setSignedIn(false);
      return setAsking(true);
    }
    setError(result.error ?? "We couldn't send that. Please try again.");
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex items-center gap-1">
          <Button asChild variant="ghost" size="icon" className="-ml-3">
            <Link href={boat.href} aria-label="Back to the boat">
              <ChevronLeft aria-hidden />
            </Link>
          </Button>
          <h1 className="text-display font-semibold text-foreground">
            {instant ? "Complete your charter" : "Request to book"}
          </h1>
        </div>
        {/* Only where paying books it: a request reserves nothing until the owner says yes. */}
        {instant && quote.problems.length === 0 ? (
          <ReservedBadge
            key={checks}
            onCheck={() => reprice(quantities, () => setChecks((n) => n + 1))}
          />
        ) : null}
      </div>

      {quote.problems.length > 0 ? (
        <div
          role="alert"
          className="mt-4 rounded-control bg-destructive/10 px-4 py-3 text-meta text-destructive"
        >
          {quote.problems.map((problem) => (
            <p key={problem.code}>{problem.message}</p>
          ))}
          <Link href={boat.href} className="mt-1 inline-block font-semibold underline">
            Pick another time
          </Link>
        </div>
      ) : null}

      <div className="mt-8 grid items-start gap-x-16 gap-y-2 lg:grid-cols-[minmax(0,1fr)_25rem]">
        <div className="min-w-0">
          {children}

          {boat.addOns.length > 0 ? (
            <Section title="Add-ons">
              <AddOnsPicker
                addOns={boat.addOns}
                quantities={quantities}
                onChange={(addOnId, quantity) => {
                  const next = { ...quantities, [addOnId]: quantity };
                  setQuantities(next);
                  reprice(next);
                }}
              />
            </Section>
          ) : null}

          <Section title="About your trip">
            <div className="space-y-5">
              <Field label="Occasion" htmlFor={`${id}-occasion`} optional>
                <Input
                  id={`${id}-occasion`}
                  placeholder="Birthday, anniversary, a day out"
                  value={occasion}
                  maxLength={200}
                  onChange={(event) => setOccasion(event.target.value)}
                />
              </Field>
              <Field label="Anything the crew should know?" htmlFor={`${id}-notes`} optional>
                <Textarea
                  id={`${id}-notes`}
                  value={notes}
                  maxLength={2000}
                  onChange={(event) => setNotes(event.target.value)}
                />
              </Field>
            </div>
          </Section>
        </div>

        {/* The price and the button: beside the form on desktop, after it on a phone. */}
        <aside className="space-y-8 lg:sticky lg:top-6">
          <div className="space-y-5 rounded-card bg-background p-6 shadow-raised">
            <h2 className="text-heading font-semibold text-foreground">Price details</h2>
            {quote.priced ? (
              <PriceLines
                lines={[
                  ...quote.lines.map((line) => ({
                    name: line.label,
                    amount: formatCents(line.amountCents),
                    hint: line.kind === "SERVICE_FEE" ? SERVICE_FEE_NOTE : undefined,
                  })),
                  { name: "Captain and crew", amount: "Included", included: true },
                ]}
                total={formatCents(quote.totalCents)}
                updating={pricing}
              />
            ) : (
              <p className="text-body text-foreground">
                We&apos;ll price this length for you and send the total with the link to pay.
              </p>
            )}

            <div className="space-y-3">
              <TermsTick id={`${id}-terms`} checked={agreed} onChange={setAgreed} />
              <div className="flex items-start gap-2.5 text-xs leading-5 text-muted-foreground">
                <Checkbox
                  id={`${id}-texts`}
                  checked={smsConsent}
                  onCheckedChange={(checked) => setSmsConsent(checked === true)}
                  className="mt-0.5"
                />
                <label htmlFor={`${id}-texts`} className="cursor-pointer">
                  Text me updates about this trip. Reply STOP to opt out. Message and data rates may
                  apply.
                </label>
              </div>
            </div>

            <Button
              size="lg"
              className="w-full"
              disabled={blocked || pricing || busy || (instant && !quote.priced)}
              onClick={press}
            >
              {busy ? (
                <Loader2 className="animate-spin" aria-label="Working" />
              ) : instant ? (
                `Pay ${formatCents(quote.totalCents)}`
              ) : (
                "Send request"
              )}
            </Button>
            {error ? (
              <p role="alert" className="text-center text-meta text-destructive">
                {error}
              </p>
            ) : null}
          </div>
          <GoodToKnow instant={instant} />
        </aside>
      </div>

      <AccountDialog
        open={asking}
        onOpenChange={setAsking}
        unverifiedEmail={user && !user.emailVerified ? user.email : null}
        nameOnly={user?.emailVerified === true && !user.named}
        instant={instant}
        onDone={() => {
          setAsking(false);
          setSignedIn(true);
          // The page's own data catches up with the sign-in; the booking doesn't wait for it.
          router.refresh();
          void book();
        }}
      />
    </>
  );
}
