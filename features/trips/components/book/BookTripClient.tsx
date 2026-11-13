"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { format, parseISO } from "date-fns";
import { Loader2 } from "lucide-react";

import { VerifyEmailStep } from "@/features/auth/components/VerifyEmailStep";
import {
  quoteBoatPriceAction,
  requestToBookAction,
  startInstantBookAction,
} from "@/features/payments/checkout.actions";
import { TermsTick } from "@/features/trips/components/guest/TermsTick";
import type { BoatQuote } from "@/features/trips/my-trips.types";
import type { CheckoutOption } from "@/shared/domain/values";
import { Button } from "@/shared/components/ui/button";
import { ChoiceChips } from "@/shared/components/ui/choice-chips";
import { FloatingInput, FloatingTextarea } from "@/shared/components/ui/floating-field";
import { Switch } from "@/shared/components/ui/switch";
import { formatCents } from "@/shared/money/cents";
import { AddOnsPicker, type BookingAddOn } from "./AddOnsPicker";
import { BookingSection } from "./BookingSection";
import { PriceDetails } from "./PriceDetails";

/** The add-ons with a quantity, as the server takes them. */
function picked(quantities: Record<string, number>) {
  return Object.entries(quantities)
    .filter(([, quantity]) => quantity > 0)
    .map(([addOnId, quantity]) => ({ addOnId, quantity }));
}

/**
 * The booking page's form, under the boat and the picked time (`children`,
 * rendered on the server): the add-ons, the guest's notes, and the price card
 * with the button. An Instant Book boat books and pays now (the deposit or
 * the full price, rule 8.2); any other boat sends a request, and the owner's
 * yes sends the link to pay. The price is the server's (quoteBoatPrice),
 * asked again when the add-ons change. An account whose email isn't verified
 * proves it here first, by an emailed code. Booking needs the terms tick
 * (recorded on the trip).
 */
export function BookTripClient({
  boat,
  initialQuote,
  user,
  children,
}: {
  boat: { id: string; href: string; addOns: BookingAddOn[] };
  initialQuote: BoatQuote;
  user: { email: string; emailVerified: boolean };
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [quote, setQuote] = useState(initialQuote);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [occasion, setOccasion] = useState("");
  const [notes, setNotes] = useState("");
  const [smsConsent, setSmsConsent] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [option, setOption] = useState<CheckoutOption>("DEPOSIT");
  const [needsVerify, setNeedsVerify] = useState(!user.emailVerified);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pricing, startPricing] = useTransition();
  /** The newest price asked for: an older answer that lands after it is dropped. */
  const pricingRound = useRef(0);

  const trip = {
    boatId: boat.id,
    startsAt: quote.startsAt,
    endsAt: quote.endsAt,
    guestCount: quote.guestCount,
  };
  const instant = quote.instantBook;
  // The deposit when the schedule offers one, else the full price (a trip that's close).
  const chosen = quote.options.find((o) => o.option === option) ?? quote.options.at(0);
  const blocked = quote.problems.some((problem) => problem.hard);
  const canSubmit = !blocked && !pricing && !busy && (!instant || chosen !== undefined);

  function changeAddOn(addOnId: string, quantity: number) {
    const next = { ...quantities, [addOnId]: quantity };
    setQuantities(next);
    const round = ++pricingRound.current;
    startPricing(async () => {
      const result = await quoteBoatPriceAction({ ...trip, addOns: picked(next) });
      if (round !== pricingRound.current) return;
      if (result.success && result.data) setQuote(result.data);
      else setError(result.error ?? "We couldn't update the price.");
    });
  }

  async function submit() {
    if (!agreed) return setError("Tick the box to agree to the Terms of Service.");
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
    const result =
      instant && chosen
        ? await startInstantBookAction({ ...input, option: chosen.option })
        : await requestToBookAction(input);
    if (result.success && result.data) {
      // Instant Book goes to Stripe to pay; a request goes to its trip.
      if ("url" in result.data) window.location.assign(result.data.url);
      else router.push(`/profile/trips/${result.data.tripId}?requested=1`);
      return;
    }
    setBusy(false);
    if (result.needsEmailVerification) setNeedsVerify(true);
    setError(result.error ?? "We couldn't send that. Please try again.");
  }

  return (
    <div className="mt-8 grid items-start gap-x-16 lg:grid-cols-[minmax(0,1fr)_26rem]">
      <div className="min-w-0">
        {children}

        {quote.problems.length > 0 ? (
          <div
            role="alert"
            className="mb-8 rounded-control bg-destructive/10 px-4 py-3 text-meta text-destructive"
          >
            {quote.problems.map((problem) => (
              <p key={problem.code}>{problem.message}</p>
            ))}
            <Link href={boat.href} className="mt-1 inline-block font-semibold underline">
              Pick another time
            </Link>
          </div>
        ) : null}

        {boat.addOns.length > 0 ? (
          <BookingSection title="Add-ons">
            <AddOnsPicker addOns={boat.addOns} quantities={quantities} onChange={changeAddOn} />
          </BookingSection>
        ) : null}

        <BookingSection title="About your trip">
          <div className="space-y-5">
            <FloatingInput
              label="Occasion (optional)"
              value={occasion}
              maxLength={200}
              onChange={(event) => setOccasion(event.target.value)}
            />
            <FloatingTextarea
              label="Anything the crew should know? (optional)"
              value={notes}
              maxLength={2000}
              onChange={(event) => setNotes(event.target.value)}
            />
            <div className="flex items-center justify-between gap-4 pt-1">
              <label htmlFor="book-texts" className="cursor-pointer text-body text-foreground">
                Text me updates about this trip
                <span className="block text-meta text-muted-foreground">
                  Reply STOP to opt out. Message and data rates may apply.
                </span>
              </label>
              <Switch id="book-texts" checked={smsConsent} onCheckedChange={setSmsConsent} />
            </div>
          </div>
        </BookingSection>

        <BookingSection title="Good to know">
          <p className="text-body text-muted-foreground">
            Every KOS Yachts charter has a licensed captain on board. Gratuity isn&apos;t included.
            If you&apos;d like to thank the crew, 10–20% is usual, given to them directly after the
            trip.
          </p>
        </BookingSection>
      </div>

      {/* The price and the button: beside the form on desktop, under it on a phone. */}
      <aside className="space-y-5 rounded-card border border-border bg-background p-6 shadow-raised lg:sticky lg:top-6">
        <h2 className="text-heading font-semibold text-foreground">Price details</h2>
        <PriceDetails quote={quote} updating={pricing} />

        {instant && chosen ? (
          <div className="space-y-2">
            {quote.options.length > 1 ? (
              <ChoiceChips
                label="How much to pay now"
                name="pay-now"
                value={chosen.option}
                onChange={setOption}
                options={quote.options.map((o) => ({
                  value: o.option,
                  label: o.option === "DEPOSIT" ? "Pay the deposit" : "Pay in full",
                  hint: `${formatCents(o.amountCents)} today`,
                }))}
              />
            ) : null}
            <p className="text-meta text-muted-foreground">
              {quote.options.length > 1 && quote.dueDate
                ? `Pay the deposit now and the rest by ${format(parseISO(quote.dueDate), "MMM d")}, or pay it all today.`
                : "Your trip is close, so it's paid in full when you book."}
            </p>
          </div>
        ) : null}

        {needsVerify ? (
          <VerifyEmailStep
            email={user.email}
            reason="book"
            onVerified={() => {
              setNeedsVerify(false);
              setError(null);
            }}
          />
        ) : (
          <>
            <TermsTick id="book-terms" checked={agreed} onChange={setAgreed} />
            <Button size="lg" className="w-full" disabled={!canSubmit} onClick={submit}>
              {busy ? (
                <Loader2 className="animate-spin" aria-label="Working" />
              ) : !instant ? (
                "Send request"
              ) : chosen ? (
                `Pay ${formatCents(chosen.amountCents)}${chosen.option === "DEPOSIT" ? " deposit" : ""}`
              ) : (
                "Book"
              )}
            </Button>
          </>
        )}
        {error ? (
          <p role="alert" className="text-center text-meta text-destructive">
            {error}
          </p>
        ) : null}
        <p className="text-center text-meta text-muted-foreground">
          {instant
            ? "Your time is held while you pay. Payments are handled securely by Stripe."
            : "No payment now. We check the date with the owner, then email you the link to pay."}
        </p>
      </aside>
    </div>
  );
}
