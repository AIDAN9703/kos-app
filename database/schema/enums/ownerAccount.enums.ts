import { pgEnum } from "drizzle-orm/pg-core";

/** One person, or a company (an LLC, a charter business). */
export const ownerAccountKindEnum = pgEnum("OwnerAccountKind", ["INDIVIDUAL", "BUSINESS"]);

/** Owners see everything, money included; managers run boats, calendar and charters. */
export const ownerAccountRoleEnum = pgEnum("OwnerAccountRole", ["OWNER", "MANAGER"]);

/** How KOS pays an owner: direct deposit through Stripe, or Zelle. */
export const ownerPayoutMethodEnum = pgEnum("OwnerPayoutMethod", ["STRIPE", "ZELLE"]);
