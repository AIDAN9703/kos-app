import type { OwnerPayouts as OwnerPayoutsOfAccount } from "@/features/owner-payouts/payout.types";

/** Who a boat belongs to and who KOS pays. Shown on screen as an "Owner". */

export type OwnerAccountKind = "INDIVIDUAL" | "BUSINESS";
export type OwnerAccountRole = "OWNER" | "MANAGER";
export type OwnerPayoutMethod = "STRIPE" | "ZELLE";
export type OwnerPayoutStatus = "PENDING" | "PAID" | "FAILED" | "HELD" | "REVERSED";

/** A person's place in one owner account. */
export interface OwnerMembership {
  accountId: string;
  accountName: string;
  role: OwnerAccountRole;
  /** KOS Yachts' own account: it has no owner portal. */
  isHouse: boolean;
}

/** For pickers: the house account first, then A to Z. */
export interface OwnerAccountOption {
  id: string;
  name: string;
  isHouse: boolean;
}

/** Not invited yet, invited, or someone has joined. */
export type OwnerAccountStatus = "ACTIVE" | "INVITED" | "NOT_INVITED";

export interface OwnerAccountRow {
  id: string;
  name: string;
  kind: OwnerAccountKind;
  isHouse: boolean;
  boatCount: number;
  memberCount: number;
  status: OwnerAccountStatus;
}

export interface OwnerAccountMember {
  /** The membership row. */
  id: string;
  userId: string;
  name: string;
  email: string;
  role: OwnerAccountRole;
  since: Date;
}

export interface OwnerAccountInvite {
  id: string;
  email: string;
  role: OwnerAccountRole;
  sentAt: Date;
  expiresAt: Date;
}

export interface OwnerAccountBoat {
  id: string;
  name: string;
  active: boolean;
  managedBy: "KOS" | "OWNER";
  listingStatus: "DRAFT" | "IN_REVIEW" | "CHANGES_REQUESTED" | "APPROVED";
  mainImage: string | null;
}

/** A boat in the "move boats here" picker, with the owner it has now. */
export interface MovableBoat {
  id: string;
  name: string;
  ownerAccountId: string;
  ownerName: string;
}

/** How an owner gets paid: direct deposit through Stripe, or Zelle. */
export interface OwnerPayoutSetup {
  /** What they chose; null until they choose. */
  payoutMethod: OwnerPayoutMethod | null;
  zelleContact: string | null;
  /** They've started direct deposit setup with Stripe. */
  stripeStarted: boolean;
  /** Stripe has everything it needs; KOS can send payouts. */
  stripeReady: boolean;
  stripeBankLast4: string | null;
}

export interface OwnerAccountDetail extends OwnerPayoutSetup {
  id: string;
  name: string;
  kind: OwnerAccountKind;
  isHouse: boolean;
  contactEmail: string | null;
  contactPhone: string | null;
  adminNotes: string | null;
  createdAt: Date;
  boats: OwnerAccountBoat[];
  members: OwnerAccountMember[];
  invites: OwnerAccountInvite[];
}

/** The people side of an account, for the owner portal's Team tab. */
export interface OwnerTeam {
  members: OwnerAccountMember[];
  invites: OwnerAccountInvite[];
}

/** What the invite page shows before anyone has signed in. */
export interface OwnerInvitePreview {
  accountName: string;
  invitedBy: string | null;
  role: OwnerAccountRole;
  /** "j•••@gmail.com": enough to know which login to use. */
  maskedEmail: string;
  state: "OPEN" | "ACCEPTED" | "EXPIRED";
}

/** What a payout line or history row was for: the trip, the boat and the day. */
export interface TripBoatRef {
  tripId: string;
  tripRef: string;
  boatName: string;
  startsAt: Date;
  timezone: string;
}

/**
 * An owner's payouts for its admin page: the lines still in play, the
 * history, and what each trip boat in them is.
 */
export interface AdminOwnerPayouts extends OwnerPayoutsOfAccount {
  tripBoats: Record<string, TripBoatRef>;
  /** Trips not over yet that nothing holds: owner pay not yet in their bank, and what's held for it. */
  upcomingUnpaidCents: number;
  upcomingHeldCents: number;
}

// ── Legacy ──────────────────────────────────────────────────────────────────
// The old payout code's shapes (owner-payouts.service.ts and
// owner-payouts.data.ts here), keyed by booking. Wave 4 deletes them with it.

/** Legacy: a charter's owner payout. */
export interface PayoutLine {
  bookingId: string;
  boatName: string;
  startsAt: Date;
  endsAt: Date | null;
  timezone: string | null;
  currency: string;
  owedCents: number;
  paidCents: number;
  /** In the owner's Stripe account, released to their bank after the trip. */
  heldCents: number;
  /** Stripe transfers still waiting on Stripe. */
  pendingCents: number;
  /** The trip is over, so it can be paid. */
  payable: boolean;
  /**
   * The daily run pays it: the owner is on direct deposit and the trip ended
   * after they set it up. Otherwise the team pays it (Zelle) and records it.
   */
  autoPaid: boolean;
}

/** Legacy: one payout row. */
export interface PayoutRecord {
  id: string;
  bookingId: string;
  boatName: string;
  tripDate: Date | null;
  amountCents: number;
  /** Pulled back from the owner's Stripe account. */
  reversedCents: number;
  currency: string;
  /** OUTSIDE_APP: paid before the app tracked payouts (migration 0083). */
  method: OwnerPayoutMethod | "OUTSIDE_APP";
  status: OwnerPayoutStatus;
  reference: string | null;
  failureReason: string | null;
  paidAt: Date | null;
  createdAt: Date;
}

/** Legacy: an owner's payouts. */
export interface OwnerPayouts {
  /** Trips over, not fully paid. */
  due: PayoutLine[];
  /** Booked trips still ahead, with a payout recorded. */
  upcoming: PayoutLine[];
  history: PayoutRecord[];
}
