import { sql } from "drizzle-orm";
import { boolean, index, pgTable, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import {
  ownerAccountKindEnum,
  ownerAccountRoleEnum,
  ownerPayoutMethodEnum,
} from "@/database/schema/enums";
import { users } from "./users.table";

/**
 * An owner: who a boat belongs to and who KOS pays. One person ("Jane
 * Smith") or a business. It isn't a login; people's logins join it as
 * members. KOS creates it (an admin, or the List your boat flow), and it can
 * exist before anyone has signed in to claim it. The house account (KOS
 * fleet) holds KOS's own boats, and boats whose real owner isn't set up yet.
 *
 * Payouts go by direct deposit (a Stripe Connect Express account the owner
 * sets up on Stripe's site, so KOS never sees bank details) or by Zelle. A
 * Zelle or bank is only paid once a super admin has approved it as it stands
 * (the approved_* columns, B39): a new or changed one waits.
 */
export const ownerAccounts = pgTable(
  "owner_account",
  {
    id: uuid("id").defaultRandom().notNull().primaryKey(),
    name: text("name").notNull(),
    kind: ownerAccountKindEnum("kind").default("INDIVIDUAL").notNull(),
    /**
     * KOS fleet, the one house account. A trip's figures read it (a house boat's owner pay
     * counts as 0) and nothing in the app changes it: a writer that does must stamp
     * trip.figures_stale_at on the owner's trips in the same transaction, as
     * markFiguresStaleForBoat does for a boat.
     */
    isHouse: boolean("is_house").default(false).notNull(),
    /** Who KOS talks to about these boats; prefills the first invite. */
    contactEmail: text("contact_email"),
    contactPhone: text("contact_phone"),
    /** When they agreed to texts (owners must; rule 14.1 covers guests only). 0091. */
    smsConsentAt: timestamp("sms_consent_at", { mode: "date", withTimezone: true }),
    /** When they texted STOP. 0091. */
    smsOptedOutAt: timestamp("sms_opted_out_at", { mode: "date", withTimezone: true }),
    /** How they'd like to be paid. */
    payoutMethod: ownerPayoutMethodEnum("payout_method"),
    /** The email or phone their Zelle uses. */
    zelleContact: text("zelle_contact"),
    /** Their Stripe Connect Express account (acct_…). */
    stripeAccountId: text("stripe_account_id").unique(),
    /** Stripe has what it needs to pay them (synced from Stripe). */
    stripePayoutsEnabled: boolean("stripe_payouts_enabled").default(false).notNull(),
    /** Last four digits of the bank Stripe pays, for showing which one. */
    stripeBankLast4: text("stripe_bank_last4"),
    /**
     * When they last switched to direct deposit. The daily run only sends
     * KOS's money for charters that ended after this; earlier ones were paid
     * some other way, or are the team's to settle.
     */
    directDepositSince: timestamp("direct_deposit_since", { mode: "date", withTimezone: true }),
    /** What a super admin approved last (0099): the Zelle, Stripe account and bank as they stood then. */
    approvedZelleContact: text("approved_zelle_contact"),
    approvedStripeAccountId: text("approved_stripe_account_id"),
    approvedBankLast4: text("approved_bank_last4"),
    payoutApprovedAt: timestamp("payout_approved_at", { mode: "date", withTimezone: true }),
    payoutApprovedByUserId: uuid("payout_approved_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** Internal, admins only. */
    adminNotes: text("admin_notes"),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("owner_account_one_house_idx").on(table.isHouse).where(sql`${table.isHouse}`),
  ]
);

/** A person's place in an owner account. */
export const ownerAccountMembers = pgTable(
  "owner_account_member",
  {
    id: uuid("id").defaultRandom().notNull().primaryKey(),
    ownerAccountId: uuid("owner_account_id")
      .notNull()
      .references(() => ownerAccounts.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: ownerAccountRoleEnum("role").notNull(),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("owner_account_member_unique").on(table.ownerAccountId, table.userId),
    index("owner_account_member_user_idx").on(table.userId),
  ]
);

/**
 * An emailed invitation to join an owner account. The link carries a random
 * token; only its hash is stored. Accepting needs a login with the invited
 * email.
 */
export const ownerAccountInvites = pgTable(
  "owner_account_invite",
  {
    id: uuid("id").defaultRandom().notNull().primaryKey(),
    ownerAccountId: uuid("owner_account_id")
      .notNull()
      .references(() => ownerAccounts.id, { onDelete: "cascade" }),
    /** Lowercased. */
    email: text("email").notNull(),
    role: ownerAccountRoleEnum("role").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    invitedByUserId: uuid("invited_by_user_id").references(() => users.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { mode: "date", withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { mode: "date", withTimezone: true }),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("owner_account_invite_account_idx").on(table.ownerAccountId),
    // One open invite per email per account; inviting again replaces it.
    uniqueIndex("owner_account_invite_open_idx")
      .on(table.ownerAccountId, table.email)
      .where(sql`${table.acceptedAt} IS NULL`),
  ]
);
