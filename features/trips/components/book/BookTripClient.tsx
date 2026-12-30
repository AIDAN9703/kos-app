"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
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
import {
  bookingInput,
  checkedCodeWords,
  codeToRetry,
  pickedAddOns,
  pricedTrip,
} from "./booking-input";
import { GoodToKnow } from "./GoodToKnow";
import { OfferCode, type RefusedCode } from "./OfferCode";
import { ReservedBadge } from "./ReservedBadge";

/**
 * The booking page. Under its title, on the left, top to bottom: the boat and
 * the picked time (`children`, rendered on the server), the add-ons and the
 * guest's notes. On the right: the price with the button that books, and
 * what's good to know. On a phone the right side follows the left.
 *
 * An Instant Book boat is booked and paid in full now (rule 8.2); any other
 * boat sends a request, and the owner's yes sends the link to pay. The price
 * is the server's (quoteBoatPrice), asked again when the add-ons or the code
 * change. The booking carries the total on screen: when the server's isn't the
 * same, or the code stopped working, nothing is booked, and the page shows the
 * new price and asks for a second press.
 * Booking needs the terms tick (recorded on the trip). Someone who isn't
 * signed in is asked who they are, and for a phone number, when they press
 * the button (AccountDialog); someone signed in is asked only for what their
 * account lacks. The booking carries on from there, so it never leaves the page.
 */
export function BookTripClient({
  boat,
  /** With the visitor's code already in it, when they came with one (the page asks). */
  initialQuote,
  retryCode,
  user,
  children,
}: {
  boat: { id: string; href: string; addOns: BookingAddOn[] };
  initialQuote: BoatQuote;
  /** The code this browser remembers, when it may work once we know who they are (getMyOffer). */
  retryCode: string | null;
  /**
   * Null until the visitor signs in, on this page. `named`: the account says who they are.
   * `hasPhone`: it has a number to reach them on.
   */
  user: { email: string; emailVerified: boolean; named: boolean; hasPhone: boolean } | null;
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
  /** The "Your details" dialog is open: to book, or only so a code can be checked. */
  const [asking, setAsking] = useState<"book" | "code" | null>(null);
  /** They signed in (or proved their email) in that dialog, before the page's own data caught up. */
  const [signedIn, setSignedIn] = useState(false);
  const [pricing, startPricing] = useTransition();
  /** The newest price asked for: an older answer that lands after it is dropped. */
  const pricingRound = useRef(0);
  const bookButton = useRef<HTMLButtonElement>(null);
  /** Counts the page's checks of the time: each one starts the badge's countdown over. */
  const [checks, setChecks] = useState(0);
  /** The code asked with each price: the one that's on, or the one being checked. */
  const [code, setCode] = useState(initialQuote.offer?.ok ? initialQuote.offer.code : null);
  /** Why the code in the box doesn't work. Not asked with again until they apply it, or sign in (codeToRetry). */
  const [refused, setRefused] = useState<RefusedCode | null>(
    initialQuote.offer?.ok === false ? initialQuote.offer : null
  );
  /** The box's text, until it's a code that's on. */
  const [typedCode, setTypedCode] = useState(refused?.code ?? "");
  const [checkingCode, setCheckingCode] = useState(false);

  const instant = quote.instantBook;
  const applied = quote.offer?.ok ? quote.offer : null;
  const needsSignIn = refused?.reason === "SIGN_IN";
  /** Asked about once they've signed in: the refused code, else the remembered one when none is on. */
  const askAgain = refused || applied ? codeToRetry(refused) : retryCode;
  const blocked = quote.problems.some((problem) => problem.hard);
  const waiting = busy || pricing;
  // The button goes dead while it works and loses the keyboard's place: when it takes another
  // press, that place is given back.
  useEffect(() => {
    if (error && !waiting && document.activeElement === document.body) {
      bookButton.current?.focus({ preventScroll: true });
    }
  }, [error, waiting]);
  // Booking needs a proven email, a name the crew can use and a phone number to reach them on.
  const ready = signedIn || (user?.emailVerified === true && user.named && user.hasPhone);

  /** Puts a price on the page, with what it says about the code it was asked with. */
  function show(next: BoatQuote) {
    setQuote(next);
    setCode(next.offer?.ok ? next.offer.code : null);
    if (next.offer) {
      setRefused(next.offer.ok ? null : next.offer);
      setTypedCode(next.offer.ok ? "" : next.offer.code);
    }
  }

  /** Asks the server for the price, with a code or without, and whether the time is still free. */
  function reprice(
    addOns: Record<string, number>,
    withCode: string | null,
    then?: (next: BoatQuote | null) => void
  ) {
    const round = ++pricingRound.current;
    setError(null);
    setCode(withCode);
    startPricing(async () => {
      const result = await quoteBoatPriceAction({
        ...pricedTrip(quote),
        addOns: pickedAddOns(addOns),
        offerCode: withCode,
      }).catch(() => null);
      if (round !== pricingRound.current) return then?.(null);
      setCheckingCode(false);
      const next = (result?.success && result.data) || null;
      if (next) show(next);
      else {
        // The price on screen stands, so the code on it does too.
        setCode(applied?.code ?? null);
        setError(result?.error ?? "We couldn't update the price. Please try again.");
      }
      then?.(next);
    });
  }

  /** Prices the trip with the code they typed. `pressed`: what to say when they had pressed to book. */
  function checkCode(typed: string, pressed?: (next: BoatQuote) => void) {
    setCheckingCode(true);
    setTypedCode(typed);
    setRefused(null);
    reprice(quantities, typed, (next) => {
      if (next) pressed?.(next);
    });
  }
  const sayChecked = (next: BoatQuote) => setError(checkedCodeWords(next));

  /** The button: the terms tick first, then who's booking, then the booking itself. */
  function press() {
    if (!agreed) return setError("Tick the box to agree to the Terms of Service.");
    // A code typed but never applied is checked first: nobody pays the full price thinking it's on.
    // One for certain guests asks who they are, as booking would next, and is checked again then.
    if (typedCode.trim() !== "" && !refused) {
      return checkCode(typedCode, (next) => {
        if (next.offer?.ok === false && next.offer.reason === "SIGN_IN") setAsking("book");
        else sayChecked(next);
      });
    }
    setError(null);
    if (!ready) return setAsking("book");
    void book();
  }

  async function book() {
    setBusy(true);
    setError(null);
    const input = bookingInput(quote, { quantities, occasion, notes, smsConsent, agreed });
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
      return setAsking("book");
    }
    // The price or the code changed: nothing was booked. The new price goes on the page, and the
    // words by the button say why, so the code's box doesn't say it again.
    if (result.quote) {
      const { offer } = result.quote;
      show(offer?.ok ? result.quote : { ...result.quote, offer: null });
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
            onCheck={() => reprice(quantities, code, () => setChecks((n) => n + 1))}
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
                  reprice(next, code);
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

            <OfferCode
              applied={applied}
              refused={refused}
              typed={typedCode}
              checking={checkingCode}
              disabled={busy}
              unconfirmed={user !== null && !user.emailVerified}
              onTyped={(typed) => {
                setTypedCode(typed);
                setRefused(null);
              }}
              onApply={() => checkCode(typedCode)}
              onRemove={() => reprice(quantities, null)}
              onSignIn={() => setAsking("code")}
            />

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
              ref={bookButton}
              size="lg"
              className="w-full"
              disabled={blocked || waiting || (instant && !quote.priced)}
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
        open={asking !== null}
        onOpenChange={(open) => {
          if (!open) setAsking(null);
        }}
        unverifiedEmail={user && !user.emailVerified ? user.email : null}
        missing={user ? { name: !user.named, phone: !user.hasPhone } : null}
        instant={instant}
        code={applied?.code ?? codeToRetry(refused)}
        codeOnly={asking === "code"}
        onDone={() => {
          setAsking(null);
          setSignedIn(true);
          // The page's own data catches up with the sign-in; the booking doesn't wait for it.
          router.refresh();
          const booking = asking === "book";
          if (askAgain === null) return booking ? void book() : undefined;
          // Now we know who they are, the code may work: its price is shown, for a second press.
          // A used-up one that still doesn't leaves the price they pressed at, so the booking carries on.
          checkCode(askAgain, (next) => {
            if (!booking) return;
            if (next.offer?.ok === false && !needsSignIn) void book();
            else sayChecked(next);
          });
        }}
      />
    </>
  );
}
