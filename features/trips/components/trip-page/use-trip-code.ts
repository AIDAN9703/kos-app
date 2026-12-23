"use client";

import { useEffect, useState } from "react";

import { offerMinimumWarning, staffProblemWords } from "@/features/offers/domain/offer-rules";
import type { OfferTerms } from "@/features/offers/offer.types";
import type { Cents } from "@/shared/money/types";
import { checkTripOfferAction } from "../../trip.actions";
import type { TripOfferCheck, TripPageVM } from "../../trip-page.types";
import { codeChange } from "./trip-page-rules";

/**
 * The price editor's code box. The trip's own code is never checked again: it keeps its terms even
 * after the offer ends. Another one is checked a moment after typing stops, and again when the
 * charter changes, since an offer can have a minimum. Checking takes no use of it: saving does.
 */
export function useTripCode(trip: TripPageVM, charterCents: Cents | null) {
  const own = trip.offer?.terms ?? null;
  const [typed, setTyped] = useState(own?.code ?? "");
  const [answer, setAnswer] = useState<{ key: string; check: TripOfferCheck } | null>(null);
  const change = codeChange(own?.code ?? null, typed);
  const code = change.kind === "NEW" ? change.code : null;
  const key = `${code}:${charterCents}`;
  const { tripId } = trip;

  useEffect(() => {
    if (code === null) return;
    let live = true;
    const timer = setTimeout(async () => {
      const r = await checkTripOfferAction({ tripId, code, charterCents }).catch(() => null);
      if (!live) return;
      const failed = !r || r.success ? "Couldn't check that code. Type it again." : r.error;
      setAnswer({
        key,
        check: r?.success ? r.data : { ok: false, reason: "NOT_VALID", message: failed },
      });
    }, 350);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [code, charterCents, key, tripId]);

  const check = code !== null && answer?.key === key ? answer.check : null;
  const terms: OfferTerms | null = change.kind === "KEPT" ? own : check?.ok ? check.terms : null;
  const guest = trip.customer.name.trim().split(/\s+/)[0] || "the guest";
  return {
    typed,
    setTyped,
    change,
    guest,
    /** What the live total takes the code off with. */
    terms,
    /** Who the offer is for, once another code is checked. */
    openTo: check?.ok ? check.openTo : null,
    checking: code !== null && check === null,
    problem: check && !check.ok ? staffProblemWords(check, guest) : null,
    /** The trip's own code, on a charter under its minimum: it still comes off. */
    minimum:
      change.kind === "KEPT" && own && charterCents !== null
        ? (offerMinimumWarning(own, charterCents)?.message ?? null)
        : null,
    /** What priceTrip takes when it changed: null takes it off. */
    offerCode: code,
  };
}
