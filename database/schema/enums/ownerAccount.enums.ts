import { pgEnum } from "drizzle-orm/pg-core";

/** One person, or a company (an LLC, a charter business). */
export const ownerAccountKindEnum = pgEnum("OwnerAccountKind", ["INDIVIDUAL", "BUSINESS"]);

/** Owners see everything, money included; managers run boats, calendar and charters. */
export const ownerAccountRoleEnum = pgEnum("OwnerAccountRole", ["OWNER", "MANAGER"]);

/**
 * How KOS pays an owner: direct deposit through Stripe, or Zelle.
 * OUTSIDE_APP is for payout history only (paid before the app tracked
 * payouts), never an owner's chosen method.
 */
export const ownerPayoutMethodEnum = pgEnum("OwnerPayoutMethod", ["STRIPE", "ZELLE", "OUTSIDE_APP"]);

/**
 * A direct deposit row is PENDING while KOS asks Stripe for the transfer,
 * HELD once the money sits in the owner's Stripe account, and PAID when it's
 * released to their bank after the trip (REVERSED if the charter was
 * cancelled first). A Zelle or paid-outside-the-app row is recorded as PAID.
 */
export const ownerPayoutStatusEnum = pgEnum("OwnerPayoutStatus", ["PENDING", "PAID", "FAILED", "HELD", "REVERSED"]);
