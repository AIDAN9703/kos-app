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
