"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import * as customerDoor from "@/features/customers/customers.data";
import type { CustomerOption } from "@/features/customers/customer.types";
import * as inquiryDoor from "@/features/inquiries/inquiries.data";
import { RuleError, SlotTakenError, type RuleViolation } from "@/shared/lib/errors";
import { actionError } from "@/shared/lib/utils/action-helpers";
import { formatCents } from "@/shared/money/cents";
import { revalidateTrip } from "./revalidate";
import { parsePortal } from "./staff-portal";
import * as boardDoor from "./trips-board.data";
import * as tripDoor from "./trip.data";
import type { PricePreview, TripActionResult, TripOfferCheck, TypedGuest } from "./trip-page.types";
import type { ReserveOutcome } from "./trip.types";
import type { AnswerOutcome } from "./use-cases/answer-owner";

/**
 * The trip page's and the composer's actions: thin wrappers over
 * trip.data.ts (and the board's claim and assign, the inquiry's convert and
 * the customer search), which check access and validate. A change that only
 * broke warnings returns them, so the page can ask and send it again with
 * acknowledgeWarnings.
 */

function failure(error: unknown, fallback: string): TripActionResult<never> {
  // A redirect or notFound from below is navigation, not a failure.
  unstable_rethrow(error);
  if (error instanceof RuleError) {
    const soft = error.violations.length > 0 && error.violations.every((v) => !v.hard);
    return soft
      ? { success: false, error: error.message, warnings: error.violations }
      : { success: false, error: error.message };
  }
  if (error instanceof SlotTakenError) {
    const refs = [...new Set(error.conflicts.map((c) => c.tripRef).filter(Boolean))];
    return {
      success: false,
      error: refs.length > 0 ? `${error.message} (${refs.join(", ")})` : error.message,
    };
  }
  const r = actionError(error, fallback);
  return { success: false, error: r.error ?? fallback, fieldErrors: r.fieldErrors };
}

/** The trip id the input names (every trip-level door's input has one). */
function tripIdOf(raw: unknown): string | null {
  const id = (raw as { tripId?: unknown } | null)?.tripId;
  return typeof id === "string" ? id : null;
}

async function run<T>(
  work: () => Promise<T>,
  o: { fallback: string; message?: string | ((data: T) => string); tripId?: string | null }
): Promise<TripActionResult<T>> {
  try {
    const data = await work();
    if (o.tripId) revalidateTrip(o.tripId);
    const message = typeof o.message === "function" ? o.message(data) : o.message;
    return { success: true, data, message };
  } catch (error) {
    return failure(error, o.fallback);
  }
}

// ── The composer ──

/** `portal`: the composer's (its route); the broker portal prices as a broker sees it. */
export async function previewPriceAction(
  raw: unknown,
  portal?: unknown
): Promise<TripActionResult<PricePreview>> {
  return run(() => tripDoor.previewPrice(raw, parsePortal(portal)), {
    fallback: "Couldn't price the trip.",
  });
}

export async function searchCustomersAction(
  text: string
): Promise<TripActionResult<CustomerOption[]>> {
  return run(() => customerDoor.searchCustomersForComposer(text), {
    fallback: "Couldn't search customers.",
  });
}

/** Whether a guest typed by hand is on file already: { email, phone }, as far as they're typed. */
export async function findTypedGuestAction(
  raw: unknown
): Promise<TripActionResult<TypedGuest | null>> {
  return run(() => tripDoor.findTypedGuest(raw), { fallback: "Couldn't look for that guest." });
}

export async function createTripAction(
  raw: unknown
): Promise<TripActionResult<{ tripId: string; number: number; warnings: RuleViolation[] }>> {
  const result = await run(() => tripDoor.createTrip(raw), {
    fallback: "Couldn't create the trip.",
    message: "Trip created.",
  });
  if (result.success) revalidateTrip(result.data.tripId);
  return result;
}

/** The composer's save when it starts from an inquiry: raw is { inquiryId, trip }. */
export async function convertInquiryAction(
  raw: unknown
): Promise<TripActionResult<{ tripId: string; number: number }>> {
  const result = await run(() => inquiryDoor.convertInquiry(raw), {
    fallback: "Couldn't create the trip.",
    message: "Trip created from the lead.",
  });
  if (result.success) {
    revalidateTrip(result.data.tripId);
    const inquiryId = (raw as { inquiryId?: unknown } | null)?.inquiryId;
    if (typeof inquiryId === "string") {
      revalidatePath(`/admin/trips/leads/${inquiryId}`);
      revalidatePath(`/brokers/trips/leads/${inquiryId}`);
    }
  }
  return result;
}

// ── The trip page ──

/** The price editor's code box: { tripId, code, charterCents }. A code that doesn't work is `data.ok: false`. */
export async function checkTripOfferAction(
  raw: unknown
): Promise<TripActionResult<TripOfferCheck>> {
  return run(() => tripDoor.checkTripOffer(raw), { fallback: "Couldn't check the code." });
}

export async function priceTripAction(raw: unknown): Promise<
  TripActionResult<{
    totalCents: number;
    balanceCents: number;
    refundDueCents: number;
    warnings: RuleViolation[];
  }>
> {
  return run(() => tripDoor.priceTrip(raw), {
    fallback: "Couldn't save the price.",
    message: "Price saved.",
    tripId: tripIdOf(raw),
  });
}

/** Only the trip's code: { tripId, offerCode }, null to take it off. */
export async function changeTripCodeAction(raw: unknown): Promise<TripActionResult<void>> {
  return run(() => tripDoor.changeTripCode(raw), {
    fallback: "Couldn't save the code.",
    message: "Code saved.",
    tripId: tripIdOf(raw),
  });
}

export async function updateTripDetailsAction(
  raw: unknown
): Promise<TripActionResult<{ backToReserved: boolean }>> {
  return run(() => tripDoor.updateTripDetails(raw), {
    fallback: "Couldn't save the trip.",
    message: (r) =>
      r.backToReserved
        ? "Trip saved. It's back to Reserved: get the owner's OK again."
        : "Trip saved.",
    tripId: tripIdOf(raw),
  });
}

export async function addTripBoatAction(
  raw: unknown
): Promise<TripActionResult<{ tripBoatId: string }>> {
  return run(() => tripDoor.addTripBoat(raw), {
    fallback: "Couldn't add the boat.",
    message: "Boat added. Check its price in the breakdown.",
    tripId: tripIdOf(raw),
  });
}

/** Trip-boat actions refresh the trip the page is on (tripId, from the page). */
export async function swapTripBoatAction(
  tripId: string,
  raw: unknown
): Promise<TripActionResult<void>> {
  return run(() => tripDoor.swapTripBoat(raw), {
    fallback: "Couldn't change the boat.",
    message: "Boat changed. The owner needs to OK the trip again.",
    tripId,
  });
}

export async function dropTripBoatAction(
  tripId: string,
  raw: unknown
): Promise<TripActionResult<void>> {
  return run(() => tripDoor.dropTripBoat(raw), {
    fallback: "Couldn't drop the boat.",
    message: "Boat dropped.",
    tripId,
  });
}

export async function setOwnerPayAction(
  tripId: string,
  raw: unknown
): Promise<TripActionResult<void>> {
  return run(() => tripDoor.setOwnerPay(raw), {
    fallback: "Couldn't save the owner pay.",
    message: "Owner pay saved.",
    tripId,
  });
}

export async function setTripCostsAction(raw: unknown): Promise<TripActionResult<void>> {
  return run(() => tripDoor.setTripCosts(raw), {
    fallback: "Couldn't save the costs.",
    message: "Costs saved.",
    tripId: tripIdOf(raw),
  });
}

export async function setPaymentScheduleAction(raw: unknown): Promise<TripActionResult<void>> {
  return run(() => tripDoor.setPaymentSchedule(raw), {
    fallback: "Couldn't save the payment schedule.",
    message: "Payment schedule saved.",
    tripId: tripIdOf(raw),
  });
}

export async function sendQuoteAction(
  raw: unknown
): Promise<TripActionResult<{ holdExpiresAt: Date | null; askedOwners: string[] }>> {
  return run(() => tripDoor.sendQuote(raw), {
    fallback: "Couldn't send the quote.",
    message: (d) =>
      d.askedOwners.length > 0
        ? `Quote sent, and ${d.askedOwners.join(" and ")} asked. The dates are held for the guest.`
        : "Quote sent. The dates are held for the guest.",
    tripId: tripIdOf(raw),
  });
}

export async function extendQuoteHoldAction(
  raw: unknown
): Promise<TripActionResult<{ expiresAt: Date }>> {
  return run(() => tripDoor.extendQuoteHold(raw), {
    fallback: "Couldn't extend the hold.",
    message: "Hold extended.",
    tripId: tripIdOf(raw),
  });
}

const RESERVE_MESSAGES: Record<ReserveOutcome, string> = {
  reserved: "Reserved: the guest pays later.",
  confirmed: "Confirmed: every boat had its owner's OK and a captain. The guest pays later.",
  unchanged: "Pay later saved.",
  slot_taken: "Pay later saved, but the dates were taken: move the trip.",
  not_enough: "Pay later saved.",
  not_open: "Pay later saved.",
};

export async function reserveWithoutPaymentAction(
  raw: unknown
): Promise<TripActionResult<ReserveOutcome>> {
  return run(() => tripDoor.reserveWithoutPayment(raw), {
    fallback: "Couldn't reserve the trip.",
    message: (r) => RESERVE_MESSAGES[r],
    tripId: tripIdOf(raw),
  });
}

/** The words after an answer staff recorded for the owner (yes or no). */
function answerMessage(r: AnswerOutcome): string {
  switch (r.outcome) {
    case "YES":
      return r.quoteSent
        ? "Owner's yes recorded. The quote went to the guest."
        : r.tripConfirmed
          ? "Owner's yes recorded. The trip is confirmed."
          : "Owner's yes recorded.";
    case "NO":
      return r.blocked
        ? "Owner's no recorded. The dates are blocked on their calendar."
        : "Owner's no recorded.";
    case "DATE_TAKEN":
      return "The date was taken in the meantime, so the yes wasn't recorded.";
    case "ALREADY":
      return "That answer was already recorded.";
    case "CLOSED":
      return "That trip is closed.";
  }
}

export async function answerForOwnerAction(
  tripId: string,
  raw: unknown
): Promise<TripActionResult<AnswerOutcome>> {
  return run(() => tripDoor.answerForOwner(raw), {
    fallback: "Couldn't record the owner's answer.",
    message: answerMessage,
    tripId,
  });
}

export async function askOwnerAgainAction(
  tripId: string,
  raw: unknown
): Promise<TripActionResult<{ asked: boolean; dueAt: Date | null }>> {
  return run(() => tripDoor.askOwnerAgain(raw), {
    fallback: "Couldn't ask the owner.",
    message: (r) =>
      r.asked
        ? "Asked again. The old link no longer works."
        : "It starts within 3 hours: call the owner.",
    tripId,
  });
}

export async function assignCaptainAction(
  tripId: string,
  raw: unknown
): Promise<TripActionResult<{ tripConfirmed: boolean }>> {
  return run(() => tripDoor.assignCaptain(raw), {
    fallback: "Couldn't assign the captain.",
    message: (r) => (r.tripConfirmed ? "Captain saved. The trip is confirmed." : "Captain saved."),
    tripId,
  });
}

export async function setCrewAction(tripId: string, raw: unknown): Promise<TripActionResult<void>> {
  return run(() => tripDoor.setCrew(raw), {
    fallback: "Couldn't save the crew.",
    message: "Crew saved.",
    tripId,
  });
}

export async function markTripLostAction(raw: unknown): Promise<TripActionResult<void>> {
  return run(() => tripDoor.markTripLost(raw), {
    fallback: "Couldn't close the trip.",
    message: "Marked lost.",
    tripId: tripIdOf(raw),
  });
}

/** "Trip cancelled. $1,669.04 refunded. Send $1,669.04 back by Zelle, then Mark sent in Money > To pay." */
function cancelledWords(r: Awaited<ReturnType<typeof tripDoor.cancelAndRefund>>): string {
  const back = r.stripeCents + r.recordedCents;
  const parts = ["Trip cancelled."];
  if (back > 0) parts.push(`${formatCents(back)} refunded.`);
  for (const t of r.toSend) {
    parts.push(
      `Send ${formatCents(t.amountCents)} back by ${t.method}, then Mark sent in Money > To pay.`
    );
  }
  for (const p of r.problems) parts.push(p);
  return parts.join(" ");
}

export async function cancelAndRefundAction(
  raw: unknown
): Promise<TripActionResult<Awaited<ReturnType<typeof tripDoor.cancelAndRefund>>>> {
  return run(() => tripDoor.cancelAndRefund(raw), {
    fallback: "Couldn't cancel the trip.",
    message: cancelledWords,
    tripId: tripIdOf(raw),
  });
}

export async function sendBalanceLinkAction(
  raw: unknown
): Promise<TripActionResult<{ balanceCents: number }>> {
  return run(() => tripDoor.sendBalanceLink(raw), {
    fallback: "Couldn't send the balance link.",
    message: (r) => `Pay link sent: ${formatCents(r.balanceCents)} to pay.`,
    tripId: tripIdOf(raw),
  });
}

/** `note` is in the message too: the trip's code is past its limit now. */
export async function reopenTripAction(
  tripId: string
): Promise<TripActionResult<{ note: string | null }>> {
  return run(() => tripDoor.reopenTrip(tripId), {
    fallback: "Couldn't reopen the trip.",
    message: ({ note }) => (note ? `Trip reopened. ${note}` : "Trip reopened."),
    tripId,
  });
}

export async function markNoShowAction(tripId: string): Promise<TripActionResult<void>> {
  return run(() => tripDoor.markNoShow(tripId), {
    fallback: "Couldn't mark the no-show.",
    message: "Marked as a no-show.",
    tripId,
  });
}

export async function addTripNoteAction(raw: unknown): Promise<TripActionResult<void>> {
  return run(() => tripDoor.addTripNote(raw), {
    fallback: "Couldn't add the note.",
    message: "Note added.",
    tripId: tripIdOf(raw),
  });
}

export async function logTripContactAction(raw: unknown): Promise<TripActionResult<void>> {
  return run(() => tripDoor.logTripContact(raw), {
    fallback: "Couldn't log the contact.",
    message: "Contact logged.",
    tripId: tripIdOf(raw),
  });
}

export async function claimTripAction(tripId: string): Promise<TripActionResult<void>> {
  return run(() => boardDoor.claimTripFromBoard(tripId), {
    fallback: "Couldn't claim the trip.",
    message: "The trip is yours.",
    tripId,
  });
}

/** Null unassigns. */
export async function assignTripAction(
  tripId: string,
  staffUserId: string | null
): Promise<TripActionResult<void>> {
  return run(() => boardDoor.assignTripFromBoard(tripId, staffUserId), {
    fallback: "Couldn't assign the trip.",
    message: staffUserId ? "Trip assigned." : "Trip unassigned.",
    tripId,
  });
}
