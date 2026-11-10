"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { format, parseISO } from "date-fns";
import { Calendar, Clock, Loader2, MapPin, Users, Zap } from "lucide-react";

import { VerifyEmailStep } from "@/features/auth/components/VerifyEmailStep";
import { TermsTick } from "@/features/trips/components/guest/TermsTick";
import {
  AddOnsPicker,
  type BookingAddOn,
} from "@/features/listing/components/booking-form/v2/fields";
import {
  quoteBoatPriceAction,
  requestToBookAction,
  startInstantBookAction,
} from "@/features/payments/checkout.actions";
import type { BoatQuote } from "@/features/trips/my-trips.types";
import { formatBoatWhen } from "@/features/trips/trip-presentation";
import type { CheckoutOption } from "@/shared/domain/values";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import { Switch } from "@/shared/components/ui/switch";
import { Textarea } from "@/shared/components/ui/textarea";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money/cents";

export interface BookTripBoat {
  id: string;
  name: string;
  image: string | null;
  locationLabel: string | null;
  addOns: BookingAddOn[];
}

const GRATUITY =
  "Gratuity isn't included. If you'd like to thank the crew, 10–20% is usual, given to them directly after the trip.";

const fieldClass =
  "rounded-xl border-0 bg-slate-100 shadow-none focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-slate-200";

/** "4 hours", "1 day", "3 days" from the trip's length. */
function lengthLabel(startsAt: Date, endsAt: Date): string {
  const hours = Math.round((endsAt.getTime() - startsAt.getTime()) / 3_600_000);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"}`;
}

function Chip({ icon: Icon, children }: { icon: typeof Calendar; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-sm text-foreground">
      <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      {children}
    </span>
  );
}

/**
 * The booking page ("Complete your charter"): the picked boat and time, the
 * add-ons it offers, the guest's notes, and the price all in (rule 4.1) in the
 * right rail. An Instant Book boat books and pays now (the deposit or the full
 * price, rule 8.2); any other boat sends a request, and the owner's yes sends
 * the link to pay (or staff send it sooner). The price is the server's (quoteBoatPrice),
 * re-asked when the add-ons change. An account whose email isn't verified
 * proves it here first, by an emailed code. Booking needs the terms tick
 * (recorded on the trip).
 */
export function BookTripClient({
  boat,
  initialQuote,
  initialAddOns,
  user,
}: {
  boat: BookTripBoat;
  initialQuote: BoatQuote;
  initialAddOns: { addOnId: string; quantity: number }[];
  user: { email: string; emailVerified: boolean };
}) {
  const router = useRouter();
  const [quote, setQuote] = useState(initialQuote);
  const [quantities, setQuantities] = useState<Record<string, number>>(() =>
    Object.fromEntries(initialAddOns.map((a) => [a.addOnId, a.quantity]))
  );
  const [occasion, setOccasion] = useState("");
  const [notes, setNotes] = useState("");
  const [smsConsent, setSmsConsent] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [option, setOption] = useState<CheckoutOption>(
    initialQuote.options.find((o) => o.option === "DEPOSIT")?.option ?? "FULL"
  );
  const [pricing, setPricing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsVerify, setNeedsVerify] = useState(!user.emailVerified);

  const instant = quote.instantBook;
  const picks = useMemo(
    () =>
      Object.entries(quantities)
        .filter(([, q]) => q > 0)
        .map(([addOnId, quantity]) => ({ addOnId, quantity })),
    [quantities]
  );

  // Re-price when the add-ons change (the server's numbers, never ours).
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    let live = true;
    setPricing(true);
    const timer = setTimeout(async () => {
      const result = await quoteBoatPriceAction({
        boatId: boat.id,
        startsAt: quote.startsAt,
        endsAt: quote.endsAt,
        guestCount: quote.guestCount,
        addOns: picks,
      });
      if (!live) return;
      setPricing(false);
      if (result.success && result.data) setQuote(result.data);
      else setError(result.error ?? "We couldn't update the price.");
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // Only the add-ons change on this page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picks]);

  // The option shown must be one the schedule offers.
  const chosen = quote.options.find((o) => o.option === option) ?? quote.options[0] ?? null;
  const hasDeposit = quote.options.some((o) => o.option === "DEPOSIT");
  const blocked = quote.problems.some((p) => p.hard);
  const canSubmit = !blocked && !pricing && !busy && (instant ? chosen !== null : true);

  const submit = async () => {
    if (needsVerify) return;
    if (!agreed) {
      setError("Tick the box to agree to the Terms of Service.");
      return;
    }
    setBusy(true);
    setError(null);
    const input = {
      boat: {
        boatId: boat.id,
        startsAt: quote.startsAt,
        endsAt: quote.endsAt,
        guestCount: quote.guestCount,
      },
      addOns: picks,
      occasion: occasion.trim() || null,
      guestNotes: notes.trim() || null,
      smsConsent,
      termsAgreed: agreed,
    };
    if (instant && chosen) {
      const result = await startInstantBookAction({ ...input, option: chosen.option });
      if (result.success && result.data) {
        window.location.href = result.data.url;
        return;
      }
      setBusy(false);
      if (result.needsEmailVerification) setNeedsVerify(true);
      setError(result.error ?? "We couldn't start your booking.");
      return;
    }
    const result = await requestToBookAction(input);
    if (result.success && result.data) {
      router.push(`/profile/trips/${result.data.tripId}?requested=1`);
      return;
    }
    setBusy(false);
    if (result.needsEmailVerification) setNeedsVerify(true);
    setError(result.error ?? "We couldn't send your request.");
  };

  const ctaLabel = instant
    ? chosen
      ? `Pay ${formatCents(chosen.amountCents)}${chosen.option === "DEPOSIT" ? " deposit" : ""}`
      : "Book"
    : "Send request";

  const action = (
    <div className="space-y-3">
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
          <Button
            type="button"
            onClick={submit}
            disabled={!canSubmit}
            className="h-12 w-full rounded-full text-base font-semibold"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : ctaLabel}
          </Button>
        </>
      )}
      {error ? <p className="text-center text-sm text-destructive">{error}</p> : null}
      <p className="px-1 text-center text-[11px] leading-relaxed text-muted-foreground">
        {instant
          ? "Your time is held while you pay. Payments are handled securely by Stripe."
          : "No payment now. We check the date with the owner, then email you the link to pay."}
      </p>
    </div>
  );

  const price = (
    <div className="space-y-5">
      <h3 className="text-sm font-medium text-foreground">Price details</h3>
      {quote.priced ? (
        <>
          <ul className={cn("space-y-3", pricing && "opacity-60")}>
            {quote.lines.map((line, i) => (
              <li key={`${line.kind}-${i}`} className="flex items-baseline justify-between gap-4">
                <span className="text-sm text-muted-foreground">{line.label}</span>
                <span className="shrink-0 text-sm font-medium tabular-nums text-foreground">
                  {formatCents(line.amountCents)}
                </span>
              </li>
            ))}
            <li className="flex items-baseline justify-between gap-4">
              <span className="text-sm text-muted-foreground">Captain</span>
              <span className="text-sm text-muted-foreground">Included</span>
            </li>
          </ul>
          <div className="flex items-baseline justify-between gap-4 border-t border-slate-200 pt-4">
            <span className="text-base font-semibold text-foreground">Total</span>
            <span className="text-xl font-semibold tabular-nums tracking-tight text-foreground">
              {formatCents(quote.totalCents)}
            </span>
          </div>
          {instant && quote.options.length > 0 ? (
            <div className="space-y-2">
              {hasDeposit ? (
                <div
                  className="grid grid-cols-2 gap-2"
                  role="radiogroup"
                  aria-label="How much to pay now"
                >
                  {quote.options.map((o) => (
                    <button
                      key={o.option}
                      type="button"
                      role="radio"
                      aria-checked={chosen?.option === o.option}
                      onClick={() => setOption(o.option)}
                      className={cn(
                        "rounded-xl px-3 py-2.5 text-left transition-colors",
                        chosen?.option === o.option
                          ? "bg-primary/10 ring-2 ring-primary"
                          : "bg-white ring-1 ring-slate-200 hover:bg-slate-100"
                      )}
                    >
                      <span className="block text-sm font-semibold text-primary">
                        {o.option === "DEPOSIT" ? "Pay the deposit" : "Pay in full"}
                      </span>
                      <span className="block text-xs text-slate-500">
                        {formatCents(o.amountCents)} now
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
              <p className="text-xs leading-5 text-muted-foreground">
                {hasDeposit && quote.dueDate
                  ? `Pay the deposit now and the rest by ${format(parseISO(quote.dueDate), "MMM d")}, or pay it all today.`
                  : "Your trip is close, so it's paid in full when you book."}
              </p>
            </div>
          ) : null}
        </>
      ) : (
        <p className="text-sm leading-6 text-muted-foreground">
          We&apos;ll price this length for you and send the total with the link to pay.
        </p>
      )}
      {instant ? (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Zap className="h-3 w-3 shrink-0" />
          Instant Book: reserved as soon as it&apos;s paid
        </p>
      ) : null}
    </div>
  );

  return (
    <div className="min-h-screen bg-white pb-28 lg:pb-16">
      <div className="mx-auto max-w-5xl px-4 pt-10 pb-8 sm:px-6 sm:pt-12 sm:pb-10 lg:px-8 lg:pt-14 lg:pb-12">
        <header className="mb-8 sm:mb-10">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            You&apos;re almost there
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            {instant ? "Complete your charter" : "Request your charter"}
          </h1>
        </header>

        <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-14 xl:grid-cols-[minmax(0,1fr)_380px]">
          <main className="min-w-0 space-y-6">
            <section className="space-y-5">
              <div className="relative aspect-[16/10] w-full overflow-hidden rounded-2xl bg-slate-100">
                {boat.image ? (
                  <Image
                    src={boat.image}
                    alt={boat.name}
                    fill
                    className="object-cover"
                    sizes="(max-width: 1024px) 100vw, 60vw"
                    priority
                  />
                ) : null}
                {instant ? (
                  <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-xs font-medium text-foreground backdrop-blur-sm">
                    <Zap className="h-3 w-3 fill-current" />
                    Instant Book
                  </span>
                ) : null}
              </div>
              <div className="space-y-4">
                <div>
                  <h2 className="text-2xl font-semibold tracking-tight text-foreground sm:text-[1.65rem]">
                    {boat.name}
                  </h2>
                  {boat.locationLabel ? (
                    <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                      <MapPin className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{boat.locationLabel}</span>
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Chip icon={Calendar}>
                    {formatBoatWhen(quote.startsAt, quote.endsAt, quote.timezone, { year: true })}
                  </Chip>
                  <Chip icon={Clock}>{lengthLabel(quote.startsAt, quote.endsAt)}</Chip>
                  <Chip icon={Users}>
                    {quote.guestCount} {quote.guestCount === 1 ? "guest" : "guests"}
                  </Chip>
                </div>
              </div>
            </section>

            {quote.problems.length > 0 ? (
              <div className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
                {quote.problems.map((p) => (
                  <p key={p.code}>{p.message}</p>
                ))}
                <button
                  type="button"
                  onClick={() => router.push(`/boats/${boat.id}`)}
                  className="mt-2 font-semibold underline-offset-4 hover:underline"
                >
                  Pick another time
                </button>
              </div>
            ) : null}

            {boat.addOns.length > 0 ? (
              <div className="border-t border-slate-100 pt-6">
                <AddOnsPicker
                  addOns={boat.addOns}
                  quantities={quantities}
                  onChange={(addOnId, quantity) =>
                    setQuantities((q) => ({ ...q, [addOnId]: quantity }))
                  }
                />
              </div>
            ) : null}

            <section className="space-y-4 border-t border-slate-100 pt-6">
              <h3 className="text-sm font-medium text-foreground">About your trip</h3>
              <div className="space-y-1.5">
                <Label htmlFor="book-occasion">Occasion (optional)</Label>
                <Input
                  id="book-occasion"
                  placeholder="Birthday, anniversary, a day out"
                  value={occasion}
                  maxLength={200}
                  onChange={(e) => setOccasion(e.target.value)}
                  className={`h-11 ${fieldClass}`}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="book-notes">Anything the crew should know? (optional)</Label>
                <Textarea
                  id="book-notes"
                  value={notes}
                  maxLength={2000}
                  onChange={(e) => setNotes(e.target.value)}
                  className={`min-h-[88px] resize-none pt-3 ${fieldClass}`}
                />
              </div>
              <label className="flex cursor-pointer items-center justify-between gap-4 py-2">
                <span className="text-sm text-foreground">
                  Text me updates about this trip
                  <span className="block text-xs text-muted-foreground">
                    Reply STOP to opt out. Message and data rates may apply.
                  </span>
                </span>
                <Switch
                  checked={smsConsent}
                  onCheckedChange={setSmsConsent}
                  aria-label="Text me updates about this trip"
                />
              </label>
            </section>

            <section className="space-y-2 border-t border-slate-100 pt-6">
              <h3 className="text-sm font-medium text-foreground">A note from the crew</h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                Every KOS Yachts charter has a licensed captain on board. {GRATUITY}
              </p>
            </section>

            <div className="space-y-6 border-t border-slate-100 pt-6 lg:hidden">{price}</div>
          </main>

          <aside className="hidden lg:block">
            <div className="sticky top-24 space-y-6 rounded-2xl bg-slate-50 p-6">
              {price}
              {action}
            </div>
          </aside>
        </div>

        <div className="mt-8 space-y-3 lg:hidden">
          {needsVerify ? (
            action
          ) : (
            <>
              <TermsTick id="book-terms-phone" checked={agreed} onChange={setAgreed} />
              {error ? <p className="text-center text-sm text-destructive">{error}</p> : null}
            </>
          )}
        </div>
      </div>

      {needsVerify ? null : (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur-sm lg:hidden">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
            <div className="min-w-0 flex-1 pr-2">
              <p className="text-2xl font-semibold tabular-nums tracking-tight text-foreground">
                {quote.priced ? formatCents(quote.totalCents) : "Priced by us"}
              </p>
              <p className="text-sm text-muted-foreground">Total, service fee included</p>
            </div>
            <Button
              type="button"
              onClick={submit}
              disabled={!canSubmit}
              className="h-11 shrink-0 rounded-xl px-4 text-sm font-semibold"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : instant ? (
                "Pay"
              ) : (
                "Send request"
              )}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
