import type { TripEmailData } from "@/features/trips/trip-email.types";
import type { CancelReason, PaymentMethod } from "@/shared/domain/values";
import { withZone } from "@/shared/domain/zone";
import { payNowOf, tripTotalCents } from "@/shared/money";
import {
  KOS_CONTACT_PHONE,
  strong,
  type DraftBlock,
  type DraftRow,
  type EmailDraft,
  type Inline,
  type InlinePart,
} from "./draft";
import {
  balanceRows,
  balanceSentence,
  boatLabel,
  clearingRow,
  hi,
  leftRows,
  leftSentence,
  localTime,
  longDate,
  money,
  priceRows,
  shortDate,
  stillToPayCents,
  tripRows,
} from "./format";
import type { RenderedEmail, TemplateData } from "./index";
import { guestReply } from "./reply";
import { guestWelcome } from "./welcome";

/**
 * The guest templates: an email draft (laid out by ./layout.ts) and a text
 * each. The wording follows the emails sent before the rebuild, where one
 * existed. Every price is the full price with the "Service fee" line in it
 * (rules 4.1, 4.2); every receipt says what was paid today, in total, what's
 * left and when it's due (8.6).
 */

/** An email draft in the house layout; the welcome email, laid out as a campaign, comes whole. */
export interface Built<E extends EmailDraft | RenderedEmail = EmailDraft> {
  email: E;
  sms: string;
}

/** An ISO time as "Fri 6:00 PM EDT", on the trip's clock. */
const hearByWords = (iso: string, timezone: string) =>
  withZone(new Date(iso), timezone, "EEE h:mm a");

const NEED_US_SOONER = `Need us sooner? Call or text ${KOS_CONTACT_PHONE}.`;
const QUESTIONS = "Questions or special requests? Reply to this email.";

/** A guest email with the house greeting, sign-off and contact footer. */
function guestEmail(
  name: string | null | undefined,
  subject: string,
  previewText: string,
  blocks: (DraftBlock | null | false)[],
  signOff = "Warm regards,"
): EmailDraft {
  return {
    subject,
    previewText,
    layout: "brand",
    greeting: hi(name),
    blocks: blocks.filter((b): b is DraftBlock => Boolean(b)),
    signOff,
    footer: "contact",
  };
}

const paragraph = (text: Inline | null): DraftBlock | null =>
  text ? { kind: "paragraph", text } : null;
const tripBox = (trip: TripEmailData): DraftBlock => ({
  kind: "rows",
  title: "Your trip",
  rows: tripRows(trip),
});
const priceBox = (trip: TripEmailData): DraftBlock => ({
  kind: "rows",
  title: "Price",
  rows: priceRows(trip.lines, trip.money.totalCents),
  amounts: true,
});
const balanceBox = (trip: TripEmailData): DraftBlock => ({
  kind: "rows",
  title: "Your payments",
  rows: balanceRows(trip),
  amounts: true,
});
const openTrip = (trip: TripEmailData, label = "View your trip"): DraftBlock => ({
  kind: "action",
  label,
  url: trip.tripUrl,
});

/**
 * What a balance reminder asks for. While a bank payment is clearing for part
 * of the balance, that's the rest, said so, and with no Pay button: nothing
 * can be paid online until the payment lands (tripMoney offers no option).
 */
function balanceAsk(trip: TripEmailData): {
  cents: number;
  afterClearing: readonly InlinePart[];
  button: string;
  smsLink: string;
} {
  const m = trip.money;
  const rest = stillToPayCents(m.balanceCents, m.clearingCents);
  const part = m.clearingCents > 0 && rest > 0;
  const canPay = payNowOf(m.options) !== null;
  return {
    cents: part ? rest : m.balanceCents,
    afterClearing: part
      ? [
          " That's after your bank payment of ",
          strong(money(m.clearingCents)),
          ", which is still clearing. You can pay the rest from your trip page once it lands.",
        ]
      : [],
    button: canPay ? "Pay the balance" : "View your trip",
    smsLink: canPay ? `Pay here: ${trip.tripUrl}` : `Details: ${trip.tripUrl}`,
  };
}
const nextSteps = (items: string[]): DraftBlock => ({
  kind: "list",
  title: "What happens next",
  items,
});

/**
 * What's still to pay to reserve the date (rule 8.1): the rest of the deposit,
 * or of the price from the due date on, which is the DEPOSIT option, else the
 * FULL one. Null once the date is reserved (the trip then offers only the
 * balance), while nothing can be paid (a bank payment clearing), or when
 * enough is paid and the date still isn't reserved (it was taken; staff are told).
 */
function toReserveCents(trip: TripEmailData): number | null {
  const m = trip.money;
  const quoted = m.options.some((o) => o.option === "DEPOSIT" || o.option === "FULL");
  const short = m.requiredToReserveCents - m.paidCents;
  return quoted && short > 0 ? short : null;
}

/**
 * The button on guest.balance_changed. Only a trip paid in full before the
 * change owes just the difference; otherwise the balance includes what was
 * already left to pay. No Pay button while nothing can be paid online (a bank
 * payment clearing).
 */
function changedPriceButton(trip: TripEmailData, totalBeforeCents: number): string {
  if (trip.money.balanceCents <= 0 || !payNowOf(trip.money.options)) return "View your trip";
  return trip.money.paidCents >= totalBeforeCents ? "Pay the difference" : "Pay the balance";
}

/** What the guest can pay now, from the trip's checkout options. */
function payToBookSentence(trip: TripEmailData): string {
  const options = trip.money.options;
  const deposit = options.find((o) => o.option === "DEPOSIT");
  const full = options.find((o) => o.option === "FULL");
  const balance = options.find((o) => o.option === "BALANCE");
  if (deposit && full) {
    return `Pay the ${money(deposit.amountCents)} deposit, or the full ${money(full.amountCents)}, to reserve your date.`;
  }
  if (full) return `Pay ${money(full.amountCents)} to reserve your date.`;
  if (balance) return `You have ${money(balance.amountCents)} left to pay.`;
  return "Open your trip to review the price and pay to book.";
}

const CANCEL_WHY: Record<CancelReason, string> = {
  GUEST: ", as you asked",
  WEATHER: " because of the weather",
  BOAT: " because of a problem with the boat",
  KOS: "",
  OTHER: "",
};

const REFUND_HOW: Record<PaymentMethod, string> = {
  CARD: " to your card",
  BANK_DEBIT: " to your bank account",
  BNPL: " to your pay-over-time plan",
  ZELLE: " by Zelle",
  CASH: " in cash",
  CHECK: " by check",
  WIRE: " by wire transfer",
  MARKETPLACE: " through the platform you booked on",
  OTHER: "",
};

const STRIPE_REFUND_NOTE = "It usually shows on your statement within 5 to 10 business days.";

/**
 * The refund email's figures. Not the trip's Total / Paid / Left to pay: a
 * cancelled trip owes nothing, and a refund credit lowers the price, so those
 * wouldn't add up. A Stripe refund can still be pending when this is sent, and
 * the trip's money counts only refunds that went through: the totals show only
 * when they include this one.
 */
function refundRows(trip: TripEmailData, amountCents: number): DraftRow[] {
  const m = trip.money;
  const counted = m.refundedCents >= amountCents;
  const rows: DraftRow[] = [{ label: "Refunded today", value: money(amountCents), strong: true }];
  if (counted && m.refundedCents > amountCents) {
    rows.push({ label: "Refunded in total", value: money(m.refundedCents) });
  }
  if (counted) rows.push({ label: "Paid after refunds", value: money(m.paidCents) });
  if (m.balanceCents > 0) {
    rows.push({ label: "Left to pay", value: money(m.balanceCents) });
    rows.push(...leftRows(m.balanceCents, m.clearingCents, m.dueDate));
  }
  return rows;
}

/** Rule 4.3: the trip-details email says gratuity isn't part of the price. */
const GRATUITY_TITLE = "Gratuity isn't included in your price";
const GRATUITY_TEXT =
  "It's up to you, usually 10 to 20%, and you give it to the crew directly after the trip.";

/** What carriers ask the first text after a yes to say. */
const OFFER_TEXTS_ON =
  "KOS Yachts: You're signed up for offers and news by text. Msg frequency varies. Msg & data rates may apply. Reply HELP for help.";

export const guestTemplates = {
  "guest.inquiry_received": (d: TemplateData["guest.inquiry_received"]): Built => {
    const rows = [
      d.boatName ? { label: "Yacht", value: d.boatName } : null,
      d.preferredDate ? { label: "Date", value: longDate(d.preferredDate) } : null,
    ].filter((r) => r !== null);
    return {
      email: guestEmail(
        d.name,
        "We received your charter inquiry — KOS Yachts",
        "Your inquiry is with our team. A charter specialist will reach out shortly.",
        [
          paragraph(
            "Thanks for reaching out to KOS Yachts. A charter specialist is reviewing your request and will get back to you with boat options and pricing."
          ),
          rows.length > 0 && { kind: "rows", title: "Your request", rows },
          nextSteps([
            "A charter specialist reviews your request.",
            `We reply within ${d.replyWithinHours} hours with options and pricing.`,
            NEED_US_SOONER,
          ]),
        ]
      ),
      sms: `KOS Yachts: thanks for your inquiry. A charter specialist will reply within ${d.replyWithinHours} hours.`,
    };
  },

  "guest.request_received": ({ trip, hearBy }: TemplateData["guest.request_received"]): Built => {
    // PORTALS 7.9: the owner's deadline, worded on the trip's clock ("Fri 6:00 PM EDT").
    const by = hearBy ? hearByWords(hearBy, trip.timezone) : null;
    return {
      email: guestEmail(
        trip.customerName,
        `We received your request — ${boatLabel(trip)}`,
        by
          ? `We're checking with the boat. You'll hear by ${by}.`
          : "We're checking the boat and will send you the link to book.",
        [
          paragraph(
            by
              ? [
                  "Thanks for your request to book ",
                  strong(boatLabel(trip)),
                  ". We're checking with the boat. You'll hear by ",
                  strong(by),
                  ", with the link to review the price and pay to book.",
                ]
              : [
                  "Thanks for your request to book ",
                  strong(boatLabel(trip)),
                  ". We're checking with the boat and will send you the link to review the price and pay to book.",
                ]
          ),
          tripBox(trip),
          nextSteps([
            "We check the boat is free for your time.",
            "You get a link to review the full price and pay to book.",
            NEED_US_SOONER,
          ]),
        ]
      ),
      sms: by
        ? `KOS Yachts: we received your request for ${boatLabel(trip)} (${trip.tripRef}). We're checking with the boat. You'll hear by ${by}.`
        : `KOS Yachts: we received your request for ${boatLabel(trip)} (${trip.tripRef}). We'll send you the link to book shortly.`,
    };
  },

  /** The owner can't do a website request (PORTALS 7.7): KOS looks for another boat. */
  "guest.request_declined": ({
    trip,
    boatName,
    day,
  }: TemplateData["guest.request_declined"]): Built => ({
    email: guestEmail(
      trip.customerName,
      `${boatName} can't make it on ${day}`,
      "Our team is finding you options and will be in touch today.",
      [
        paragraph([
          strong(boatName),
          ` can't make it on ${day}. Our team is finding you options and will be in touch today.`,
        ]),
        paragraph("Nothing was charged."),
        tripBox(trip),
        { kind: "list", title: null, items: [QUESTIONS, NEED_US_SOONER] },
      ]
    ),
    sms: `KOS Yachts: ${boatName} can't make it on ${day}. Our team is finding you options and will be in touch today. Nothing was charged.`,
  }),

  /** A booked trip's time changed (PORTALS 10.1 row 16). */
  "guest.trip_rescheduled": ({ trip, was }: TemplateData["guest.trip_rescheduled"]): Built => ({
    email: guestEmail(
      trip.customerName,
      `Your trip ${trip.tripRef} has a new time`,
      `Your trip on ${boatLabel(trip)} moved. It was ${was}.`,
      [
        paragraph(["Your trip on ", strong(boatLabel(trip)), ` has a new time. It was ${was}.`]),
        tripBox(trip),
        openTrip(trip),
        {
          kind: "list",
          title: null,
          items: ["Not what you agreed? Reply to this email.", NEED_US_SOONER],
        },
      ]
    ),
    sms: `KOS Yachts: your trip ${trip.tripRef} has a new time: ${trip.boats[0]?.localWhen ?? "see your trip"}. It was ${was}.`,
  }),

  "guest.trip_link": (d: TemplateData["guest.trip_link"]): Built => {
    const { trip } = d;
    const holdUntil = d.holdExpiresAt ? localTime(d.holdExpiresAt, trip.timezone) : null;
    const hold = holdUntil ? `We're holding your date until ${holdUntil}.` : null;
    return {
      email: guestEmail(
        trip.customerName,
        `Your trip is ready to book — ${boatLabel(trip)}`,
        "Your trip is ready. Open it to review the price and pay to book.",
        [
          paragraph([
            "Your trip on ",
            strong(boatLabel(trip)),
            " is ready. Open it to review the full price and pay to book.",
          ]),
          paragraph(holdUntil ? ["We're holding your date until ", strong(holdUntil), "."] : null),
          tripBox(trip),
          priceBox(trip),
          { kind: "action", label: "View your trip", url: d.tripUrl },
          nextSteps([
            payToBookSentence(trip),
            "Gratuity for the crew isn't included in the price.",
            QUESTIONS,
          ]),
        ]
      ),
      sms: `KOS Yachts: your trip ${trip.tripRef} is ready. Review the price and pay to book: ${d.tripUrl}${hold ? ` ${hold}` : ""}`,
    };
  },

  "guest.payment_receipt": ({
    trip,
    receipt,
    confirmed = false,
  }: TemplateData["guest.payment_receipt"]): Built => {
    const left = receipt.leftCents;
    // Money recorded by hand while a bank payment clears: what that payment covers is on its
    // way, not due. All of what's left (clearing), or only part of it (the rest is still asked for).
    const clearingCents = trip.money.clearingCents;
    const clearing = clearingRow(left, clearingCents);
    const rest = stillToPayCents(left, clearingCents);
    const rows = [
      { label: "Paid today", value: money(receipt.paidTodayCents), strong: true },
      { label: "Paid in total", value: money(receipt.paidTotalCents) },
      { label: "Left to pay", value: money(left) },
      ...leftRows(left, clearingCents, receipt.dueDate),
    ];
    const total = tripTotalCents(receipt.lines);
    // A payment below what reserving needs (a manual one under the deposit) leaves the
    // trip Quoted: the date isn't reserved and the hold can still run out (rule 8.1).
    const toReserve = toReserveCents(trip);
    const reserveLine = toReserve ? `Pay ${money(toReserve)} more to reserve your date.` : null;
    // The first payment reserves the date; staff then confirm it with the boat (rule 6.3),
    // unless the owner's OK and the captain came first and this payment confirmed it too.
    const firstPayment = receipt.paidTotalCents === receipt.paidTodayCents;
    return {
      email: guestEmail(
        trip.customerName,
        `Payment received — ${trip.tripRef}`,
        `We received your payment of ${money(receipt.paidTodayCents)}.`,
        [
          paragraph([
            "We've received your payment of ",
            strong(money(receipt.paidTodayCents)),
            " for ",
            strong(boatLabel(trip)),
            ". Thank you!",
          ]),
          paragraph(
            toReserve
              ? [
                  "Your date isn't reserved yet. Pay ",
                  strong(money(toReserve)),
                  " more to reserve it.",
                ]
              : (leftSentence(left, clearingCents, receipt.dueDate) ?? "Your trip is paid in full.")
          ),
          { kind: "rows", title: "Your payment", rows, amounts: true },
          { kind: "rows", title: "Price", rows: priceRows(receipt.lines, total), amounts: true },
          tripBox(trip),
          openTrip(trip, toReserve ? "Pay from your trip" : "View your trip"),
          reserveLine
            ? nextSteps([reserveLine, QUESTIONS, NEED_US_SOONER])
            : firstPayment &&
              nextSteps([
                confirmed
                  ? "Your trip is confirmed."
                  : "We're confirming your date with the boat and will email your confirmation, usually the same day.",
                QUESTIONS,
                NEED_US_SOONER,
              ]),
        ],
        "Thank you,"
      ),
      sms:
        `KOS Yachts: we received ${money(receipt.paidTodayCents)} for ${trip.tripRef}. Paid in total: ${money(receipt.paidTotalCents)}.` +
        (reserveLine
          ? ` ${reserveLine} ${trip.tripUrl}`
          : clearing
            ? " Your bank payment is still clearing: nothing more to pay now."
            : left > 0
              ? `${rest < left ? ` ${money(clearingCents)} is still clearing. To pay after it clears` : " Left to pay"}: ${money(rest)}${receipt.dueDate ? `, due ${shortDate(receipt.dueDate)}` : ""}.`
              : " You're paid in full."),
    };
  },

  "guest.payment_clearing": ({
    trip,
    amountCents,
  }: TemplateData["guest.payment_clearing"]): Built => ({
    email: guestEmail(
      trip.customerName,
      `Your bank payment is on its way — ${trip.tripRef}`,
      `Your bank payment of ${money(amountCents)} is clearing.`,
      [
        paragraph([
          "Your bank payment of ",
          strong(money(amountCents)),
          " for ",
          strong(boatLabel(trip)),
          " is on its way. Bank payments take a few business days to clear, and your date stays held while it does.",
        ]),
        paragraph("We'll email you a receipt as soon as it lands."),
        tripBox(trip),
        openTrip(trip),
      ]
    ),
    sms: `KOS Yachts: your bank payment of ${money(amountCents)} for ${trip.tripRef} is clearing. It takes a few business days; your date stays held.`,
  }),

  "guest.payment_failed": ({ trip, amountCents }: TemplateData["guest.payment_failed"]): Built => {
    // KOS-1054: the same money may have been paid another way while this one cleared.
    // With nothing left to pay, the guest isn't asked to try again (the team alert's own test);
    // with less left than what failed, they're asked for that, not for the failed amount again.
    const left = trip.money.balanceCents;
    const canPay = left > 0;
    const less = canPay && left < amountCents;
    return {
      email: guestEmail(
        trip.customerName,
        `Your payment didn't go through — ${trip.tripRef}`,
        `Your payment of ${money(amountCents)} didn't go through.`,
        [
          paragraph([
            "Your payment of ",
            strong(money(amountCents)),
            " for ",
            strong(boatLabel(trip)),
            " didn't go through, so nothing was charged.",
          ]),
          paragraph(
            less
              ? [
                  strong(money(left)),
                  " is still left to pay on this trip. You can pay it from your trip page.",
                ]
              : canPay
                ? "You can try again, or use another way to pay, from your trip page."
                : "There's nothing more to pay on this trip, so you don't need to do anything."
          ),
          openTrip(trip, canPay ? "Pay from your trip" : "View your trip"),
          { kind: "list", title: null, items: [NEED_US_SOONER] },
        ]
      ),
      sms:
        `KOS Yachts: your payment of ${money(amountCents)} for ${trip.tripRef} didn't go through. ` +
        (less
          ? `${money(left)} is left to pay: ${trip.tripUrl}`
          : canPay
            ? `Try again here: ${trip.tripUrl}`
            : "Nothing more is due."),
    };
  },

  "guest.trip_confirmed": ({ trip }: TemplateData["guest.trip_confirmed"]): Built => ({
    email: guestEmail(
      trip.customerName,
      `Booking confirmed — ${boatLabel(trip)}`,
      "Your charter is confirmed. See you on the water.",
      [
        paragraph([
          "Your charter on ",
          strong(boatLabel(trip)),
          " is confirmed. We can't wait to welcome you aboard.",
        ]),
        paragraph(balanceSentence(trip)),
        tripBox(trip),
        balanceBox(trip),
        openTrip(trip),
        nextSteps([
          "Two days before your trip we'll send where to meet and what to bring.",
          QUESTIONS,
          NEED_US_SOONER,
        ]),
      ],
      "See you on the water,"
    ),
    sms: `KOS Yachts: your trip ${trip.tripRef} on ${boatLabel(trip)} is confirmed. Details: ${trip.tripUrl}`,
  }),

  "guest.balance_changed": ({
    trip,
    totalBeforeCents,
  }: TemplateData["guest.balance_changed"]): Built => ({
    email: guestEmail(
      trip.customerName,
      `Your trip was updated — ${trip.tripRef}`,
      `Your new total is ${money(trip.money.totalCents)}.`,
      [
        paragraph([
          "We've updated your trip on ",
          strong(boatLabel(trip)),
          ". The new total is ",
          strong(money(trip.money.totalCents)),
          ` (it was ${money(totalBeforeCents)}).`,
        ]),
        paragraph(balanceSentence(trip)),
        priceBox(trip),
        balanceBox(trip),
        openTrip(trip, changedPriceButton(trip, totalBeforeCents)),
      ]
    ),
    // Nothing to pay online (a bank payment clearing): the text names no amount to pay.
    sms:
      `KOS Yachts: your trip ${trip.tripRef} was updated. New total ${money(trip.money.totalCents)}` +
      (payNowOf(trip.money.options)
        ? `, ${money(trip.money.balanceCents)} left to pay: ${trip.tripUrl}`
        : `. Details: ${trip.tripUrl}`),
  }),

  "guest.balance_reminder": ({ trip, dueDate }: TemplateData["guest.balance_reminder"]): Built => {
    const ask = balanceAsk(trip);
    return {
      email: guestEmail(
        trip.customerName,
        `Your balance is due ${shortDate(dueDate)} — ${trip.tripRef}`,
        `${money(ask.cents)} is due by ${longDate(dueDate)}.`,
        [
          paragraph([
            "A friendly reminder: the remaining ",
            strong(money(ask.cents)),
            " for your trip on ",
            strong(boatLabel(trip)),
            " is due by ",
            strong(longDate(dueDate)),
            ".",
            ...ask.afterClearing,
          ]),
          balanceBox(trip),
          openTrip(trip, ask.button),
        ]
      ),
      sms: `KOS Yachts: ${money(ask.cents)} for ${trip.tripRef} is due ${shortDate(dueDate)}. ${ask.smsLink}`,
    };
  },

  "guest.balance_due": ({ trip, dueDate }: TemplateData["guest.balance_due"]): Built => {
    const ask = balanceAsk(trip);
    return {
      email: guestEmail(
        trip.customerName,
        `Your balance is due today — ${trip.tripRef}`,
        `${money(ask.cents)} is due today.`,
        [
          paragraph([
            "The remaining ",
            strong(money(ask.cents)),
            " for your trip on ",
            strong(boatLabel(trip)),
            " is due today, ",
            strong(longDate(dueDate)),
            ".",
            ...ask.afterClearing,
          ]),
          balanceBox(trip),
          openTrip(trip, ask.button),
          {
            kind: "list",
            title: null,
            items: [`Questions about paying? Call or text ${KOS_CONTACT_PHONE}.`],
          },
        ]
      ),
      sms: `KOS Yachts: ${money(ask.cents)} for ${trip.tripRef} is due today. ${ask.smsLink}`,
    };
  },

  "guest.trip_details": ({ trip, tripBoatId }: TemplateData["guest.trip_details"]): Built => {
    // Never another boat's details under this boat's dedupe key: a boat removed since the
    // job read it fails to render, and send.ts marks the message FAILED.
    const boat = trip.boats.find((b) => b.tripBoatId === tripBoatId);
    if (!boat) throw new RangeError(`Trip boat ${tripBoatId} isn't on trip ${trip.tripRef}`);
    const name = boat.name;
    const pickup = boat.pickupLocation?.trim() || null;
    const dock = boat.dockInfo?.trim() || null;
    const parking = boat.parkingInfo?.trim() || null;
    const where = pickup ?? dock;
    const rows = [
      { label: "Trip", value: trip.tripRef },
      { label: "Yacht", value: name },
      { label: "When", value: boat.localWhen },
      { label: "Where", value: where ?? "We'll confirm the meeting point with you." },
      // A pickup typed on the trip doesn't replace how to board, which can hold the gate code.
      ...(pickup && dock && dock !== pickup ? [{ label: "Boarding details", value: dock }] : []),
      ...(parking ? [{ label: "Parking", value: parking }] : []),
      { label: "Guests", value: String(boat.guestCount) },
    ];
    return {
      email: guestEmail(
        trip.customerName,
        `Your trip details — ${name}`,
        `Where to meet and what to bring for ${name}.`,
        [
          paragraph([
            "Your trip on ",
            strong(name),
            " is almost here. Here's where to meet and what to bring.",
          ]),
          { kind: "rows", title: "Where and when", rows },
          {
            kind: "list",
            title: "What to bring",
            items: [
              "A photo ID for the lead guest",
              "Sunscreen, sunglasses and a hat",
              "Swimwear and a towel",
              "Soft-soled shoes, or bare feet on deck",
              "A light layer for the breeze",
            ],
          },
          paragraph("Please arrive a few minutes early so you can board on time."),
          { kind: "callout", title: GRATUITY_TITLE, text: GRATUITY_TEXT },
          paragraph(balanceSentence(trip)),
          openTrip(trip),
        ],
        "See you on the water,"
      ),
      sms:
        `KOS Yachts: your trip on ${name}, ${boat.localWhen}. Meet at: ${where ?? "we'll confirm the meeting point"}. ` +
        "Bring ID, sunscreen and a towel. Gratuity isn't included in your price.",
    };
  },

  "guest.thank_you": ({ trip, reviewUrl }: TemplateData["guest.thank_you"]): Built => ({
    email: guestEmail(
      trip.customerName,
      "Thank you for sailing with KOS Yachts",
      "We hope you had a wonderful time on the water.",
      [
        paragraph([
          "Thank you for sailing with us on ",
          strong(boatLabel(trip)),
          ". We hope you had a wonderful time on the water.",
        ]),
        paragraph(
          reviewUrl
            ? "Would you take a minute to tell others about your trip? It helps us a lot."
            : "We'd love to have you aboard again. Reply any time to plan your next trip."
        ),
        reviewUrl ? { kind: "action", label: "Leave a review", url: reviewUrl } : null,
      ],
      "With thanks,"
    ),
    sms: `KOS Yachts: thank you for sailing with us on ${boatLabel(trip)}!${reviewUrl ? ` Tell others about your trip: ${reviewUrl}` : ""}`,
  }),

  "guest.trip_cancelled": ({ trip, reason }: TemplateData["guest.trip_cancelled"]): Built => ({
    email: guestEmail(
      trip.customerName,
      `Your trip ${trip.tripRef} is cancelled`,
      `Your trip on ${boatLabel(trip)} is cancelled.`,
      [
        paragraph([
          "Your trip on ",
          strong(boatLabel(trip)),
          ` is cancelled${CANCEL_WHY[reason]}.`,
        ]),
        paragraph(
          "Our team will be in touch about any refund, and we'll email you as soon as one is issued."
        ),
        tripBox(trip),
        { kind: "list", title: null, items: ["Questions? Reply to this email.", NEED_US_SOONER] },
      ]
    ),
    sms: `KOS Yachts: your trip ${trip.tripRef} on ${boatLabel(trip)} is cancelled${CANCEL_WHY[reason]}. Our team will be in touch about any refund.`,
  }),

  "guest.refund_issued": ({
    trip,
    amountCents,
    method,
  }: TemplateData["guest.refund_issued"]): Built => {
    const how = method ? REFUND_HOW[method] : "";
    const viaStripe = method === "CARD" || method === "BANK_DEBIT" || method === "BNPL";
    return {
      email: guestEmail(
        trip.customerName,
        `Your refund of ${money(amountCents)} — ${trip.tripRef}`,
        `We've refunded ${money(amountCents)}.`,
        [
          paragraph([
            "We've refunded ",
            strong(money(amountCents)),
            `${how} for your trip ${trip.tripRef}.`,
          ]),
          paragraph(viaStripe ? STRIPE_REFUND_NOTE : null),
          {
            kind: "rows",
            title: "Your refund",
            rows: refundRows(trip, amountCents),
            amounts: true,
          },
          openTrip(trip),
        ]
      ),
      sms: `KOS Yachts: we've refunded ${money(amountCents)}${how} for ${trip.tripRef}.${viaStripe ? ` ${STRIPE_REFUND_NOTE}` : ""}`,
    };
  },

  "guest.account_invite": (d: TemplateData["guest.account_invite"]): Built => ({
    email: guestEmail(
      d.name,
      "See your trip on KOS Yachts",
      "Sign in with your email to see your trip and pay online.",
      [
        paragraph(
          `You can see your trip${d.tripRef ? ` ${d.tripRef}` : ""} online: the price, what's paid, and every update.`
        ),
        paragraph([
          "Sign in with ",
          strong(d.email),
          ". We'll email you a code, so there's no password to remember.",
        ]),
        { kind: "action", label: "Sign in", url: d.signInUrl },
      ]
    ),
    sms: `KOS Yachts: see your trip${d.tripRef ? ` ${d.tripRef}` : ""} online. Sign in with ${d.email}: ${d.signInUrl}`,
  }),

  "guest.reply": guestReply,

  "guest.welcome": guestWelcome,

  // Text only: the email half is what every template has, and nothing sends it.
  "guest.campaign_text": (d: TemplateData["guest.campaign_text"]): Built => ({
    email: guestEmail(null, "News from KOS Yachts", d.text, [paragraph(d.text)]),
    sms: d.text,
  }),

  "guest.offer_texts_on": (): Built => ({
    email: guestEmail(null, "Offers by text", OFFER_TEXTS_ON, [paragraph(OFFER_TEXTS_ON)]),
    sms: OFFER_TEXTS_ON,
  }),

  "guest.new_message": (d: TemplateData["guest.new_message"]): Built => ({
    email: guestEmail(
      d.name,
      `You have a new message about your trip ${d.tripRef}`,
      "Read it and reply on your trip's page.",
      [
        paragraph(
          `You have a new message about your trip ${d.tripRef} from the KOS Yachts team. Read it and reply on your trip's page.`
        ),
        paragraph(
          "If you're asked to sign in, use this email address. We'll email you a code, so there's no password to remember."
        ),
        { kind: "action", label: "Read the message", url: d.url },
      ]
    ),
    sms: `KOS Yachts: you have a new message about your trip ${d.tripRef}. Read it here: ${d.url}`,
  }),
} satisfies {
  [K in keyof TemplateData as K extends `guest.${string}` ? K : never]: (
    d: TemplateData[K]
  ) => Built<EmailDraft | RenderedEmail>;
};
