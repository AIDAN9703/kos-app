import type { OwnerPayouts as OwnerPayoutsOfAccount } from "@/features/owner-payouts/payout.types";

/** Who a boat belongs to and who KOS pays. Shown on screen as an "Owner". */

export type OwnerAccountKind = "INDIVIDUAL" | "BUSINESS";
export type OwnerAccountRole = "OWNER" | "MANAGER";
export type OwnerPayoutMethod = "STRIPE" | "ZELLE";

/** A person's place in one owner account. */
export interface OwnerMembership {
  accountId: string;
  accountName: string;
  role: OwnerAccountRole;
  /** KOS fleet, KOS's own account: it has no owner portal. */
  isHouse: boolean;
}

/** For pickers: the house account first, then A to Z. */
export interface OwnerAccountOption {
  id: string;
  name: string;
  isHouse: boolean;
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
  /** Agreed to texts (PORTALS 7.3): asks go by text too while set and not opted out. */
  smsConsentAt: Date | null;
  /** They texted STOP; cleared when they text START. */
  smsOptedOutAt: Date | null;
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
  /** Whoever is signed in has the invited email (false signed out). */
  forViewer: boolean;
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
  /** Mark sent, Void and their Zelle: a super admin's (payout:manage). */
  canManage: boolean;
}
