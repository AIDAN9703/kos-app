import type { OwnerAnswerState } from "./domain/owner-ask";
import type { OwnerAnswerVia, OwnerDeclineReason, TripStage } from "@/shared/domain/values";

/**
 * One charter as its owner reads it (PORTALS 9.11): the answer link
 * (/o/[token]) and the owner portal's request cards and charter page. In the
 * portal, Owners and Managers see the guest's name, email and phone and the
 * price KOS charged (A2); the answer link, which works without signing in
 * and can be forwarded, shows the guest's first name only.
 */
export interface OwnerCharterView {
  tripBoatId: string;
  tripRef: string;
  stage: TripStage;
  boatId: string;
  boatName: string;
  boatImage: string | null;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  /** "Sat, Nov 28 · 11:00 AM–3:00 PM EST". */
  localWhen: string;
  guestCount: number;
  occasion: string | null;
  /** The pickup, else the boat's dock. */
  place: string | null;
  /** The KOS captain's first name, once one is on the boat. */
  captainFirstName: string | null;
  /**
   * The guest: the full name, email and phone (E.164) in the portal; the
   * first name only (email and phone null) on the answer link.
   */
  guest: { name: string; email: string | null; phone: string | null };
  /**
   * What KOS charges the guest for the whole trip, in the portal. Null on
   * the answer link, and before the trip has a price.
   */
  guestPriceCents: number | null;
  /**
   * What the owner earns: the Owner role only. Null for a manager, and always
   * null on the answer link, which anyone the email reached can open (4.3).
   */
  payCents: number | null;
  answer: {
    state: OwnerAnswerState;
    askedAt: Date | null;
    dueAt: Date | null;
    /** "Fri 2:15 PM EST", on the boat's clock. */
    answerBy: string | null;
    /** The last hour before the deadline: the card's deadline turns red. */
    dueSoon: boolean;
    answeredAt: Date | null;
    via: OwnerAnswerVia | null;
    /** Who recorded it: "Ana" for staff, the owner's own name in the portal; null for the link. */
    answeredBy: string | null;
    declineReason: OwnerDeclineReason | null;
  };
  /** When the guest booked it; null until they have. */
  bookedAt: Date | null;
  /** Each time its hours changed, oldest first: read for the charter's own page only. */
  moves: { at: Date; startsAt: Date; endsAt: Date }[];
  /** The trip closed, the boat left it, or it started: nothing to answer. */
  closed: boolean;
  /** The owner account already agreed to texts. */
  textsOn: boolean;
}

/** The reason chips, with whether "Block these dates" starts ticked (9.11). */
export interface DeclineChoice {
  value: OwnerDeclineReason;
  label: string;
  blocksByDefault: boolean;
}
