import {
  pgTable,
  integer,
  jsonb,
  text,
  uuid,
  timestamp,
  check,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { offers } from "./offers.table";
import { users } from "./users.table";

/** Everything of the welcome email the team writes, as a campaign's columns hold it. */
export interface WelcomeEmailWords {
  subject: string;
  previewText: string;
  heading: string;
  body: string;
  imageUrl: string | null;
  buttonLabel: string | null;
  buttonUrl: string | null;
}

/** How KOS sounds, for Idea Studio, as the team wrote it. */
export interface BrandVoiceWords {
  voice: string;
  avoid: string;
  samples: string[];
  hashtags: string[];
}

/**
 * Global app settings — a single-row table (id is always 1; 0086 makes sure it exists).
 *
 * Holds business configuration that admins can change at runtime without a
 * deploy. Rates are stored as integer basis points (350 bps = 3.50%) to avoid
 * floating-point drift. Each trip snapshots the policy numbers it was priced
 * with (service_fee_bps, deposit_bps, balance_due_days), so changing a setting
 * only affects FUTURE trips — historical records are never recalculated.
 *
 * Per-entity config (boat rates, cleaning fee, markup) stays on the entity
 * tables; secrets stay in env vars.
 */
export const appSettings = pgTable(
  "app_setting",
  {
    id: integer("id").primaryKey().default(1),
    /** The service fee (rule 4.2), in basis points (399 = 3.99%): on the charter, cleaning, add-on and other lines, after any discount (FEE_BASE_KINDS). */
    serviceFeeBps: integer("service_fee_bps").default(399).notNull(),
    /** The deposit, as a share of the trip total (5000 = 50%). */
    depositBps: integer("deposit_bps").default(5000).notNull(),
    /** The balance is due this many days before the trip. */
    balanceDueDays: integer("balance_due_days").default(7).notNull(),
    /** How long a sent quote holds the boat's dates. */
    quoteHoldHours: integer("quote_hold_hours").default(48).notNull(),
    /** The balance reminder goes out this many days before it's due. */
    balanceReminderDays: integer("balance_reminder_days").default(3).notNull(),
    /** Staff are alerted when a trip starting within this many hours isn't confirmed yet. */
    notConfirmedAlertHours: integer("not_confirmed_alert_hours").default(48).notNull(),
    /** Guest prices are rounded up to a multiple of this (500 = $5). */
    priceRoundingCents: integer("price_rounding_cents").default(500).notNull(),
    /** How long an owner has to answer an ask, in hours (PORTALS 7.4, Luke's knob). */
    ownerAnswerHours: integer("owner_answer_hours").default(24).notNull(),
    /** The company's postal address, printed in every marketing email (US law requires one). */
    mailingAddress: text("mailing_address"),
    /** When the welcome email was switched on; null while it's off. Only people who sign up after it get one. */
    welcomeEmailOnAt: timestamp("welcome_email_on_at", { mode: "date", withTimezone: true }),
    /** The code the welcome email shows, if any. */
    welcomeOfferId: uuid("welcome_offer_id").references(() => offers.id, { onDelete: "restrict" }),
    /** The welcome email's words, once the team has changed them; null: the ones in the code (WELCOME_WORDS). */
    welcomeEmailWords: jsonb("welcome_email_words").$type<WelcomeEmailWords>(),
    /** The brand voice, once the team has written one; null: the one in the code (DEFAULT_VOICE). */
    brandVoice: jsonb("brand_voice").$type<BrandVoiceWords>(),
    updatedBy: uuid("updated_by").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check("app_setting_singleton", sql`${table.id} = 1`),
    check("app_setting_service_fee_range", sql`${table.serviceFeeBps} BETWEEN 0 AND 2000`),
    check("app_setting_deposit_range", sql`${table.depositBps} BETWEEN 0 AND 10000`),
    check("app_setting_balance_due_days_range", sql`${table.balanceDueDays} BETWEEN 0 AND 60`),
    check("app_setting_quote_hold_range", sql`${table.quoteHoldHours} BETWEEN 1 AND 336`),
    check("app_setting_balance_reminder_range", sql`${table.balanceReminderDays} BETWEEN 0 AND 30`),
    check("app_setting_not_confirmed_alert_range", sql`${table.notConfirmedAlertHours} BETWEEN 1 AND 336`),
    check("app_setting_price_rounding_range", sql`${table.priceRoundingCents} BETWEEN 1 AND 10000`),
    check("app_setting_owner_answer_hours_range", sql`${table.ownerAnswerHours} BETWEEN 2 AND 72`),
  ]
);
