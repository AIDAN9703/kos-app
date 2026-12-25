import type { InquiryRow } from "@/features/inquiries/inquiry.types";
import { ownerNameFor, ownerShortName } from "@/features/owner-accounts/domain/owner-name";
import { dayLabel, firstName } from "@/features/reports/domain/needs-you";
import type { BoardRow } from "@/features/trips/board.types";
import { mayChangeTrip } from "@/features/trips/domain/staff-scope";
import { BOOKING_SOURCE_LABELS } from "@/features/trips/trip-presentation";
import type { TripStage } from "@/shared/domain/values";
import { mailableEmail } from "@/shared/lib/utils/people-display";
import type { TripMoney } from "@/shared/money";
import type { Next, NextVerb, TripBoatNextFacts, TripNextFacts } from "./domain/next-move";
import type { RowEmblem } from "./domain/row-emblems";
import {
  BOOKED_VIA_LABELS,
  compactWhen,
  leadAsk,
  receivedWords,
  tripPaidState,
} from "./domain/row-words";
import type { TripNextExtras } from "./queries/pipeline.reads";
import type { NextCell, PipelineLeadRow, PipelineRow } from "./pipeline.types";
import { TEAM_TIMEZONE } from "@/shared/domain/local-time";

/**
 * Trips' rows from what the reads gathered (PORTALS 9.2): the facts the Next
 * rule reads, and each row of the Leads table and the trips table as the page
 * shows it. No database here; the door calls these. Client-safe.
 */

/** Where things open, by portal. */
export interface RowPaths {
  /** "/admin/trips" or "/brokers/trips". */
  tripsBase: string;
  /** "/admin/trips/leads" or "/brokers/trips/leads". */
  leadsBase: string;
}

export function pathsFor(portal: "admin" | "broker"): RowPaths {
  return portal === "admin"
    ? { tripsBase: "/admin/trips", leadsBase: "/admin/trips/leads" }
    : { tripsBase: "/brokers/trips", leadsBase: "/brokers/trips/leads" };
}

/** The Next rule's facts for a trip, from its board row, its money and its boats. */
export function tripNextFacts(
  board: BoardRow,
  money: Pick<
    TripMoney,
    "totalCents" | "balanceCents" | "refundDueCents" | "clearingCents" | "dueDate"
  >,
  extras: TripNextExtras,
  /** attentionFlagsFor(the viewer): a broker never sees owner pay. */
  allowedFlags: readonly string[],
  /** Admins: owners by name; brokers read "the owner" (5.1). */
  seesOwners = true
): TripNextFacts {
  const owner = (b: { ownerName: string; ownerIsHouse: boolean }) =>
    ownerNameFor(b.ownerName, b.ownerIsHouse, seesOwners);
  // Whose pay waits on a decision: dropped boats count. Named only when it's one owner.
  const owners = [
    ...new Set(extras.boats.filter((b) => !b.ownerIsHouse).map((b) => ownerShortName(owner(b)))),
  ];
  return {
    kind: "trip",
    stage: board.stage,
    bookedVia: extras.bookedVia,
    createdAt: extras.createdAt,
    guestName: board.customerName,
    timezone: board.timezone,
    totalCents: money.totalCents,
    balanceCents: money.balanceCents,
    refundDueCents: money.refundDueCents,
    clearingCents: money.clearingCents,
    dueDate: money.dueDate,
    holdExpiresAt: board.holdExpiresAt,
    flags: board.attention.filter((f) => allowedFlags.includes(f)),
    boats: nextBoats(extras, seesOwners),
    decisionOwner: owners.length === 1 ? owners[0] : null,
  };
}

/**
 * The boats still on the trip, as the Next rule and the emblems read them. No money in
 * them: a trip whose money isn't worked out yet still has its captain and its owner's answer.
 */
export function nextBoats(extras: TripNextExtras, seesOwners = true): TripBoatNextFacts[] {
  return extras.boats
    .filter((b) => b.removedAt === null)
    .map((b) => ({
      tripBoatId: b.tripBoatId,
      boatName: b.boatName,
      startsAt: b.startsAt,
      ownerName: ownerNameFor(b.ownerName, b.ownerIsHouse, seesOwners),
      ownerIsHouse: b.ownerIsHouse,
      ownerOk: b.ownerOk,
      hasCaptain: b.hasCaptain,
      captainClash: b.captainClash,
      ownerPayMissing: !b.ownerIsHouse && b.ownerPayCents === null,
      askedAt: b.askedAt,
      dueAt: b.dueAt,
      declinedAt: b.declinedAt,
      declineReason: b.declineReason,
      dateTakenAt: b.dateTakenAt,
    }));
}

/**
 * What the viewer may do on a trip, as the trip page's header checks it
 * (NextButton). Every row is one they may send on: the team's any, a
 * broker's their own.
 */
interface RowRights {
  /** Change the trip (its price, boats, times): the team any time, its broker until it's booked. */
  canChange: boolean;
  /** The owner's answer and the captain (trip:confirm): the team. */
  canConfirm: boolean;
  /** payment:refund: refunds and their review (super admins). */
  canRefund: boolean;
  /** The trip's Stripe pages (a dispute): admins. */
  seesStripe: boolean;
}

interface CellContext {
  /** The row's own page. */
  href: string;
  /** Build the trip: the composer, started from this lead. */
  newTripHref?: string;
  trip?: {
    id: string;
    ref: string;
    stage: TripStage;
    timezone: string;
    startsAt: Date | null;
    guestFirstName: string;
    /** How a Send reaches the guest. */
    guest: TripNextExtras["guest"];
    /** The policy's quote hold, for a nudge. */
    holdHours: number;
    rights: RowRights;
  };
}

const SENDS: Partial<Record<NextVerb, "quote" | "balance">> = {
  SEND_QUOTE: "quote",
  SEND_QUOTE_AGAIN: "quote",
  // The quote goes now and the owner is asked with it (PORTALS 7.2.2).
  ASK_AND_SEND: "quote",
  SEND_BALANCE_LINK: "balance",
};

/**
 * Verbs only some staff do, and whose they are: changing a booked trip, the
 * owner's answer, captains and Stripe's dispute page (the KOS team: only a
 * broker lacks them), refunds and their review (super admins). The sends are
 * anyone's who has the row.
 */
const LIMITED_VERBS: Partial<
  Record<NextVerb, { who: "Super admin" | "KOS team"; may: (r: RowRights) => boolean }>
> = {
  PRICE: { who: "KOS team", may: (r) => r.canChange },
  FIX_CLASH: { who: "KOS team", may: (r) => r.canChange },
  OFFER_ANOTHER_BOAT: { who: "KOS team", may: (r) => r.canChange },
  MOVE_OR_REFUND: { who: "KOS team", may: (r) => r.canChange },
  ANSWER_FOR_OWNER: { who: "KOS team", may: (r) => r.canConfirm },
  ASSIGN_CAPTAIN: { who: "KOS team", may: (r) => r.canConfirm },
  REFUND: { who: "Super admin", may: (r) => r.canRefund },
  REVIEW_REFUND: { who: "Super admin", may: (r) => r.canRefund },
  SEE_DISPUTE: { who: "KOS team", may: (r) => r.seesStripe },
};

/** "Refund $120" → "Super admin · refund $120". */
const whoseChip = (who: string, label: string): NextCell => ({
  kind: "chip",
  party: "us",
  label: `${who} · ${label.charAt(0).toLowerCase()}${label.slice(1)}`,
});

/**
 * The Next cell as the page draws it: which verbs open a dialog, which a
 * page. A verb the viewer can't do reads as whose it is instead (a super
 * admin's or the KOS team's job), where the trip page's header shows no button.
 */
export function nextCell(next: Next, c: CellContext): NextCell {
  switch (next.kind) {
    case "none":
      return { kind: "none" };
    case "ready":
      return { kind: "ready", label: next.label };
    case "wait":
      return { kind: "chip", party: next.party, label: next.label };
    case "do":
      break;
  }
  if (next.verb === "REPLY") return { kind: "link", label: next.label, href: `${c.href}?reply=1` };
  if (next.verb === "BUILD_TRIP")
    return { kind: "link", label: next.label, href: c.newTripHref ?? c.href };
  const t = c.trip;
  const limited = LIMITED_VERBS[next.verb];
  if (t && limited && !limited.may(t.rights)) return whoseChip(limited.who, next.label);
  // Offer another boat opens the trip page with Free boats for the same slot.
  if (next.boat && next.verb === "OFFER_ANOTHER_BOAT") {
    return { kind: "link", label: next.label, href: `${c.href}?offer=${next.boat.tripBoatId}` };
  }
  if (t && next.boat && next.verb === "ANSWER_FOR_OWNER") {
    const when = t.startsAt ? ` · ${dayLabel(t.startsAt, t.timezone)}` : "";
    return {
      kind: "answer",
      label: next.label,
      target: {
        tripId: t.id,
        tripBoatId: next.boat.tripBoatId,
        stage: t.stage,
        ownerLabel: next.boat.ownerName,
        fleet: next.boat.fleet,
        detail: `${t.ref} · ${next.boat.boatName}${when}`,
      },
    };
  }
  if (t && next.verb === "NUDGE" && (t.guest.email || t.guest.canText)) {
    return {
      kind: "nudge",
      label: next.label,
      action: {
        do: "nudge",
        label: next.label,
        tripId: t.id,
        guestFirstName: t.guestFirstName,
        email: t.guest.email,
        phone: t.guest.phone,
        canText: t.guest.canText,
        holdHours: t.holdHours,
      },
    };
  }
  // Sends go out at once, as the trip page's gold button does: email, and a text with consent.
  const send = SENDS[next.verb];
  if (t && send && (t.guest.email || t.guest.canText)) {
    return {
      kind: "send",
      send,
      label: next.label,
      tripId: t.id,
      email: t.guest.email !== null,
      sms: t.guest.canText,
    };
  }
  if (t && next.boat && next.verb === "ASSIGN_CAPTAIN") {
    return {
      kind: "captain",
      label: next.label,
      tripId: t.id,
      tripBoatId: next.boat.tripBoatId,
      boatName: next.boat.boatName,
    };
  }
  return { kind: "link", label: next.label, href: c.href };
}

/**
 * A lead's row. Its Build the trip opens the composer for a viewer who may
 * start one (`startsTrips`, trip:create); for anyone else it reads as the
 * KOS team's job, as a trip row's verbs do.
 */
export function leadRow(
  l: InquiryRow,
  next: Next,
  p: RowPaths,
  now: Date,
  o: { startsTrips: boolean } = { startsTrips: true }
): PipelineLeadRow {
  const href = `${p.leadsBase}/${l.id}`;
  const ask = leadAsk(l, now);
  const received = receivedWords(l.createdAt, now, TEAM_TIMEZONE);
  const closed = l.status === "CLOSED";
  return {
    key: `lead:${l.id}`,
    id: l.id,
    href,
    guestName: l.customerName,
    email: mailableEmail(l.customerEmail),
    phone: l.customerPhone,
    wants: ask.when,
    wantsDetail: ask.detail,
    source: BOOKING_SOURCE_LABELS[l.source],
    receivedDay: received.day,
    receivedTime: received.time,
    next:
      closed && next.kind === "none"
        ? { kind: "none", label: "Closed" }
        : next.kind === "do" && next.verb === "BUILD_TRIP" && !o.startsTrips
          ? whoseChip("KOS team", next.label)
          : nextCell(next, { href, newTripHref: `${p.tripsBase}/new?leadId=${l.id}` }),
    closed,
    assigned: l.staffUserId
      ? { userId: l.staffUserId, name: l.staffName?.trim() || "Staff", broker: false }
      : null,
    clientBroker: null,
  };
}

/** How a closed trip ended, in its Next cell. */
const CLOSED_WORDS: Partial<Record<BoardRow["stage"], string>> = {
  LOST: "Lost",
  CANCELLED: "Cancelled",
};

export function tripRow(
  t: {
    board: BoardRow;
    /** Null while the trip's money isn't worked out yet: Total, Paid and KOS keeps stay empty. */
    money: Pick<TripMoney, "totalCents" | "paidCents" | "status" | "overdue"> | null;
    extras: Pick<TripNextExtras, "bookedVia" | "guest">;
    /** Payment, captain, the owner's answer (tripEmblems); none when left out. */
    emblems?: RowEmblem[];
  },
  next: Next,
  p: RowPaths,
  kosKeepsCents: number | null,
  viewer: {
    userId: string;
    /** trip:edit: change any trip at any stage. */
    canEdit: boolean;
    canConfirm: boolean;
    canRefund: boolean;
    seesStripe: boolean;
    holdHours: number;
  }
): PipelineRow {
  const { board } = t;
  const href = `${p.tripsBase}/${board.tripId}`;
  const first = board.boats[0] ?? null;
  const more = board.boats.length - 1;
  const { money } = t;
  // A closed trip's Next says how it closed; with nothing paid, Paid and KOS keeps have nothing to say.
  const closed = CLOSED_WORDS[board.stage];
  const nothingPaid = closed !== undefined && money?.paidCents === 0;
  return {
    key: `trip:${board.tripId}`,
    kind: "trip",
    id: board.tripId,
    href,
    ref: board.tripRef,
    stage: board.stage,
    source: BOOKED_VIA_LABELS[t.extras.bookedVia],
    emblems: t.emblems ?? [],
    guestName: board.customerName,
    title: first ? (more > 0 ? `${first.name} + ${more} more` : first.name) : "No boat yet",
    detail: first ? compactWhen(first.startsAt, first.endsAt, board.timezone) : null,
    next:
      closed && next.kind === "none"
        ? { kind: "none", label: closed }
        : nextCell(next, {
            href,
            trip: {
              id: board.tripId,
              ref: board.tripRef,
              stage: board.stage,
              timezone: board.timezone,
              startsAt: first?.startsAt ?? null,
              guestFirstName: firstName(board.customerName),
              guest: t.extras.guest,
              holdHours: viewer.holdHours,
              rights: {
                canChange: mayChangeTrip(board.stage, {
                  canEdit: viewer.canEdit,
                  mine: board.staffUserId === viewer.userId,
                }),
                canConfirm: viewer.canConfirm,
                canRefund: viewer.canRefund,
                seesStripe: viewer.seesStripe,
              },
            },
          }),
    totalCents: money && (money.totalCents > 0 || money.paidCents > 0) ? money.totalCents : null,
    budget: false,
    paid: money && tripPaidState(board.stage, money),
    kosKeepsCents: nothingPaid ? null : kosKeepsCents,
    assigned: board.staffUserId
      ? { userId: board.staffUserId, name: board.staffName?.trim() || "Staff", broker: false }
      : null,
    clientBroker: null,
  };
}
