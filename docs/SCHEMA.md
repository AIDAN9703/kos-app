# KOS Yachts schema and data migration

_Status: **Built (rebuild complete on branch dev, 2026-10-23)**. 0084–0107 are
applied to the Neon `dev` branch and, since the switch-over night (2026-12-22, section
13), to prod. 0108 (the offers), 0109 (campaigns) and 0110 (social posts) are on
both since 2026-12-23. 0111 (the welcome email's words), 0112 (offers by text), 0113
(Idea Studio) and 0114 (regions as rows) are on `dev` since 2026-12-24 and 25, and on
prod since 2026-12-30.
It goes with `docs/ARCHITECTURE.md` (the code) and follows `docs/DATA-MODEL.md` (the
records) and `docs/BUSINESS-RULES.md`. This file is exact: column names, types,
constraints, the migration files, and the old-to-new mapping. When it and the code
disagree, fix one of them in the same commit. Wave 4 brought sections 8, 10 and 11 up to
date with what 0087 and the scripts do._

**Contents**
1. Conventions
2. Value lists (`shared/domain/values.ts`)
3. New tables
4. The `busy_time` constraint
5. Existing tables
6. Migration files and drizzle-kit rules
7. Custom DDL
8. Data migration (0087)
9. Verification (inside 0087)
10. The report and edge cases
11. Fixtures and rehearsal
12. Dropping the old (0088)
13. Running it on prod

---

## 1. Conventions

```ts
// database/schema/columns.ts
import { sql, type SQL } from "drizzle-orm";
import { bigint, timestamp, uuid, type AnyPgColumn } from "drizzle-orm/pg-core";
export const pk = () => uuid("id").defaultRandom().primaryKey();
export const ts = (name: string) => timestamp(name, { mode: "date", withTimezone: true });
export const cents = (name: string) => bigint(name, { mode: "number" });            // integer cents, always
export const createdAt = () => ts("created_at").defaultNow().notNull();
export const updatedAt = () => ts("updated_at").defaultNow().notNull();
/** CHECK (col IN ('A','B')). A NULL passes, so it works for nullable columns too. */
export const oneOf = (column: AnyPgColumn, values: readonly string[]): SQL =>
  sql`${column} IN (${sql.raw(values.map((v) => `'${v}'`).join(", "))})`;
```

- **Money.** Integer cents in `bigint` (`mode: "number"`), the same type today's cents
  columns use. Rates of pay are integer basis points (`_bps`). `markup_percent` stays a
  whole percent. SQL `sum()` comes back as a string, so read it with `.mapWith(Number)`.
- **New value lists.** A `text` column typed with `{ enum: X }` plus a `check()` named
  `<table>_<column>_valid` built with `oneOf`. The lists live once, in
  `shared/domain/values.ts`. **No new pg enums.**
- **Kept pg enums.** `PreferredTimeOfDay`, `ContactMethod`, `InboundEmailParseStatus`
  and `OwnerPayoutMethod` (on `owner_account`; 0102 drops its `OUTSIDE_APP`) are kept and
  reused as they are.
- **Ids and times.** Ids are `uuid` with `defaultRandom()`. Times are
  `timestamptz` read as `Date`. Calendar dates are `date` read as strings ("YYYY-MM-DD").
- **Postgres schemas.** Everything is in `public` except marketing's own tables, which
  are in `marketing` (`database/schema/marketing.schema.ts`, since 0108): `marketing.offer`,
  `marketing.offer_guest`, `marketing.social_post`, and since 0113 `marketing.social_post_share` and
  `marketing.idea`. It stays exported from `database/schema/index.ts` (without
  that drizzle-kit writes no `CREATE SCHEMA`), and is listed in `schemaFilter`
  (`drizzle.config.ts`) and `SCHEMAS` (`schema-sync.ts`).
- **Files.** One table per `database/schema/tables/<camelName>.table.ts`, as today.
  There are no Drizzle relations: every read is a join written out, never `with:`.
- **Names.** Constraint and index names are written out (`<table>_<what>_idx`,
  `<table>_<what>`). Index names are global to the schema, so legacy ones get the
  `legacy_` prefix (§7.1).

**Words.** Each has one meaning and one home in the code. A screen or a report that needs
one uses it, and never works out its own.

| Word | Means | Home |
|---|---|---|
| **Booked** | The trip's stage is Reserved, Confirmed or Completed | `BOOKED_STAGES` (`shared/domain/values.ts`) |
| **Booked on** | When the trip last became booked. Reopening clears it. | `trip.booked_at` |
| **Booked value** | The trip total of a booked trip | `tripEconomics(...).grossCents` |
| **Money stages** | Booked, or Cancelled for what was kept: the trips a report or a statement counts | `MONEY_STAGES` |
| **First start, last end** | Over the boats still on the trip. The schedule's dates: due dates, alerts, lists. | `tripSpan` (`shared/domain/trip-dates.ts`); `firstStartSql`, `lastEndSql` |
| **Sails** | The first start of the boats still on the trip, else of any boat. The date a report files a trip under. | `sailsAt`; `sailsAtSql` |
| **Month** | "YYYY-MM". A trip's month is on its region's calendar; a cash moment's is on the team's. | `localMonth(at, timezone)`, with `TEAM_TIMEZONE` for cash (`shared/domain/local-time.ts`) |
| **Paid on** | A day on the team's calendar. One staff picked is stored at midday UTC, or for a payment recorded by hand at noon on the team's clock, so it still reads as that day. A Stripe payment keeps its real moment. | `middayUtc`; `atLocalMinutes` with `TEAM_TIMEZONE` |

---

## 2. Value lists

This is `shared/domain/values.ts`, word for word (W0 wrote it from here; later waves added
lists). It has no imports, so the browser can load it.

```ts
export const TRIP_STAGES = ["REQUESTED", "QUOTED", "RESERVED", "CONFIRMED", "COMPLETED", "LOST", "CANCELLED"] as const;
// Typed as ARCHITECTURE 11.1 declares them, so `BOOKED_STAGES.includes(stage)` takes any TripStage.
export const OPEN_STAGES: readonly TripStage[] = ["REQUESTED", "QUOTED", "RESERVED", "CONFIRMED"];
export const BOOKED_STAGES: readonly TripStage[] = ["RESERVED", "CONFIRMED", "COMPLETED"];             // rule 6.8
// Stages that can carry money into a report or statement: booked, or cancelled for what was kept (15.3).
export const MONEY_STAGES: readonly TripStage[] = [...BOOKED_STAGES, "CANCELLED"];
export const DATE_HOLDING_STAGES: readonly TripStage[] = ["QUOTED", "RESERVED", "CONFIRMED"];
export const PAYABLE_STAGES: readonly TripStage[] = ["QUOTED", "RESERVED", "CONFIRMED", "COMPLETED"]; // a guest can pay (4.1)
export const BOOKED_VIA = ["INSTANT_BOOK", "REQUEST", "STAFF"] as const;
// Where the business came from (Luke's list). Contact methods (text, email, walk-in) all count as DIRECT.
// The order is also the sources chart's fixed order.
export const BOOKING_SOURCES = ["DIRECT", "REFERRAL", "BROKER", "WEBSITE", "GOOGLE", "PHONE", "INSTAGRAM",
  "BOATSETTER", "GETMYBOAT", "BACH", "OTHER"] as const;
// The guest pays the platform, so KOS adds no service fee.
const MARKETPLACE_SOURCES = ["BOATSETTER", "GETMYBOAT", "BACH"] as const;
export const isMarketplace = (s: BookingSource): boolean => (MARKETPLACE_SOURCES as readonly BookingSource[]).includes(s);
// The old channels 0107 folded into DIRECT. Events and links from before it still name them.
export const FOLDED_CHANNELS = ["TEXT", "EMAIL", "WHATSAPP", "WALK_IN"] as const;
// CONTACT: the contact page's form, removed 2026-11. Kept for the leads it made.
export const WEBSITE_FORMS = ["HOME", "CONTACT", "TERM_CHARTER", "BOAT_PAGE"] as const;
export const LOST_REASONS = ["PRICE", "WENT_ELSEWHERE", "DATE_NOT_AVAILABLE", "NO_ANSWER", "OTHER"] as const;   // rule 6.7
export const CANCEL_REASONS = ["GUEST", "WEATHER", "BOAT", "KOS", "OTHER"] as const;                           // rule 6.7

export const INQUIRY_STATUSES = ["NEW", "REPLIED", "CONVERTED", "CLOSED"] as const;
export const INQUIRY_CLOSE_REASONS = ["NO_ANSWER", "NOT_A_FIT", "DATE_NOT_AVAILABLE", "PRICE", "WENT_ELSEWHERE",
  "SPAM", "DUPLICATE", "OTHER"] as const;
export const TIMES_OF_DAY = ["MORNING", "AFTERNOON", "EVENING", "FLEXIBLE"] as const;       // = pg enum PreferredTimeOfDay
export const CONTACT_METHODS = ["EMAIL", "PHONE", "SMS", "IN_PERSON", "OTHER"] as const;   // = pg enum ContactMethod

export const LINE_KINDS = ["CHARTER", "CLEANING", "ADD_ON", "SERVICE_FEE", "DISCOUNT", "REFUND_CREDIT", "TAX", "OTHER"] as const;
export const CREDIT_LINE_KINDS = ["DISCOUNT", "REFUND_CREDIT"] as const;                   // amount ≤ 0
export const FEE_BASE_KINDS = ["CHARTER", "CLEANING", "ADD_ON", "OTHER", "DISCOUNT"] as const;
export const TRIP_COST_KINDS = ["FUEL", "DOCKAGE", "CREW", "OTHER"] as const;

export const BUSY_KINDS = ["QUOTE_HOLD", "CHECKOUT_HOLD", "PAYMENT_CLEARING", "TRIP", "OWNER_USE", "MAINTENANCE", "WEATHER", "BLOCK"] as const;
export const TRIP_BUSY_KINDS = ["QUOTE_HOLD", "CHECKOUT_HOLD", "PAYMENT_CLEARING", "TRIP"] as const;
export const HOLD_KINDS = ["QUOTE_HOLD", "CHECKOUT_HOLD"] as const;
export const BLOCK_KINDS = ["OWNER_USE", "MAINTENANCE", "WEATHER", "BLOCK"] as const;

export const PAYMENT_METHODS = ["CARD", "BANK_DEBIT", "BNPL", "ZELLE", "CASH", "CHECK", "WIRE", "MARKETPLACE", "OTHER"] as const;
export const STRIPE_PAYMENT_METHODS = ["CARD", "BANK_DEBIT", "BNPL"] as const;
export const MANUAL_PAYMENT_METHODS = ["ZELLE", "CASH", "CHECK", "WIRE", "MARKETPLACE", "OTHER"] as const;
export const PAYMENT_STATES = ["PENDING", "PROCESSING", "SUCCEEDED", "FAILED", "CANCELLED"] as const;
export const CHECKOUT_OPTIONS = ["DEPOSIT", "FULL", "BALANCE"] as const;
export const PAYMENT_STATUSES = ["UNPAID", "PARTLY_PAID", "DEPOSIT_PAID", "PAID", "OVERPAID", "PARTLY_REFUNDED", "REFUNDED"] as const;
export const REFUND_KINDS = ["REFUND", "CORRECTION"] as const;
export const REFUND_STATUSES = ["PENDING", "SUCCEEDED", "FAILED", "CANCELLED"] as const;
export const REFUND_REASONS = ["CANCELLATION", "GOODWILL", "PRICE_CHANGE", "DUPLICATE", "MISTAKE", "OTHER"] as const;
export const DISPUTE_STATUSES = ["OPEN", "WON", "LOST"] as const;
export const PAYOUT_METHODS = ["STRIPE", "ZELLE", "OUTSIDE_APP"] as const;
export const PAYOUT_STATUSES = ["PENDING", "HELD", "PAID", "FAILED", "REVERSED"] as const;
export const RATE_UNITS = ["HOUR", "DAY", "WEEK"] as const;
export const ACTOR_KINDS = ["STAFF", "GUEST", "OWNER", "STRIPE", "CRON", "SYSTEM"] as const;
export const MESSAGE_CHANNELS = ["EMAIL", "SMS"] as const;
export const MESSAGE_STATUSES = ["SENDING", "SENT", "SKIPPED", "FAILED"] as const;
export const CHAT_SENDERS = ["GUEST", "TEAM", "UPDATE"] as const;                          // chat_message.sender
export const COMMISSION_ROLES = ["BROUGHT"] as const;
export const COMMISSION_STATUSES = ["OWED", "PAID", "CANCELLED"] as const;
export const COMMISSION_PAID_VIAS = ["ZELLE", "PAYROLL"] as const;                         // commission.paid_via
export const COMMISSION_BASES = ["TRIP_PRICE", "KOS_KEEPS"] as const;                       // commission.basis: what the rate is a share of
export const COMPANY_ENTRY_KINDS = ["INCOME", "EXPENSE"] as const;                     // company_entry.kind
// What staff pick from. OTHER is in both, which is why kind is its own column.
export const COMPANY_CATEGORIES = {
  INCOME: ["YACHT_MANAGEMENT", "MERCHANDISE", "OTHER"],
  EXPENSE: ["PAYROLL", "RENT", "SOFTWARE", "MARKETING", "INSURANCE", "PROFESSIONAL", "OTHER"],
} as const;
// Who may use an offer (offer.open_to). PICKED: the customers in offer_guest.
export const OFFER_OPEN_TO = ["ANYONE", "FIRST_BOOKING", "PICKED"] as const;
// Where a planned social post goes (social_post.channels).
export const SOCIAL_CHANNELS = ["INSTAGRAM", "FACEBOOK", "TIKTOK", "YOUTUBE"] as const;
export const POST_FORMATS = ["PHOTO", "CAROUSEL", "REEL"] as const;                       // social_post.format
export const SOCIAL_SHARE_STATUSES = ["SENDING", "SCHEDULED", "NEEDS_APPROVAL", "PUBLISHED", "FAILED", "UNKNOWN"] as const; // UNKNOWN: Buffer never said
export const AI_FEATURES = ["STUDIO", "AGENT"] as const;                                   // ai_use.feature
export const AI_OUTCOMES = ["STARTED", "OK", "REFUSED", "CUT_OFF", "UNUSABLE", "TIMED_OUT", "BUSY", "FAILED"] as const; // ai_use.outcome
// The owner's answer (PORTALS 7, 12.1).
export const OWNER_ANSWER_VIAS = ["LINK", "PORTAL", "PHONE", "TEXT", "AUTO"] as const;      // AUTO: an older yes, never written now
export const STAFF_ANSWER_VIAS = ["PHONE", "TEXT"] as const;                                // staff answering for the owner
export const OWNER_DECLINE_REASONS = ["BOOKED_ELSEWHERE", "OWNER_USE", "MAINTENANCE", "PRICE", "OTHER"] as const;

// One type per list, named in the singular: TripStage, BookingSource, LineKind, BusyKind, PaymentState, …
/**
 * A row of the region table, by its id ("miami", "dominican-republic"). Staff add regions in
 * Settings > Regions, so there is no fixed list: read them with getRegionChoices, and never key a
 * record by region.
 */
export type RegionId = string;
export type TripStage = (typeof TRIP_STAGES)[number];
export type BookedVia = (typeof BOOKED_VIA)[number];
export type BookingSource = (typeof BOOKING_SOURCES)[number];
export type FoldedChannel = (typeof FOLDED_CHANNELS)[number];
export type WebsiteForm = (typeof WEBSITE_FORMS)[number];
export type LostReason = (typeof LOST_REASONS)[number];
export type CancelReason = (typeof CANCEL_REASONS)[number];
export type InquiryStatus = (typeof INQUIRY_STATUSES)[number];
export type InquiryCloseReason = (typeof INQUIRY_CLOSE_REASONS)[number];
export type PreferredTimeOfDay = (typeof TIMES_OF_DAY)[number];
export type ContactMethod = (typeof CONTACT_METHODS)[number];
export type LineKind = (typeof LINE_KINDS)[number];
export type TripCostKind = (typeof TRIP_COST_KINDS)[number];
export type BusyKind = (typeof BUSY_KINDS)[number];
export type TripBusyKind = (typeof TRIP_BUSY_KINDS)[number];
export type BlockKind = (typeof BLOCK_KINDS)[number];
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export type ManualPaymentMethod = (typeof MANUAL_PAYMENT_METHODS)[number];
export type PaymentState = (typeof PAYMENT_STATES)[number];
export type CheckoutOption = (typeof CHECKOUT_OPTIONS)[number];
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];   // worked out by paymentStatus; trip_figures keeps the last result
export type RefundKind = (typeof REFUND_KINDS)[number];
export type RefundStatus = (typeof REFUND_STATUSES)[number];
export type RefundReason = (typeof REFUND_REASONS)[number];
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];
export type PayoutMethod = (typeof PAYOUT_METHODS)[number];
export type PayoutStatus = (typeof PAYOUT_STATUSES)[number];
export type RateUnit = (typeof RATE_UNITS)[number];
export type ActorKind = (typeof ACTOR_KINDS)[number];
export type MessageChannel = (typeof MESSAGE_CHANNELS)[number];
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];
export type ChatSender = (typeof CHAT_SENDERS)[number];
export type CommissionStatus = (typeof COMMISSION_STATUSES)[number];
export type CommissionPaidVia = (typeof COMMISSION_PAID_VIAS)[number];
export type CommissionBasis = (typeof COMMISSION_BASES)[number];
export type CompanyEntryKind = (typeof COMPANY_ENTRY_KINDS)[number];
export type CompanyCategory = (typeof COMPANY_CATEGORIES)[CompanyEntryKind][number];
export type OfferOpenTo = (typeof OFFER_OPEN_TO)[number];
export type SocialChannel = (typeof SOCIAL_CHANNELS)[number];
export type PostFormat = (typeof POST_FORMATS)[number];
export type SocialShareStatus = (typeof SOCIAL_SHARE_STATUSES)[number];
export type AiFeature = (typeof AI_FEATURES)[number];
export type AiOutcome = (typeof AI_OUTCOMES)[number];
export type OwnerAnswerVia = (typeof OWNER_ANSWER_VIAS)[number];
export type StaffAnswerVia = (typeof STAFF_ANSWER_VIAS)[number];
export type OwnerDeclineReason = (typeof OWNER_DECLINE_REASONS)[number];
```

---

## 3. New tables

Each block is the table's file in `database/schema/tables/`, word for word, with the
imports left out. `users`, `boats`, `ownerAccounts` and `addOns` are the existing tables.
0085 made them (`drizzle-kit generate`). Since then 0091 added the owner's answer
(`trip_boat.owner_asked_at` to `owner_answered_via`), 0093 commission locking
(`commission.locked_at`, `payable_on`, `paid_via`), 0094 dropped what nothing used, and
0095 linked each guest to their broker (`customer.broker_id`) and took the broker off
`trip` (§6), 0098 dropped `boat.owner_approval` (§6), and 0099 added the Release
(`trip_boat.owner_pay_released_at`, `_by_user_id`) and `commission.basis` (§6), 0105 added
`trip_figures` and `trip.figures_stale_at`, 0106 the two company tables, 0107 renamed
`trip.channel` and `inquiry.channel` to `source`, and 0108 added the offers with
`trip.offer_id` and `trip_line.offer_id` (§6), 0109 the campaigns' offer, planned day
and results and the welcome email's switch (§5, §6), 0110 the planned social posts (§6), 0111 the welcome email's words (§5), 0112 the texts (§3, §5, §14), 0113 Idea Studio's ideas, publishing and the AI's use (§6), and 0114 a region's months, with no fixed list of ids (§6). The chat tables (0097) are in §14. Regenerate this section from the files
when a table changes.

```ts
// regions.table.ts
/**
 * Where KOS charters. Staff add and edit them in Settings > Regions. A region is one area whose
 * boats could sail on the same trip, on one clock: a trip's boats are all in one region (rule 7.2).
 * The town is the boat's own location_label, not a region.
 */
export const regions = pgTable("region", {
  // A slug made once from the first name ("dominican-republic") and never changed: links, the
  // history and the phone app hold it. Renaming changes only the name.
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  // IANA. Trips are stored as moments and their figures are cut in this zone (due_on, sails_on), so
  // it can't change once the region has a boat or a trip (use-cases/save-region.ts).
  timezone: text("timezone").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: smallint("sort_order").notNull().default(0),
  // The first and last month boats go out (1 to 12; from 11 to 4 runs over New Year). Empty: all year.
  seasonFrom: smallint("season_from"),
  seasonTo: smallint("season_to"),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("region_name_idx").on(sql`lower(${t.name})`),
  check("region_id_slug", sql`${t.id} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
  check("region_name_set", sql`btrim(${t.name}) <> ''`),
  // Both or neither: a comparison with NULL passes a CHECK, so the count is what refuses one alone.
  check("region_season_months", sql`num_nonnulls(${t.seasonFrom}, ${t.seasonTo}) IN (0, 2)
    AND ${t.seasonFrom} BETWEEN 1 AND 12 AND ${t.seasonTo} BETWEEN 1 AND 12`),
]);

// customers.table.ts
/**
 * Everyone KOS deals with, with or without an account. The mailing list is folded in: marketing
 * email is on for everyone with an email here, but the ones whyNotMailed leaves out
 * (features/marketing/domain/mailable.ts, rule 14.2).
 */
export const customers = pgTable("customer", {
  id: pk(),
  name: text("name").notNull(),
  email: text("email").unique(),                              // lowercased; never a marketplace relay
  phone: text("phone"),                                       // E.164 when known
  relayEmail: text("relay_email"),                            // a marketplace relay address; never matched on
  socialHandle: text("social_handle"),
  company: text("company"),
  notes: text("notes"),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }).unique(),
  brokerId: uuid("broker_id").references(() => brokers.id, { onDelete: "restrict" }),  // the outside broker whose client this is; null = KOS's own guest
  // Where KOS first got them; it never changes, and it's the list they're on in Resend:
  // 'account' | 'booking' | 'inquiry' | 'staff' | 'website:<form>', or, for an address that came in for the
  // mailing list, 'import:<list>' | 'news' (the news page) | 'added' (Add contacts, a single contact)
  source: text("source").notNull(),
  stripeCustomerId: text("stripe_customer_id").unique(),
  // Their last yes to marketing email, if there is one on record. Nobody needs one: it only counts against an
  // older unsubscribe, and for someone who works with KOS. How: 'profile settings' (the person's own act, signed in,
  // the only one that counts in either case) | 'news form' (anyone can type an address there, so it's only a note of
  // when and how); older ones: 'legacy:<list>' | 'booking_form' | 'import:…' | …
  marketingConsentAt: ts("marketing_consent_at"),
  marketingConsentSource: text("marketing_consent_source"),
  marketingUnsubscribedAt: ts("marketing_unsubscribed_at"),   // no marketing email from here on, until a newer yes of their own
  smsConsentAt: ts("sms_consent_at"),
  smsConsentSource: text("sms_consent_source"),
  smsOptedOutAt: ts("sms_opted_out_at"),                      // STOP
  resendContactId: text("resend_contact_id"),                 // their contact in Resend; null = none, or taken off its lists
  resendSyncedAt: ts("resend_synced_at"),                     // null = a change waits to go to Resend
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index("customer_phone_idx").on(t.phone),
  index("customer_name_idx").on(t.name),
  index("customer_broker_idx").on(t.brokerId).where(sql`${t.brokerId} IS NOT NULL`),
  index("customer_resend_pending_idx").on(t.updatedAt).where(sql`${t.resendSyncedAt} IS NULL`),
  check("customer_email_normalized", sql`${t.email} IS NULL OR ${t.email} = lower(btrim(${t.email}))`),
  check("customer_marketing_consent_pair", sql`(${t.marketingConsentAt} IS NULL) = (${t.marketingConsentSource} IS NULL)`),
  check("customer_sms_consent_pair", sql`(${t.smsConsentAt} IS NULL) = (${t.smsConsentSource} IS NULL)`),
]);

// brokers.table.ts
/**
 * A broker record. An outside one whose login isn't an admin's has clients and earns on the
 * trips assigned to them (the commission table); a team one, or one with no login, never does.
 */
export const brokers = pgTable("broker", {
  id: pk(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }).unique(),
  name: text("name").notNull(),
  email: text("email"),
  phone: text("phone"),
  isTeam: boolean("is_team").notNull().default(false),
  defaultCommissionBps: integer("default_commission_bps"),
  zelleContact: text("zelle_contact"),
  isActive: boolean("is_active").notNull().default(true),
  notes: text("notes"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  check("broker_commission_range", sql`${t.defaultCommissionBps} IS NULL OR ${t.defaultCommissionBps} BETWEEN 0 AND 10000`),
]);

// inquiries.table.ts
/** A question, not a booking. Converting one makes a trip. */
export const inquiries = pgTable("inquiry", {
  id: pk(),
  customerId: uuid("customer_id").notNull().references(() => customers.id, { onDelete: "restrict" }),
  source: text("source", { enum: BOOKING_SOURCES }).notNull(),   // "channel" until 0107
  websiteForm: text("website_form", { enum: WEBSITE_FORMS }),
  status: text("status", { enum: INQUIRY_STATUSES }).notNull().default("NEW"),
  message: text("message"),
  regionId: text("region_id").references(() => regions.id, { onDelete: "restrict" }),
  boatId: uuid("boat_id").references(() => boats.id, { onDelete: "set null" }),
  preferredDate: date("preferred_date", { mode: "string" }),
  dateFlexible: boolean("date_flexible").notNull().default(false),
  preferredTimeOfDay: preferredTimeOfDayEnum("preferred_time_of_day"),
  durationHours: integer("duration_hours"),
  durationDays: integer("duration_days"),
  guestCount: integer("guest_count"),
  occasion: text("occasion"),
  destination: text("destination"),
  budgetCents: cents("budget_cents"),
  staffUserId: uuid("staff_user_id").references(() => users.id, { onDelete: "set null" }),
  firstRepliedAt: ts("first_replied_at"),
  closedAt: ts("closed_at"),
  closedByUserId: uuid("closed_by_user_id").references(() => users.id, { onDelete: "set null" }),
  closeReason: text("close_reason", { enum: INQUIRY_CLOSE_REASONS }),
  closeNote: text("close_note"),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index("inquiry_status_created_idx").on(t.status, t.createdAt),
  index("inquiry_staff_idx").on(t.staffUserId),
  index("inquiry_customer_idx").on(t.customerId),
  check("inquiry_source_valid", oneOf(t.source, BOOKING_SOURCES)),
  check("inquiry_website_form_valid", oneOf(t.websiteForm, WEBSITE_FORMS)),
  check("inquiry_status_valid", oneOf(t.status, INQUIRY_STATUSES)),
  check("inquiry_close_reason_valid", oneOf(t.closeReason, INQUIRY_CLOSE_REASONS)),
  check("inquiry_closed", sql`(${t.status} = 'CLOSED') = (${t.closeReason} IS NOT NULL AND ${t.closedAt} IS NOT NULL)`),
  check("inquiry_numbers", sql`coalesce(${t.guestCount}, 1) > 0 AND coalesce(${t.durationHours}, 1) > 0
    AND coalesce(${t.durationDays}, 1) > 0 AND coalesce(${t.budgetCents}, 0) >= 0`),
]);

// offers.table.ts
/**
 * A code that takes a percent or an amount off a trip's charter, never off cleaning, add-ons, tax
 * or fees. A use is a trip with this offer (trip.offer_id), counted when it's needed and never
 * stored. Once any trip has it, its code, percent, amount, minimum and who it's for can't change:
 * a trip's code line is worked out from them again on every reprice.
 */
export const offers = marketingSchema.table("offer", {
  id: pk(),
  name: text("name").notNull(),                                // for the team only; guests see the code
  code: text("code").notNull().unique(),                       // HOLIDAY: always in capitals
  percentBps: integer("percent_bps"),                          // 1000 = 10% off the charter
  amountCents: cents("amount_cents"),                          // or this much off the charter
  minCharterCents: cents("min_charter_cents"),                 // an amount only works on a charter of at least this
  openTo: text("open_to", { enum: OFFER_OPEN_TO }).notNull(),  // PICKED: the customers in offer_guest
  startsAt: ts("starts_at").notNull(),
  endsAt: ts("ends_at"),                                       // "Book by": the last second of that day on the team's clock
  maxUses: integer("max_uses"),                                // null: no limit
  showOnSite: boolean("show_on_site").notNull().default(false),
  turnedOffAt: ts("turned_off_at"),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  check("offer_code_format", sql`${t.code} ~ '^[A-Z0-9]{4,20}$'`),
  check("offer_open_to_valid", oneOf(t.openTo, OFFER_OPEN_TO)),
  check("offer_one_price", sql`num_nonnulls(${t.percentBps}, ${t.amountCents}) = 1`),
  check("offer_percent_range", sql`${t.percentBps} IS NULL OR ${t.percentBps} BETWEEN 100 AND 5000`),
  check("offer_amount", sql`${t.amountCents} IS NULL OR ${t.amountCents} > 0`),
  check("offer_minimum", sql`(${t.amountCents} IS NULL) = (${t.minCharterCents} IS NULL)
    AND (${t.minCharterCents} IS NULL OR ${t.minCharterCents} > ${t.amountCents})`),
  check("offer_dates", sql`${t.endsAt} IS NULL OR ${t.endsAt} > ${t.startsAt}`),
  check("offer_max_uses", sql`${t.maxUses} IS NULL OR ${t.maxUses} > 0`),
]);

/** Who may use an offer that's open to PICKED. */
export const offerGuests = marketingSchema.table("offer_guest", {
  id: pk(),
  offerId: uuid("offer_id").notNull().references(() => offers.id, { onDelete: "cascade" }),
  customerId: uuid("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
}, (t) => [
  unique("offer_guest_unique").on(t.offerId, t.customerId),
  index("offer_guest_customer_idx").on(t.customerId),
]);

// socialPosts.table.ts
/**
 * A post the team plans for KOS's social accounts, on Marketing's calendar. Someone posts it, then
 * marks it published, or schedules it through Buffer (social_post_share). One post can go on
 * several channels, and can be part of an email campaign, which is how a campaign has posts over
 * several days.
 */
export const socialPosts = marketingSchema.table("social_post", {
  id: pk(),
  title: text("title").notNull(),                            // for the team only
  channels: text("channels", { enum: SOCIAL_CHANNELS }).array().notNull(),
  day: date("day", { mode: "string" }).notNull(),            // the team's day
  minutes: integer("minutes"),                               // past midnight on the team's clock; null: no time set
  format: text("format", { enum: POST_FORMATS }),            // null: not decided
  visual: text("visual").notNull().default(""),              // what to photograph or film
  caption: text("caption").notNull().default(""),
  imageUrl: text("image_url"),
  /** A deleted draft leaves its posts on the calendar. */
  campaignId: uuid("campaign_id").references(() => marketingCampaigns.id, { onDelete: "set null" }),
  publishedAt: ts("published_at"),                           // when someone marked it; null: still planned
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  check("social_post_title", sql`btrim(${t.title}) <> ''`),
  check("social_post_channels", sql`cardinality(${t.channels}) > 0
    AND ${t.channels} <@ ARRAY[${sql.raw(SOCIAL_CHANNELS.map((c) => `'${c}'`).join(", "))}]::text[]`),
  check("social_post_format", sql`${t.format} IS NULL
    OR ${t.format} IN (${sql.raw(POST_FORMATS.map((f) => `'${f}'`).join(", "))})`),
  check("social_post_minutes", sql`${t.minutes} IS NULL OR ${t.minutes} BETWEEN 0 AND 1439`),
  index("social_post_day_idx").on(t.day),
  index("social_post_campaign_idx").on(t.campaignId).where(sql`${t.campaignId} IS NOT NULL`),
]);

// socialShares.table.ts
const oneOf = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(", "));

/**
 * One planned post on one of KOS's accounts, published through Buffer. The row is written before
 * Buffer is asked, and there's one a channel, so a second press can't publish it twice.
 */
export const socialShares = marketingSchema.table("social_post_share", {
  id: pk(),
  postId: uuid("post_id").notNull().references(() => socialPosts.id, { onDelete: "cascade" }),
  channel: text("channel", { enum: SOCIAL_CHANNELS }).notNull(),
  bufferChannelId: text("buffer_channel_id").notNull(),      // the very account it was sent to
  status: text("status", { enum: SOCIAL_SHARE_STATUSES }).notNull(),
  dueAt: ts("due_at").notNull(),
  bufferPostId: text("buffer_post_id").unique("social_post_share_buffer_key"),
  /** Why it wasn't published, in Buffer's words. */
  error: text("error"),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  unique("social_post_share_channel_key").on(t.postId, t.channel),
  check("social_post_share_channel", sql`${t.channel} IN (${oneOf(SOCIAL_CHANNELS)})`),
  check("social_post_share_status", sql`${t.status} IN (${oneOf(SOCIAL_SHARE_STATUSES)})`),
  check("social_post_share_scheduled", sql`${t.status} NOT IN ('SCHEDULED', 'NEEDS_APPROVAL', 'PUBLISHED')
    OR ${t.bufferPostId} IS NOT NULL`),
  index("social_post_share_open_idx").on(t.status, t.dueAt),
]);

// ideas.table.ts
/**
 * What Idea Studio came up with, kept as soon as it arrives. An idea is only words: nothing goes
 * out until someone makes a post or a campaign from it.
 */
export const ideas = marketingSchema.table("idea", {
  id: pk(),
  runId: uuid("run_id").notNull(),                           // one press of Generate
  position: integer("position").notNull(),                   // its place in the run
  kind: text("kind", { enum: ["POST", "EMAIL"] }).notNull(),
  content: jsonb("content").notNull(),                       // ideaContentSchema (features/marketing/studio.validation.ts)
  /** What the run was about, for its heading: "Sunset cruises". */
  topic: text("topic").notNull().default(""),
  savedAt: ts("saved_at"),                                   // when the team saved it; null: only in its maker's recent ones
  campaignId: uuid("campaign_id").references(() => marketingCampaigns.id, { onDelete: "set null" }),
  socialPostId: uuid("social_post_id").references(() => socialPosts.id, { onDelete: "set null" }),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  check("idea_kind", sql`${t.kind} IN ('POST', 'EMAIL')`),
  check("idea_position", sql`${t.position} >= 0`),
  index("idea_owner_idx").on(t.createdByUserId, t.createdAt),
  index("idea_saved_idx").on(t.savedAt).where(sql`${t.savedAt} IS NOT NULL`),
  index("idea_campaign_idx").on(t.campaignId).where(sql`${t.campaignId} IS NOT NULL`),
  index("idea_post_idx").on(t.socialPostId).where(sql`${t.socialPostId} IS NOT NULL`),
]);

// aiUse.table.ts
const oneOf = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(", "));

/**
 * One request to the AI: who asked, for what, and what it used. It's what the daily limits count,
 * and roughly what was spent: a step or a try that was stopped or timed out has no tokens. Never
 * what was asked or answered.
 */
export const aiUses = pgTable("ai_use", {
  id: pk(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  feature: text("feature", { enum: AI_FEATURES }).notNull(),
  model: text("model").notNull(),
  /** STARTED until it's over; one left at STARTED counts as used. */
  outcome: text("outcome", { enum: AI_OUTCOMES }).notNull().default("STARTED"),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  cachedTokens: integer("cached_tokens").notNull().default(0),
  createdAt: createdAt(),
  finishedAt: ts("finished_at"),
}, (t) => [
  check("ai_use_feature", sql`${t.feature} IN (${oneOf(AI_FEATURES)})`),
  check("ai_use_outcome", sql`${t.outcome} IN (${oneOf(AI_OUTCOMES)})`),
  check("ai_use_tokens", sql`${t.inputTokens} >= 0 AND ${t.outputTokens} >= 0 AND ${t.cachedTokens} >= 0`),
  index("ai_use_created_idx").on(t.createdAt),
  index("ai_use_user_idx").on(t.userId, t.createdAt),
]);

// trips.table.ts
/** The core record: one outing for one customer, on one or more boats (trip_boat). */
export const trips = pgTable("trip", {
  id: pk(),
  number: integer("number").notNull().unique().generatedByDefaultAsIdentity({ startWith: 1001 }),  // shown as KOS-1042
  customerId: uuid("customer_id").notNull().references(() => customers.id, { onDelete: "restrict" }),
  stage: text("stage", { enum: TRIP_STAGES }).notNull().default("REQUESTED"),
  bookedVia: text("booked_via", { enum: BOOKED_VIA }).notNull(),
  source: text("source", { enum: BOOKING_SOURCES }).notNull(),   // no default (0103): every writer names it; "channel" until 0107
  inquiryId: uuid("inquiry_id").references(() => inquiries.id, { onDelete: "set null" }).unique(),
  offerId: uuid("offer_id").references(() => offers.id, { onDelete: "restrict" }),   // the code on it: set before there is a price, and what counts as a use
  regionId: text("region_id").references(() => regions.id, { onDelete: "restrict" }),   // set by the app for every new trip (7.2)
  staffUserId: uuid("staff_user_id").references(() => users.id, { onDelete: "set null" }),        // assigned to: an admin, or the guest's own broker
  serviceFeeBps: integer("service_fee_bps").notNull(),       // snapshots: each trip keeps the numbers it was priced with
  depositBps: integer("deposit_bps").notNull(),
  balanceDueDays: integer("balance_due_days").notNull(),
  balanceDueOn: date("balance_due_on", { mode: "string" }),   // a staff override (region-local date)
  payLaterReason: text("pay_later_reason"),
  payLaterSetByUserId: uuid("pay_later_set_by_user_id").references(() => users.id, { onDelete: "set null" }),
  payLaterSetAt: ts("pay_later_set_at"),
  hiddenUntilPaid: boolean("hidden_until_paid").notNull().default(false),   // Instant Book in checkout
  occasion: text("occasion"),
  guestNotes: text("guest_notes"),
  staffNotes: text("staff_notes"),
  noShow: boolean("no_show").notNull().default(false),
  bookedAt: ts("booked_at"),   // when it last became Reserved from a request or a quote (the sale); cleared on reopen
  confirmedAt: ts("confirmed_at"),
  confirmedByUserId: uuid("confirmed_by_user_id").references(() => users.id, { onDelete: "set null" }),
  completedAt: ts("completed_at"),
  closedAt: ts("closed_at"),
  closedByUserId: uuid("closed_by_user_id").references(() => users.id, { onDelete: "set null" }),
  lostReason: text("lost_reason", { enum: LOST_REASONS }),
  cancelReason: text("cancel_reason", { enum: CANCEL_REASONS }),
  closeNote: text("close_note"),
  // The guest's "I agree to the Terms" when they first commit (a request, Instant Book, a first payment): proof for a chargeback
  termsAcceptedAt: ts("terms_accepted_at"),
  termsVersion: text("terms_version"),   // TERMS_VERSION then: the terms page's effective date
  termsAcceptedByUserId: uuid("terms_accepted_by_user_id").references(() => users.id, { onDelete: "set null" }),
  termsAcceptedIp: text("terms_accepted_ip"),
  termsAcceptedUserAgent: text("terms_accepted_user_agent"),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  // Not null: trip_figures is behind this trip. lockTrip stamps it (whatever follows may change the
  // money) and the default stamps a new trip; refreshTripFigures clears it under the trip lock. A
  // writer that changes a money input without lockTrip must set it in the same statement or script.
  figuresStaleAt: ts("figures_stale_at").defaultNow(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index("trip_stage_idx").on(t.stage),
  index("trip_customer_idx").on(t.customerId),
  index("trip_staff_idx").on(t.staffUserId),
  index("trip_region_idx").on(t.regionId),
  index("trip_created_idx").on(t.createdAt),
  index("trip_booked_idx").on(t.bookedAt),
  index("trip_offer_idx").on(t.offerId).where(sql`${t.offerId} IS NOT NULL`),
  index("trip_hidden_idx").on(t.createdAt).where(sql`${t.hiddenUntilPaid}`),
  index("trip_figures_stale_idx").on(t.figuresStaleAt).where(sql`${t.figuresStaleAt} IS NOT NULL`),
  check("trip_stage_valid", oneOf(t.stage, TRIP_STAGES)),
  check("trip_booked_via_valid", oneOf(t.bookedVia, BOOKED_VIA)),
  check("trip_source_valid", oneOf(t.source, BOOKING_SOURCES)),
  check("trip_lost_reason_valid", oneOf(t.lostReason, LOST_REASONS)),
  check("trip_cancel_reason_valid", oneOf(t.cancelReason, CANCEL_REASONS)),
  check("trip_lost_reason", sql`(${t.stage} = 'LOST') = (${t.lostReason} IS NOT NULL)`),
  check("trip_cancel_reason", sql`(${t.stage} = 'CANCELLED') = (${t.cancelReason} IS NOT NULL)`),
  check("trip_closed_at", sql`(${t.stage} IN ('LOST','CANCELLED')) = (${t.closedAt} IS NOT NULL)`),
  check("trip_completed_at", sql`(${t.stage} = 'COMPLETED') = (${t.completedAt} IS NOT NULL)`),
  check("trip_booked_at", sql`${t.stage} NOT IN ('RESERVED','CONFIRMED','COMPLETED') OR ${t.bookedAt} IS NOT NULL`),
  check("trip_not_booked_yet", sql`${t.stage} NOT IN ('REQUESTED','QUOTED') OR ${t.bookedAt} IS NULL`),
  check("trip_confirmed_at", sql`${t.stage} <> 'CONFIRMED' OR ${t.confirmedAt} IS NOT NULL`),
  check("trip_no_show", sql`NOT ${t.noShow} OR ${t.stage} = 'COMPLETED'`),
  check("trip_hidden_instant_book", sql`NOT ${t.hiddenUntilPaid} OR (${t.bookedVia} = 'INSTANT_BOOK' AND ${t.stage} = 'QUOTED')`),
  check("trip_terms_pair", sql`(${t.termsAcceptedAt} IS NULL) = (${t.termsVersion} IS NULL)`),
  check("trip_pay_later_pair", sql`(${t.payLaterReason} IS NULL) = (${t.payLaterSetAt} IS NULL)`),
  check("trip_policy_ranges", sql`${t.serviceFeeBps} BETWEEN 0 AND 2000 AND ${t.depositBps} BETWEEN 0 AND 10000
    AND ${t.balanceDueDays} BETWEEN 0 AND 365`),
]);

// tripBoats.table.ts
/** One boat on a trip. Migrated rows keep the old booking ids. */
export const tripBoats = pgTable("trip_boat", {
  id: pk(),
  tripId: uuid("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  boatId: uuid("boat_id").notNull().references(() => boats.id, { onDelete: "restrict" }),
  ownerAccountId: uuid("owner_account_id").notNull().references(() => ownerAccounts.id, { onDelete: "restrict" }),  // owner at the time (11.8)
  startsAt: ts("starts_at").notNull(),
  endsAt: ts("ends_at").notNull(),
  guestCount: integer("guest_count").notNull(),
  pickupLocation: text("pickup_location"),
  ownerPayCents: cents("owner_pay_cents"),                    // null = not set; the app never sets it on a house boat, and a house boat's counts as 0
  ownerPaySetAt: ts("owner_pay_set_at"),                      // last decision on owner pay; gates payouts (phase 0 semantics)
  ownerPaySetByUserId: uuid("owner_pay_set_by_user_id").references(() => users.id, { onDelete: "set null" }),
  ownerPayReleasedAt: ts("owner_pay_released_at"),            // a super admin released it (B37); stands while owner_pay_set_at isn't later
  ownerPayReleasedByUserId: uuid("owner_pay_released_by_user_id").references(() => users.id, { onDelete: "set null" }),
  captainUserId: uuid("captain_user_id").references(() => users.id, { onDelete: "set null" }),
  captainCostCents: cents("captain_cost_cents"),
  ownerConfirmedAt: ts("owner_confirmed_at"),
  ownerConfirmedByUserId: uuid("owner_confirmed_by_user_id").references(() => users.id, { onDelete: "set null" }),
  ownerConfirmationNote: text("owner_confirmation_note"),    // optional since 0091: owner_answered_via says how
  ownerAskedAt: ts("owner_asked_at"),                         // the latest ask; seeds the answer link (PORTALS 12.1)
  ownerAnswerDueAt: ts("owner_answer_due_at"),                // the deadline (7.4)
  ownerDeclinedAt: ts("owner_declined_at"),                   // a no, for staff to act on
  ownerDeclineReason: text("owner_decline_reason").$type<(typeof OWNER_DECLINE_REASONS)[number]>(),
  ownerAnsweredVia: text("owner_answered_via").$type<(typeof OWNER_ANSWER_VIAS)[number]>(), // set exactly when there's a yes or a no
  removedAt: ts("removed_at"),                                // dropped from the trip (rule 7.5)
  removedByUserId: uuid("removed_by_user_id").references(() => users.id, { onDelete: "set null" }),
  removedReason: text("removed_reason"),
  sortOrder: smallint("sort_order").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  unique("trip_boat_id_boat_unique").on(t.id, t.boatId),     // target of busy_time's composite FK
  unique("trip_boat_id_trip_unique").on(t.id, t.tripId),     // target of trip_line / trip_cost composite FKs
  index("trip_boat_trip_idx").on(t.tripId),
  index("trip_boat_boat_starts_idx").on(t.boatId, t.startsAt),
  index("trip_boat_captain_starts_idx").on(t.captainUserId, t.startsAt),
  index("trip_boat_owner_idx").on(t.ownerAccountId),
  check("trip_boat_range", sql`${t.endsAt} > ${t.startsAt}`),
  check("trip_boat_guests", sql`${t.guestCount} > 0`),
  check("trip_boat_money", sql`coalesce(${t.ownerPayCents}, 0) >= 0 AND coalesce(${t.captainCostCents}, 0) >= 0`),
  check("trip_boat_owner_pay_set", sql`${t.ownerPayCents} IS NULL OR ${t.ownerPaySetAt} IS NOT NULL`),
  check("trip_boat_removed_pair", sql`(${t.removedAt} IS NULL) = (${t.removedReason} IS NULL)`),
  // The owner's answer (0091, PORTALS 12.1).
  check("trip_boat_answer_due", sql`${t.ownerAnswerDueAt} > ${t.ownerAskedAt}`),
  check("trip_boat_yes_or_no", sql`${t.ownerConfirmedAt} IS NULL OR ${t.ownerDeclinedAt} IS NULL`),
  check("trip_boat_decline_reason_valid", oneOf(t.ownerDeclineReason, OWNER_DECLINE_REASONS)),
  check("trip_boat_decline_pair", sql`(${t.ownerDeclinedAt} IS NULL) = (${t.ownerDeclineReason} IS NULL)`),
  check("trip_boat_answered_via_valid", oneOf(t.ownerAnsweredVia, OWNER_ANSWER_VIAS)),
  check("trip_boat_answered_via_set", sql`(${t.ownerAnsweredVia} IS NULL) = (${t.ownerConfirmedAt} IS NULL AND ${t.ownerDeclinedAt} IS NULL)`),
  check("trip_boat_auto_is_yes", sql`${t.ownerAnsweredVia} <> 'AUTO' OR ${t.ownerConfirmedAt} IS NOT NULL`),
]);

// tripBoatCrew.table.ts
/** Who crews a trip boat (from booking_crew). What they cost is a trip_cost. */
export const tripBoatCrew = pgTable("trip_boat_crew", {
  id: pk(),
  tripBoatId: uuid("trip_boat_id").notNull().references(() => tripBoats.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: text("role"),
  sortOrder: smallint("sort_order").notNull().default(0),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("trip_boat_crew_unique").on(t.tripBoatId, t.userId)]);

// tripLines.table.ts
/** The price: one row per line the guest sees. A trip's total is the sum of its lines. */
export const tripLines = pgTable("trip_line", {
  id: pk(),
  tripId: uuid("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  tripBoatId: uuid("trip_boat_id"),
  kind: text("kind", { enum: LINE_KINDS }).notNull(),
  label: text("label").notNull(),
  quantity: integer("quantity").notNull().default(1),
  unitCents: cents("unit_cents").notNull(),
  amountCents: cents("amount_cents").notNull(),
  addOnId: uuid("add_on_id").references(() => addOns.id, { onDelete: "set null" }),
  kosCostCents: cents("kos_cost_cents"),                      // what the add-on costs KOS (whole line)
  vendor: text("vendor"),
  rateId: uuid("rate_id").references(() => boatRates.id, { onDelete: "set null" }),
  refundId: uuid("refund_id").references((): AnyPgColumn => refunds.id, { onDelete: "cascade" }).unique(),
  offerId: uuid("offer_id").references(() => offers.id, { onDelete: "restrict" }),   // the code's own DISCOUNT line (trip.offer_id); null on a hand discount
  sortOrder: smallint("sort_order").notNull().default(0),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  foreignKey({ name: "trip_line_trip_boat_fk", columns: [t.tripBoatId, t.tripId],
    foreignColumns: [tripBoats.id, tripBoats.tripId] }).onDelete("cascade"),
  index("trip_line_trip_idx").on(t.tripId),
  uniqueIndex("trip_line_one_fee_idx").on(t.tripId).where(sql`${t.kind} = 'SERVICE_FEE'`),
  uniqueIndex("trip_line_one_cleaning_idx").on(t.tripBoatId).where(sql`${t.kind} = 'CLEANING'`),
  uniqueIndex("trip_line_one_offer_idx").on(t.tripId).where(sql`${t.offerId} IS NOT NULL`),
  check("trip_line_kind_valid", oneOf(t.kind, LINE_KINDS)),
  check("trip_line_amount", sql`${t.amountCents} = ${t.quantity} * ${t.unitCents}`),
  check("trip_line_quantity", sql`${t.quantity} > 0`),
  check("trip_line_sign", sql`CASE WHEN ${t.kind} IN ('DISCOUNT','REFUND_CREDIT') THEN ${t.amountCents} <= 0 ELSE ${t.amountCents} >= 0 END`),
  check("trip_line_boat_kinds", sql`${t.kind} NOT IN ('CHARTER','CLEANING') OR ${t.tripBoatId} IS NOT NULL`),
  check("trip_line_trip_kinds", sql`${t.kind} NOT IN ('SERVICE_FEE','DISCOUNT','REFUND_CREDIT') OR ${t.tripBoatId} IS NULL`),
  check("trip_line_refund", sql`(${t.kind} = 'REFUND_CREDIT') = (${t.refundId} IS NOT NULL)`),
  check("trip_line_offer_kind", sql`${t.offerId} IS NULL OR ${t.kind} = 'DISCOUNT'`),
  check("trip_line_cost", sql`coalesce(${t.kosCostCents}, 0) >= 0`),
]);

// tripCosts.table.ts
/** KOS's other costs on a trip: fuel, dockage, extra crew, other. */
export const tripCosts = pgTable("trip_cost", {
  id: pk(),
  tripId: uuid("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  tripBoatId: uuid("trip_boat_id"),
  kind: text("kind", { enum: TRIP_COST_KINDS }).notNull(),
  label: text("label"),
  vendor: text("vendor"),
  amountCents: cents("amount_cents").notNull(),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  foreignKey({ name: "trip_cost_trip_boat_fk", columns: [t.tripBoatId, t.tripId],
    foreignColumns: [tripBoats.id, tripBoats.tripId] }).onDelete("cascade"),
  index("trip_cost_trip_idx").on(t.tripId),
  check("trip_cost_kind_valid", oneOf(t.kind, TRIP_COST_KINDS)),
  check("trip_cost_amount", sql`${t.amountCents} >= 0`),
]);

// tripFigures.table.ts
/**
 * A trip's money as shared/money works it out, kept so reports and lists can add trips up in
 * SQL: the day-free fields of tripMoney, tripEconomics with no broker rate, and when it sails.
 * Written only by refreshTripFigures (features/money/queries/trip-figures.writes.ts). A row is
 * current when trip.figures_stale_at is null and rules_version is FIGURES_VERSION. Nothing that
 * moves money reads it: payments, payouts and commissions load the trip's facts under its lock.
 */
export const tripFigures = pgTable(
  "trip_figures",
  {
    tripId: uuid("trip_id").primaryKey().references(() => trips.id, { onDelete: "cascade" }),
    rulesVersion: integer("rules_version").notNull(),          // FIGURES_VERSION when it was worked out
    computedAt: ts("computed_at").defaultNow().notNull(),      // when these figures last changed
    // when it sails
    timezone: text("timezone").notNull(),                      // the zone due_on and sails_on were cut in
    firstStartAt: ts("first_start_at"),                        // boats still on the trip; null when none is
    lastEndAt: ts("last_end_at"),                              // the same boats
    sailsOn: date("sails_on", { mode: "string" }),             // reports' day: those boats, else any boat; null with no boat row
    // moneyStanding(facts): the guest's side
    totalCents: cents("total_cents").notNull(),
    feeCents: cents("fee_cents").notNull(),                    // the SERVICE_FEE lines; 0 once the fee goes
    receivedCents: cents("received_cents").notNull(),
    refundedCents: cents("refunded_cents").notNull(),
    paidCents: cents("paid_cents").notNull(),
    keptCents: cents("kept_cents").notNull(),                  // paid less refunds on their way (keptCents)
    clearingCents: cents("clearing_cents").notNull(),
    balanceCents: cents("balance_cents").notNull(),
    refundDueCents: cents("refund_due_cents").notNull(),
    depositCents: cents("deposit_cents").notNull(),
    dueDate: date("due_on", { mode: "string" }),
    status: text("payment_status", { enum: PAYMENT_STATUSES }).notNull(),
    disputed: boolean("disputed").notNull(),
    // tripEconomics(facts): KOS's side
    grossCents: cents("gross_cents").notNull(),                // the total; what was kept when Cancelled; 0 when Lost
    taxCents: cents("tax_cents").notNull(),
    ownerPayCents: cents("owner_pay_cents").notNull(),
    captainCostCents: cents("captain_cost_cents").notNull(),
    addOnCostCents: cents("add_on_cost_cents").notNull(),
    tripCostCents: cents("trip_cost_cents").notNull(),
    kosKeepsCents: cents("kos_keeps_cents").notNull(),
    commissionCents: cents("commission_cents").notNull(),      // recorded rows only, never a rate estimate
    commissionEstimated: boolean("commission_estimated").notNull(),
    stripeFeesCents: cents("stripe_fees_cents").notNull(),
    kosNetCents: cents("kos_net_cents").notNull(),
    isFleet: boolean("is_fleet").notNull(),                    // every counted boat is KOS's own
  },
  (t) => [
    index("trip_figures_sails_on_idx").on(t.sailsOn),
    index("trip_figures_owing_idx").on(t.tripId).where(sql`${t.balanceCents} > 0`),
    check("trip_figures_payment_status_valid", oneOf(t.status, PAYMENT_STATUSES)),
  ]
);

// payments.table.ts
/**
 * One real payment per row, keyed by trip. A PENDING
 * Stripe row is the open checkout: there is no separate checkout table.
 */
export const payments = pgTable("payment", {
  id: pk(),
  tripId: uuid("trip_id").notNull().references(() => trips.id, { onDelete: "restrict" }),
  amountCents: cents("amount_cents").notNull(),
  state: text("state", { enum: PAYMENT_STATES }).notNull(),
  method: text("method", { enum: PAYMENT_METHODS }),          // null until a Stripe payment settles
  checkoutOption: text("checkout_option", { enum: CHECKOUT_OPTIONS }),
  stripeCheckoutSessionId: text("stripe_checkout_session_id").unique(),
  stripeCheckoutUrl: text("stripe_checkout_url"),
  checkoutExpiresAt: ts("checkout_expires_at"),
  stripePaymentIntentId: text("stripe_payment_intent_id").unique(),
  stripeChargeId: text("stripe_charge_id"),
  stripeCustomerId: text("stripe_customer_id"),
  stripeMethodType: text("stripe_method_type"),               // 'card' | 'us_bank_account' | 'link' | …
  stripeFeeCents: cents("stripe_fee_cents"),
  reference: text("reference"),                               // Zelle confirmation, check number, "Visa •••• 4242"
  note: text("note"),
  idempotencyKey: text("idempotency_key").unique(),           // staff form submissions
  recordedByUserId: uuid("recorded_by_user_id").references(() => users.id, { onDelete: "set null" }),
  receivedAt: ts("received_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index("payment_trip_idx").on(t.tripId),
  index("payment_state_idx").on(t.state),
  index("payment_pending_idx").on(t.checkoutExpiresAt).where(sql`${t.state} = 'PENDING'`),
  check("payment_state_valid", oneOf(t.state, PAYMENT_STATES)),
  check("payment_method_valid", oneOf(t.method, PAYMENT_METHODS)),
  check("payment_checkout_option_valid", oneOf(t.checkoutOption, CHECKOUT_OPTIONS)),
  check("payment_amount_positive", sql`${t.amountCents} > 0`),
  check("payment_fee", sql`coalesce(${t.stripeFeeCents}, 0) >= 0`),
  check("payment_succeeded_facts", sql`${t.state} <> 'SUCCEEDED' OR (${t.receivedAt} IS NOT NULL AND ${t.method} IS NOT NULL)`),
  check("payment_manual_shape", sql`${t.method} IS NULL OR ${t.method} IN ('CARD','BANK_DEBIT','BNPL')
    OR (${t.state} = 'SUCCEEDED' AND ${t.stripeCheckoutSessionId} IS NULL AND ${t.stripePaymentIntentId} IS NULL)`),
]);

// refunds.table.ts
/**
 * Money given back (REFUND), or a staff mistake undone (CORRECTION). Whether it lowers
 * the price is the trip_line of kind REFUND_CREDIT with this refund_id (0 … amount), not
 * a flag here.
 */
export const refunds = pgTable("refund", {
  id: pk(),
  paymentId: uuid("payment_id").notNull().references(() => payments.id, { onDelete: "restrict" }),
  kind: text("kind", { enum: REFUND_KINDS }).notNull().default("REFUND"),
  amountCents: cents("amount_cents").notNull(),
  status: text("status", { enum: REFUND_STATUSES }).notNull(),
  reason: text("reason", { enum: REFUND_REASONS }).notNull(),
  note: text("note"),
  needsReview: boolean("needs_review").notNull().default(false),   // made in the Stripe Dashboard, not yet classified
  stripeRefundId: text("stripe_refund_id").unique(),
  decidedByUserId: uuid("decided_by_user_id").references(() => users.id, { onDelete: "set null" }),
  idempotencyKey: text("idempotency_key").unique(),
  refundedAt: ts("refunded_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index("refund_payment_idx").on(t.paymentId),
  index("refund_review_idx").on(t.createdAt).where(sql`${t.needsReview}`),
  check("refund_kind_valid", oneOf(t.kind, REFUND_KINDS)),
  check("refund_status_valid", oneOf(t.status, REFUND_STATUSES)),
  check("refund_reason_valid", oneOf(t.reason, REFUND_REASONS)),
  check("refund_amount_positive", sql`${t.amountCents} > 0`),
  check("refund_succeeded_at", sql`${t.status} <> 'SUCCEEDED' OR ${t.refundedAt} IS NOT NULL`),
  check("refund_correction_shape", sql`${t.kind} <> 'CORRECTION' OR (${t.stripeRefundId} IS NULL AND ${t.status} = 'SUCCEEDED')`),
]);

// disputes.table.ts
/** A chargeback on a payment, as Stripe reports it. */
export const disputes = pgTable("dispute", {
  id: pk(),
  paymentId: uuid("payment_id").notNull().references(() => payments.id, { onDelete: "restrict" }),
  stripeDisputeId: text("stripe_dispute_id").notNull().unique(),   // 'legacy:<payment id>' for history without one
  amountCents: cents("amount_cents").notNull(),
  status: text("status", { enum: DISPUTE_STATUSES }).notNull().default("OPEN"),
  reason: text("reason"),
  evidenceDueAt: ts("evidence_due_at"),
  openedAt: ts("opened_at").notNull(),
  closedAt: ts("closed_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index("dispute_payment_idx").on(t.paymentId),
  index("dispute_open_idx").on(t.openedAt).where(sql`${t.status} = 'OPEN'`),
  check("dispute_status_valid", oneOf(t.status, DISPUTE_STATUSES)),
  check("dispute_amount_positive", sql`${t.amountCents} > 0`),
  check("dispute_closed", sql`(${t.status} = 'OPEN') = (${t.closedAt} IS NULL)`),
]);

// ownerPayouts.table.ts
/**
 * Every payout to an owner, keyed by trip boat (0087 copied the old payout rows with
 * their ids). A voided Zelle or outside-the-app payout is a
 * new negative row that points at it, never an edit.
 */
export const ownerPayouts = pgTable("owner_payout", {
  id: pk(),
  ownerAccountId: uuid("owner_account_id").notNull().references(() => ownerAccounts.id, { onDelete: "restrict" }),
  tripBoatId: uuid("trip_boat_id").notNull().references(() => tripBoats.id, { onDelete: "restrict" }),
  paymentId: uuid("payment_id").references(() => payments.id, { onDelete: "set null" }),   // the guest payment it was split from
  amountCents: cents("amount_cents").notNull(),               // negative only on a void row
  method: text("method", { enum: PAYOUT_METHODS }).notNull(),
  status: text("status", { enum: PAYOUT_STATUSES }).notNull().default("PENDING"),
  stripeTransferId: text("stripe_transfer_id").unique(),
  stripePayoutId: text("stripe_payout_id"),
  reversedCents: cents("reversed_cents").notNull().default(0),
  failureReason: text("failure_reason"),
  reference: text("reference"),
  paidAt: ts("paid_at"),
  voidsPayoutId: uuid("voids_payout_id").references((): AnyPgColumn => ownerPayouts.id, { onDelete: "restrict" }).unique(),
  voidReason: text("void_reason"),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index("owner_payout_trip_boat_idx").on(t.tripBoatId),
  index("owner_payout_owner_idx").on(t.ownerAccountId),
  uniqueIndex("owner_payout_one_pending_idx").on(t.tripBoatId).where(sql`${t.status} = 'PENDING'`),
  uniqueIndex("owner_payout_split_idx").on(t.paymentId, t.tripBoatId).where(sql`${t.paymentId} IS NOT NULL`),
  check("owner_payout_method_valid", oneOf(t.method, PAYOUT_METHODS)),
  check("owner_payout_status_valid", oneOf(t.status, PAYOUT_STATUSES)),
  check("owner_payout_amount_sign", sql`(${t.voidsPayoutId} IS NULL AND ${t.amountCents} > 0)
    OR (${t.voidsPayoutId} IS NOT NULL AND ${t.amountCents} < 0 AND ${t.status} = 'PAID'
        AND ${t.method} IN ('ZELLE','OUTSIDE_APP') AND ${t.reversedCents} = 0 AND ${t.voidReason} IS NOT NULL)`),
  check("owner_payout_reversed_range", sql`${t.reversedCents} >= 0 AND (${t.reversedCents} = 0 OR ${t.reversedCents} <= ${t.amountCents})`),
  check("owner_payout_paid_at", sql`${t.status} <> 'PAID' OR ${t.paidAt} IS NOT NULL`),
]);

// commissions.table.ts
/**
 * What a broker earns on a trip assigned to them (PORTALS 10.1 rows 34–35).
 * Written when the trip is booked, with the broker's rate frozen on it and what it's a share
 * of; locked when the trip is Completed or Cancelled, with the day it's payable; paid by
 * Zelle (older team rows through payroll).
 */
export const commissions = pgTable("commission", {
  id: pk(),
  tripId: uuid("trip_id").notNull().references(() => trips.id, { onDelete: "restrict" }),
  brokerId: uuid("broker_id").notNull().references(() => brokers.id, { onDelete: "restrict" }),
  role: text("role", { enum: COMMISSION_ROLES }).notNull(),
  rateBps: integer("rate_bps"),                               // frozen at booking; null = a fixed amount (spreadsheet history)
  basis: text("basis", { enum: COMMISSION_BASES }).notNull().default("TRIP_PRICE"), // what the rate is a share of; rows before 0099 are KOS_KEEPS
  amountCents: cents("amount_cents").notNull(),               // the last worked-out amount; final once locked on a Completed trip
  status: text("status", { enum: COMMISSION_STATUSES }).notNull().default("OWED"),
  lockedAt: ts("locked_at"),                                  // the trip was Completed or Cancelled: no longer an estimate
  payableOn: date("payable_on", { mode: "string" }),          // region-local day it may be paid, set when locked
  paidAt: ts("paid_at"),
  paidVia: text("paid_via", { enum: COMMISSION_PAID_VIAS }),  // null on spreadsheet history
  reference: text("reference"),
  note: text("note"),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  unique("commission_trip_broker_role_unique").on(t.tripId, t.brokerId, t.role),
  index("commission_broker_idx").on(t.brokerId),
  check("commission_role_valid", oneOf(t.role, COMMISSION_ROLES)),
  check("commission_status_valid", oneOf(t.status, COMMISSION_STATUSES)),
  check("commission_paid_via_valid", oneOf(t.paidVia, COMMISSION_PAID_VIAS)),
  check("commission_basis_valid", oneOf(t.basis, COMMISSION_BASES)),
  check("commission_amount", sql`${t.amountCents} >= 0`),
  check("commission_rate", sql`${t.rateBps} IS NULL OR ${t.rateBps} BETWEEN 0 AND 10000`),
  check("commission_paid", sql`(${t.status} = 'PAID') = (${t.paidAt} IS NOT NULL)`),
  check("commission_paid_locked", sql`${t.status} <> 'PAID' OR ${t.lockedAt} IS NOT NULL`),
  check("commission_via_paid", sql`${t.paidVia} IS NULL OR ${t.status} = 'PAID'`),
]);

// companyEntries.table.ts
/** CHECK: the category is one of its kind's. Shared with company_recurring. */
export const companyCategoryFits = (kind: AnyPgColumn, category: AnyPgColumn): SQL =>
  sql`(${kind} = 'INCOME' AND ${oneOf(category, COMPANY_CATEGORIES.INCOME)})
    OR (${kind} = 'EXPENSE' AND ${oneOf(category, COMPANY_CATEGORIES.EXPENSE)})`;

/**
 * Money not tied to a trip, one row per dated amount: other income (a management fee,
 * merchandise) or overhead (rent, software). Never edited or deleted: a mistake is voided by a
 * new negative row on the same day that points at it, so a sum needs no filter. Not a ledger:
 * the books are QuickBooks (rule 15.5).
 */
export const companyEntries = pgTable("company_entry", {
  id: pk(),
  kind: text("kind", { enum: COMPANY_ENTRY_KINDS }).notNull(),
  category: text("category").$type<CompanyCategory>().notNull(),
  label: text("label").notNull(),                              // what it was: "Dock office rent"
  amountCents: cents("amount_cents").notNull(),                // negative only on a void row
  occurredOn: date("occurred_on", { mode: "string" }).notNull(), // the day it counts on (team calendar)
  voidsEntryId: uuid("voids_entry_id").references((): AnyPgColumn => companyEntries.id, { onDelete: "restrict" }).unique(),
  voidReason: text("void_reason"),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [
  index("company_entry_occurred_idx").on(t.occurredOn),
  check("company_entry_kind_valid", oneOf(t.kind, COMPANY_ENTRY_KINDS)),
  check("company_entry_category_valid", companyCategoryFits(t.kind, t.category)),
  check("company_entry_label", sql`length(btrim(${t.label})) BETWEEN 1 AND 120`),
  check("company_entry_amount_sign", sql`(${t.voidsEntryId} IS NULL AND ${t.amountCents} > 0 AND ${t.voidReason} IS NULL)
    OR (${t.voidsEntryId} IS NOT NULL AND ${t.amountCents} < 0 AND ${t.voidReason} IS NOT NULL)`),
]);

// companyRecurrings.table.ts
/**
 * An amount that repeats every month: a retainer coming in, or fixed overhead going out. It
 * counts once in each month from starts_on up to (not including) ends_on, and never in a month
 * that hasn't begun. Nothing is posted: reports multiply. The amount is never changed; a new
 * amount ends this row and starts another.
 */
export const companyRecurrings = pgTable("company_recurring", {
  id: pk(),
  kind: text("kind", { enum: COMPANY_ENTRY_KINDS }).notNull(),
  category: text("category").$type<CompanyCategory>().notNull(),
  label: text("label").notNull(),
  monthlyCents: cents("monthly_cents").notNull(),
  startsOn: date("starts_on", { mode: "string" }).notNull(),   // the 1st of its first month
  endsOn: date("ends_on", { mode: "string" }),                 // the 1st of the first month it no longer counts; = starts_on when it was added by mistake
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),                                      // moves once, when it ends
}, (t) => [
  check("company_recurring_kind_valid", oneOf(t.kind, COMPANY_ENTRY_KINDS)),
  check("company_recurring_category_valid", companyCategoryFits(t.kind, t.category)),
  check("company_recurring_label", sql`length(btrim(${t.label})) BETWEEN 1 AND 120`),
  check("company_recurring_amount", sql`${t.monthlyCents} > 0`),
  check("company_recurring_months", sql`extract(day from ${t.startsOn}) = 1
    AND (${t.endsOn} IS NULL OR (extract(day from ${t.endsOn}) = 1 AND ${t.endsOn} >= ${t.startsOn}))`),
]);

// busyTimes.table.ts
/**
 * The one calendar the database guards: holds, trips and blocks. 0086 adds the
 * exclusion constraint busy_time_no_overlap (SCHEMA §4), which drizzle can't express
 * and drizzle-kit never touches.
 */
export const busyTimes = pgTable("busy_time", {
  id: pk(),
  boatId: uuid("boat_id").notNull().references(() => boats.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: BUSY_KINDS }).notNull(),
  tripBoatId: uuid("trip_boat_id").unique(),                  // one row per trip boat; its kind changes
  startsAt: ts("starts_at").notNull(),
  endsAt: ts("ends_at").notNull(),                            // the real end (shown)
  busyUntil: ts("busy_until").notNull(),                      // ends_at + the boat's turnaround (only the end is padded)
  expiresAt: ts("expires_at"),                                // holds only
  note: text("note"),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  foreignKey({ name: "busy_time_trip_boat_fk", columns: [t.tripBoatId, t.boatId],
    foreignColumns: [tripBoats.id, tripBoats.boatId] }).onDelete("cascade").onUpdate("cascade"),  // a boat swap moves the row
  index("busy_time_boat_starts_idx").on(t.boatId, t.startsAt),
  index("busy_time_busy_until_idx").on(t.busyUntil),
  index("busy_time_expires_idx").on(t.expiresAt).where(sql`${t.expiresAt} IS NOT NULL`),
  check("busy_time_kind_valid", oneOf(t.kind, BUSY_KINDS)),
  check("busy_time_range", sql`${t.endsAt} > ${t.startsAt} AND ${t.busyUntil} >= ${t.endsAt}`),
  check("busy_time_trip_link", sql`(${t.kind} IN ('QUOTE_HOLD','CHECKOUT_HOLD','PAYMENT_CLEARING','TRIP')) = (${t.tripBoatId} IS NOT NULL)`),
  check("busy_time_expiry", sql`(${t.kind} IN ('QUOTE_HOLD','CHECKOUT_HOLD')) = (${t.expiresAt} IS NOT NULL)`),
  // EXCLUDE busy_time_no_overlap lives in 0086 (drizzle can't express it; drizzle-kit never touches it).
]);

// boatRates.table.ts
/** A boat's price for a length of trip (0087 copied the old pricing tiers with their ids). */
export const boatRates = pgTable("boat_rate", {
  id: pk(),
  boatId: uuid("boat_id").notNull().references(() => boats.id, { onDelete: "cascade" }),
  unit: text("unit", { enum: RATE_UNITS }).notNull(),
  quantity: integer("quantity").notNull(),                    // 4 HOUR, 1 DAY, 1 WEEK
  ownerNetCents: cents("owner_net_cents"),                    // null: KOS's own boat, or not filled in yet
  guestPriceCents: cents("guest_price_cents").notNull(),
  guestPriceSetByStaff: boolean("guest_price_set_by_staff").notNull().default(false),   // rule 3.4: an owner's net never overwrites it
  label: text("label"),
  description: text("description"),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: smallint("sort_order").notNull().default(0),
  updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  unique("boat_rate_length_unique").on(t.boatId, t.unit, t.quantity), // serves boat_id lookups too (0102)
  check("boat_rate_unit_valid", oneOf(t.unit, RATE_UNITS)),
  check("boat_rate_quantity", sql`${t.quantity} > 0`),
  check("boat_rate_money", sql`${t.guestPriceCents} >= 0 AND coalesce(${t.ownerNetCents}, 0) >= 0`),
]);

// events.table.ts
/** One append-only history (merges booking_event and booking_status_history). */
export const events = pgTable("event", {
  id: pk(),
  tripId: uuid("trip_id").references(() => trips.id, { onDelete: "cascade" }),
  tripBoatId: uuid("trip_boat_id").references(() => tripBoats.id, { onDelete: "set null" }),
  inquiryId: uuid("inquiry_id").references(() => inquiries.id, { onDelete: "cascade" }),
  customerId: uuid("customer_id").references(() => customers.id, { onDelete: "cascade" }),
  ownerAccountId: uuid("owner_account_id").references(() => ownerAccounts.id, { onDelete: "cascade" }),
  boatId: uuid("boat_id").references(() => boats.id, { onDelete: "cascade" }),
  subjectUserId: uuid("subject_user_id").references(() => users.id, { onDelete: "cascade" }),  // role and settings changes
  type: text("type").notNull(),                               // EVENT_TYPES; migrated 'booking.*' and 'legacy.status_changed'
  actorKind: text("actor_kind", { enum: ACTOR_KINDS }).notNull(),
  actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
  channel: text("channel"),
  summary: text("summary").notNull(),                         // the timeline line
  content: text("content"),                                   // a note body or contact summary
  contactMethod: contactMethodEnum("contact_method"),
  before: jsonb("before"),
  after: jsonb("after"),
  data: jsonb("data"),                                        // ids (payment_id, refund_id, payout_id …), amounts, metadata
  createdAt: createdAt(),
}, (t) => [
  index("event_trip_idx").on(t.tripId, t.createdAt),
  index("event_inquiry_idx").on(t.inquiryId, t.createdAt),
  index("event_customer_idx").on(t.customerId, t.createdAt),
  index("event_owner_idx").on(t.ownerAccountId, t.createdAt),
  index("event_boat_idx").on(t.boatId, t.createdAt),
  index("event_type_idx").on(t.type),
  index("event_created_idx").on(t.createdAt),
  check("event_actor_kind_valid", oneOf(t.actorKind, ACTOR_KINDS)),
  check("event_has_subject", sql`num_nonnulls(${t.tripId}, ${t.inquiryId}, ${t.customerId}, ${t.ownerAccountId},
    ${t.boatId}, ${t.subjectUserId}) >= 1`),
]);

// messages.table.ts
/** Every email and text, keyed so nothing sends twice (rule 14.4). */
export const messages = pgTable("message", {
  id: pk(),
  dedupeKey: text("dedupe_key").notNull().unique(),
  channel: text("channel", { enum: MESSAGE_CHANNELS }).notNull(),
  template: text("template").notNull(),
  toAddress: text("to_address").notNull(),
  subject: text("subject"),
  data: jsonb("data").notNull(),                              // the template data, so a retry can re-render
  customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
  tripId: uuid("trip_id").references(() => trips.id, { onDelete: "set null" }),
  inquiryId: uuid("inquiry_id").references(() => inquiries.id, { onDelete: "set null" }),
  ownerAccountId: uuid("owner_account_id").references(() => ownerAccounts.id, { onDelete: "set null" }),
  status: text("status", { enum: MESSAGE_STATUSES }).notNull().default("SENDING"),
  attempts: integer("attempts").notNull().default(1),
  providerMessageId: text("provider_message_id"),
  error: text("error"),
  skippedReason: text("skipped_reason"),                      // 'no_sms_consent' | 'sms_opted_out' | 'no_recipient' | …
  redirectedTo: text("redirected_to"),                        // outside production
  sentAt: ts("sent_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index("message_trip_idx").on(t.tripId, t.createdAt),
  index("message_inquiry_idx").on(t.inquiryId, t.createdAt),
  index("message_retry_idx").on(t.status, t.updatedAt).where(sql`${t.status} IN ('FAILED','SENDING')`),
  check("message_channel_valid", oneOf(t.channel, MESSAGE_CHANNELS)),
  check("message_status_valid", oneOf(t.status, MESSAGE_STATUSES)),
]);

// jobRuns.table.ts
/** One row per scheduled job run: when it ran, and how it went. */
export const jobRuns = pgTable("job_run", {
  id: pk(),
  job: text("job").notNull(),
  startedAt: ts("started_at").defaultNow().notNull(),
  finishedAt: ts("finished_at"),
  ok: boolean("ok"),
  result: jsonb("result"),
  error: text("error"),
}, (t) => [index("job_run_job_idx").on(t.job, t.startedAt)]);

// legacyQuoteLinks.table.ts
/** Old /bookings/proposal/<token> links, so they still lead to the trip. */
export const legacyQuoteLinks = pgTable("legacy_quote_link", {
  token: uuid("token").primaryKey(),
  tripId: uuid("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
});
```

**Not in the TS schema.** The helper tables `rebuild_booking_map`,
`rebuild_payment_map` and `rebuild_log` (§8.2). They're created and dropped by custom
migrations, and drizzle never sees them.

---

## 4. The `busy_time` constraint

It is written into 0086 by hand. `btree_gist` has been installed since 0056.

```sql
ALTER TABLE "busy_time" ADD CONSTRAINT "busy_time_no_overlap"
  EXCLUDE USING gist ("boat_id" WITH =, tstzrange("starts_at", "busy_until", '[)') WITH &&);
```

- **No WHERE clause.** Every row blocks, so expired holds must be deleted before a new
  row goes in. `holdTripDates` deletes them inside the booking transaction, and the
  sweeper does too.
- **Stored, not computed.** `busy_until` is written by the app.
  `timestamptz + interval` is STABLE, not IMMUTABLE, so it can't go inside the
  constraint or a generated column.
- **Ranges.** They are half-open (`[)`), so `starts_at` = the previous row's `busy_until`
  is allowed.
- **Trip boats.** A trip boat's row moves with it. The composite FK
  `(trip_boat_id, boat_id) → trip_boat(id, boat_id) ON UPDATE CASCADE` re-checks the
  constraint on a boat swap.
- **Stage to kind.** The table is ARCHITECTURE 5.1.
- **Imported calendar events.** They stay in `boat_external_calendar_event`. The app
  checks them (ARCHITECTURE 5.3).

---

## 5. Existing tables

| Table | Verdict | Change (TS and 0085, unless marked 0087, 0088, 0089, 0094, 0096, 0098, 0100, 0102 or 0104) |
|---|---|---|
| `boat` | kept, changed | <ul><li>**Adds:**<ul><li>`region_id text` FK `region` restrict, null</li><li>`cleaning_fee_cents bigint` (CHECK ≥ 0)</li><li>`operating_start_minute smallint`, `operating_end_minute smallint`: minutes after local midnight, both null = no limit. CHECK `boat_operating_hours`: both null, or `0 ≤ start < end ≤ 1440`.</li><li>`advance_notice_hours integer` (CHECK ≥ 0)</li><li>`feed_token_version integer NOT NULL DEFAULT 1`</li></ul></li><li>**In 0087, after the backfill:** `markup_percent` becomes `NOT NULL DEFAULT 15` (the 0..50 CHECK is kept), and CHECK `boat_live_requires_region`: `NOT active OR region_id IS NOT NULL`.</li><li>**Dropped in 0088:** `deposit_amount`, `cleaning_fee`, `currency`, `timezone`, `advance_booking_days`.</li><li>**In 0089:** `location` becomes `geometry(Point,4326)`, the type the TS has (§6).</li><li>**Dropped in 0094:** `showers`, `range`, `available_destinations`, `special_instructions`, `minimum_charter_days`, `crew_required`, `crew_included` (empty, or true on every boat: every boat comes with its captain and crew).</li><li>**Dropped in 0098:** `owner_approval` (0091's Ask or Pre-approved) with its checks: every booking asks the owner.</li><li>**Dropped in 0100:** `average_rating`, `total_reviews` (never set; the site shows Google reviews).</li><li>**In 0104:** `featured` becomes `NOT NULL` (an empty one is set to false first), and `boat_markup_range` is `markup_percent BETWEEN 0 AND 50` without its `IS NULL OR` (the column is NOT NULL since 0087).</li><li>`capacity` is the legal passenger limit (3.5). `listing_status` and its CHECK stay. Only the review queue screen goes.</li></ul> |
| `app_setting` | kept, grows | <ul><li>**Adds (integers, NOT NULL, with defaults and range CHECKs):**<ul><li>`deposit_bps` 5000 (0..10000)</li><li>`balance_due_days` 7 (0..60)</li><li>`quote_hold_hours` 48 (1..336)</li><li>`balance_reminder_days` 3 (0..30)</li><li>`not_confirmed_alert_hours` 48 (1..336)</li><li>`broker_max_discount_bps` 1000 (0..10000); dropped with its CHECK in 0094 (brokers may not discount since 2026-11-03)</li><li>`price_rounding_cents` 500 (1..10000)</li></ul></li><li>CHECK `app_setting_service_fee_range` (0..2000) on the existing `service_fee_bps`.</li><li>0086 inserts row 1 if it's missing, and sets `service_fee_fixed_cents = 0`. 0088 drops that column.</li><li>0109 adds the welcome email (rule 14.6): `welcome_email_on_at` (timestamptz, null while it's off; only people who sign up after it get one) and `welcome_offer_id` (FK `offer` restrict, null: no code).</li><li>0111 adds `welcome_email_words` (jsonb, null: the words in `domain/welcome-email.ts`), every word of it the team can change.</li><li>0113 adds `brand_voice` (jsonb, null: `DEFAULT_VOICE` in `features/marketing/domain/brand.ts`), what Idea Studio writes like.</li></ul> |
| `add_on` | kept, changed | Adds `default_cost_cents bigint` (≥ 0) and `vendor text`. 0104 adds CHECK `add_on_default_price`: `default_price_cents` ≥ 0, as the cost has. |
| `boat_add_on` | kept, changed | Adds `cost_cents bigint` (≥ 0). 0102 drops `boat_add_on_boat_idx` (the unique key on `boat_id, add_on_id` covers it). 0104 adds CHECK `boat_add_on_price`: `price_cents` ≥ 0, as the cost has. |
| `captain_profile` | kept, changed | Adds `default_trip_cost_cents bigint` (≥ 0). 0100 drops the wish-list fields nothing reads or writes: `emergency_contact_name`, `emergency_contact_phone`, `city`, `state`, `zip` (with `captain_profile_location_idx`), `license_image_url`, `certifications`, `specialties`, `languages`, `bio`, `preferred_boat_types`, `availability`, `agreement_signed`, `agreement_signed_at` and `total_trips_completed` (always 0; the captain's page counts real trips). 0102 drops `captain_profile_license_expiry_idx` (the expiry is only read, never searched on). |
| `review` | dropped in 0100 | Added `trip_id uuid` FK `trip` set null, with `review_trip_idx`; 0088 dropped `booking_id`. No rows and no code: the site shows Google reviews. |
| `inbound_email` | kept, changed | Adds `inquiry_id uuid` FK `inquiry` set null, with `inbound_email_inquiry_idx`. 0088 drops `deal_id`. 0094 drops `received_at` (always the same as `created_at`). 0102 drops `inbound_email_parse_status_idx` (nothing filters on it). |
| `user` | kept, changed | Adds `two_factor_enabled boolean NOT NULL DEFAULT false` (unused since 2026-11-02). 0088 drops `marketing_emails_enabled` (moved to customer consent) and `stripe_customer_id` (moved to customer). 0094 drops `two_factor_enabled`, `username` (with its unique key and `user_search_username_idx`), `email_notifications` and `sms_notifications` (and the `NotificationPreference` enum), and `address`, `state`, `postal_code`, `country` (`city` and `bio` stay), plus the indexes `email_idx` (a duplicate of the unique key) and `user_search_name_idx`. 0096 adds `first_signed_in_at timestamptz` (null: never signed in), which isn't one of Better Auth's user fields. 0100 drops `terms_accepted_at` and `privacy_policy_accepted_at` (nothing ever set them). 0102 drops `status` with `status_idx` and the `UserStatus` enum: only the default was ever written, and `banned` switches a login off. |
| `session` | kept, changed | Adds `two_factor_verified_at timestamptz` (unused since 2026-11-02; 0094 drops it). |
| `blog_post` | kept, changed | 0094 drops `blog_post_slug_idx` (a duplicate of the unique key) and the author, featured, category and created indexes; `blog_post_status_idx` and `blog_post_published_idx` stay. |
| `owner_account`, `owner_account_member`, `owner_account_invite`, `crew_profile`, `boat_make`, `boat_model`, `marketing_campaign`, `stripe_event`, `boat_external_calendar`, `boat_external_calendar_event`, `account`, `auth_verification`, `rate_limit` | kept as is | 0087 rewrites `marketing_campaign.audience` to the new customer sources (§8.13). 0102 drops the campaign status `CANCELLED` (cancelling a schedule makes it a draft again), the owner payout method `OUTSIDE_APP` (`owner_payout.method` is text and keeps it), and `boat_model_make_idx` and `stripe_event_type_idx`. `rate_limit` also counts, for every server together, what a stranger may try: the website's forms, the news sign-up, texted codes, sign-ups, owner invites and the answer link's note to KOS (`shared/lib/auth/try-limit.ts`; the key starts `try:` and holds only a hash of who or what is trying). 0109 adds to `marketing_campaign`: `offer_id` (FK `offer` restrict, partial index `marketing_campaign_offer_idx`), the code its email shows; `planned_for` (date), the day a draft is planned for, which sends nothing; and what Resend counted, in people: `delivered_count`, `opened_count`, `clicked_count`, `bounced_count`, `complained_count`, `unsubscribed_count` and `results_at`, all null until it has answered and always written together. |
| `payment` | replaced | Renamed `legacy_payment` (0084), copied into `payment`, `refund` and `dispute`, dropped in 0088 |
| `owner_payout` | replaced (same ids) | Renamed `legacy_owner_payout` (0084), copied into the new `owner_payout`, dropped in 0088 |
| `boat_pricing_tier` | replaced (same ids) | → `boat_rate`, dropped in 0088 |
| `boat_blocking` | replaced | → `busy_time` (current and future rows), dropped in 0088 |
| `marketing_contact` | replaced | → `customer`, dropped in 0088 |
| `booking`, `booking_group`, `booking_pricing`, `booking_ops`, `booking_status_history`, `booking_event`, `booking_expense_line`, `booking_crew` | dropped in 0088 | → `trip`, `trip_boat`, `trip_line`, `trip_cost`, `trip_boat_crew`, `event`, `inquiry`, `customer`, `commission` |
| pg enums | dropped in 0088 | `BookingType`, `BookingStatus`, `BookingSource`, `BookingExpenseCategory`, `BookingExpenseLineSource`, `PaymentStatus`, `PaymentType`, `PaymentMethodType`, `PayableType`, `BlockingType`, `OwnerPayoutStatus`, `timezone` |

---

## 6. Migration files and drizzle-kit rules

| File | Kind | Owner | First line | What |
|---|---|---|---|---|
| `0084_legacy-rename.sql` | `--custom` | W1-A | `-- kos:tx-group rebuild` | Renames the two tables and every constraint and index on them (§7.1) |
| `0085_trip-core.sql` | generated | W1-A | `-- kos:tx-group rebuild` (added by hand after generating) | New tables, new columns, CHECKs, indexes |
| `0086_trip-core-custom.sql` | `--custom` | W1-A | `-- kos:tx-group rebuild` | The EXCLUDE, the region seed, the `app_setting` row (§7.3) |
| `0087_rebuild-data.sql` | `--custom` | W1-B | `-- kos:tx-group rebuild` | Helper tables, the data copy, verification, late constraints (§8, §9, §7.2) |
| `0088_drop-legacy.sql` | `--custom` | W4-2 | `-- kos:tx-group drop-legacy` | Drops (§12) |
| `0089_boat-location-srid.sql` | `--custom` | after W4 | (none) | `boat.location` becomes `geometry(Point,4326)` |
| `0090_kos-fleet.sql` | `--custom` | portals wave 0 | (none) | Data only: the house owner record becomes "KOS fleet"; Greece is switched off if it has no boats |
| `0091_owner_answer.sql` | generated, backfills added by hand | portals wave 3 | (none) | The owner's answer (PORTALS 12.1), nine columns: `trip_boat.owner_asked_at`, `owner_answer_due_at`, `owner_declined_at`, `owner_decline_reason`, `owner_answered_via`; `boat.owner_approval` (`ASK` default, or `PRE_APPROVED`); `app_setting.owner_answer_hours` (24, 2–72); `owner_account.sms_consent_at`, `sms_opted_out_at`. The OKs already recorded become `PHONE`, and every KOS fleet and Instant Book boat `PRE_APPROVED`, between the columns and their CHECKs. `owner_confirmation_note` stays nullable and is now optional in code. Snapshot rebaselined with `schema-sync rebaseline 0091`. |
| `0092_boat_insurance_document.sql` | generated | portals wave 4 | (none) | `boat.insurance_document_url` (text, null): the policy document an owner or staff uploads on the boat's Listing (PORTALS 4.2), in the app's upload storage (ImageKit). Snapshot rebaselined with `schema-sync rebaseline 0092_boat_insurance_document`. |
| `0093_commission_lock.sql` | generated, a backfill added by hand | portals wave 5 | (none) | Commission locking and payouts (PORTALS 10.1 rows 34–35): `commission.locked_at` (timestamptz: the trip was Completed or Cancelled, so it's no longer an estimate), `payable_on` (date, region-local, set when locked) and `paid_via` (`ZELLE` or `PAYROLL`; null on spreadsheet history). Paid rows get `locked_at = paid_at` between the columns and the CHECKs `commission_paid_locked` (paid ⇒ locked), `commission_via_paid` (a via only when paid) and `commission_paid_via_valid`. Snapshot rebaselined with `schema-sync rebaseline 0093`. |
| `0094_schema_cleanup.sql` | generated, checked by hand | tidy-up before Batch 3 | (none) | Drops what nothing reads or writes (SCHEMA-REVIEW section 5): the `two_factor` table (without CASCADE); `trip.currency` and `region.currency` with `trip_currency_usd` and `region_currency_usd`; `trip_boat.rate_id` (the CHARTER line's `rate_id` stays); the `user` and `session` columns in §5; `broker.payout_method` and `stripe_account_id` with `broker_payout_method_valid` and the unique key (`is_team` says payroll or Zelle); the seven `boat` columns in §5; `inbound_email.received_at`; `app_setting.broker_max_discount_bps` with `app_setting_broker_max_discount_range`; the `NotificationPreference` enum; and the indexes `email_idx`, `user_search_name_idx`, `user_search_username_idx`, `blog_post_slug_idx`, `blog_post_author_idx`, `blog_post_featured_idx`, `blog_post_category_idx` and `blog_post_created_idx`. It ships with the code that stopped using them (rule 8 below). |
| `0095_customer_broker.sql` | generated, backfills added by hand | Batch 3 | (none) | Each client belongs to their broker: `customer.broker_id` (FK `broker` restrict, null = KOS's own guest) with the partial `customer_broker_idx`, and `trip.brought_by_broker_id` is dropped with its FK (a trip's commission follows who it is assigned to). A broker here is an outside record whose login isn't an admin's: the team, admins included, never earns. Between the column and its FK and index, in order: (1) who brought a trip stays in its history: each trip with a broker in that column and no `trip.brought_by_set` event naming them gets one (SYSTEM, "Brought in by <broker>", dated when the trip was made); (2) a guest is linked when exactly one broker's work names them (trips that broker brought, leads their login logged) and that broker has a login and isn't the guest. Only outside records whose login isn't an admin's count, on both trips and leads, so what the KOS team brought or logged never blocks a broker's client. An outside agent with no login still counts: they can't be linked, so a guest they also served stays KOS's. A broker who is no longer active keeps their clients; (3) a client's trips their broker brought, and the leads their login logged, are assigned to that broker; (4) any trip or lead assigned to someone who isn't an admin and isn't the guest's own broker becomes Unassigned, and so does a client's trip their broker didn't bring (KOS's older trips stay KOS's); (5) an OWED commission is cancelled when it is the team's (a team record, or a record whose login is an admin's), noted "Cancelled: the KOS team doesn't earn commission", or when the trip isn't assigned to that broker, noted "Cancelled: the trip isn't assigned to this broker". A PAID one is never touched, and nor is a fixed amount (`rate_bps` null: only the old spreadsheet wrote them): it stays owed, and the app locks it when its trip closes so staff can mark it paid. Together, (2), (4) and (5) mean a guest whose trips or leads name more than one broker stays KOS's: the trips each of those brokers brought become Unassigned and their unpaid commission is cancelled. A super admin can give such a trip back to a broker who still takes work: link the guest to them, then assign them the trip, and its commission comes back at the rate frozen on it. Apart from those events it logs nothing, as 0091 and 0093. Each step finds its rows by data and is safe to run again. Snapshot rebaselined with `schema-sync rebaseline 0095_customer_broker`. |
| `0096_first_signed_in.sql` | generated, a backfill added by hand | Batch 5 | (none) | A login's first sign-in, kept for good: `user.first_signed_in_at` (timestamptz, null). The app writes it once, when Better Auth makes a login's first session any way in (`markFirstSignInHook` in `auth.ts`, skipped for an impersonated session), and nothing clears it; `features/users/sign-in-state.ts` reads it first, so a code-only guest whose confirmed email or phone is changed, with no session left, doesn't read "never signed in" again. It's kept out of Better Auth's `additionalFields`, so Better Auth's schema check, its sign-in answers and the iPhone app don't change. The backfill marks every login that reads today as having signed in (an account row of any kind, a confirmed email or phone, or a session), dated by its first session, else when it was made (a guess), so no login reads differently afterwards: on a branch of the trial, 288 logins, all marked, 0 changed. The trial has no login marked only by a confirmed phone or a session, so `test/db/first-sign-in-backfill.test.ts` runs the UPDATE as written on one login per mark (an account row, a confirmed email, a confirmed phone, a session, none) and one already marked, and rolls it back. Safe to run again. |
| `0097_chat.sql` | generated | trip messaging (2026-11-07) | (none) | Messages on a trip (§14, ARCHITECTURE 7.1): `chat_conversation` (one per trip for now: `trip_id` unique, FK cascade; `created_at`, `last_message_at`; each side's read mark, `guest_read_at` and the team's shared `team_read_at`; and when each side was last emailed, `guest_nudged_at` and `team_nudged_at`) and `chat_message` (`conversation_id` FK cascade; `sender` GUEST, TEAM or UPDATE with the CHECK `chat_message_sender_valid`; `author_user_id` FK `user` set null, none on an update; `body` with the CHECK `chat_message_body_length` 1 to 4,000 characters; `created_at`; index `chat_message_conversation_idx` on (conversation_id, created_at)). New tables only: no backfill, nothing else changes. Every table has a primary key, which is all Neon Realtime needs. Deleting a trip deletes its conversation and lines; deleting a login keeps its messages with no author. |
| `0098_no_pre_approved.sql` | generated | Batch 8 (2026-11-10) | (none) | Every booking asks the owner (BUSINESS-RULES 6.3, Luke's B21, B22, B33, B36): drops `boat.owner_approval` with its checks `boat_owner_approval_valid` and `boat_instant_book_pre_approved`. No data moves: owner answers already on trips stay, `trip_boat.owner_answered_via = 'AUTO'` included (two trial trips, KOS-1006 and KOS-1007). Applied to the trial (`dev`) 2026-11-10. |
| `0099_payout_release.sql` | generated, the basis default set by hand | Batch 9 (2026-11-10) | (none) | Money out waits for a super admin (BUSINESS-RULES 2.6, 11.2, 11.9; Luke's B37, B39, B42). `trip_boat.owner_pay_released_at` (timestamptz) and `owner_pay_released_by_user_id` (FK `user` set null): a super admin's Release, which stands while `owner_pay_set_at` isn't later. `owner_account.approved_zelle_contact`, `approved_stripe_account_id`, `approved_bank_last4` (text), `payout_approved_at` (timestamptz) and `payout_approved_by_user_id` (FK `user` set null): what a super admin approved last; a Zelle or bank that differs waits. `commission.basis` (text NOT NULL, `TRIP_PRICE` or `KOS_KEEPS`, CHECK `commission_basis_valid`): what the rate is a share of. The column is added with default `KOS_KEEPS`, so every row already written keeps its basis, then the default becomes `TRIP_PRICE`. Nothing is released or approved by it. On a branch of the trial: the one commission row (cancelled) is `KOS_KEEPS`; `db:schema-check` no diff, no drift. Applied to the trial (`dev`) 2026-11-10. |
| `0100_unused_schema.sql` | generated, a data guard added by hand | the clean-up after the people and roles plan (2026-11-10) | (none) | Schema nothing reads or writes (SCHEMA-REVIEW section 5, "Your call"; Aidan's "get rid of ... any schema", 2026-11-09): the `review` table (without CASCADE), `boat.average_rating` and `total_reviews`, `user.terms_accepted_at` and `privacy_policy_accepted_at`, and the captain profile's wish-list fields with `captain_profile_location_idx` (§5). Its first statement refuses the whole run when any of them holds data (a review, a rating, a terms date, a captain detail), so a database with real data keeps it until someone decides. On the trial all of them were empty. Applied to the trial (`dev`) 2026-11-10. |
| `0101_terms_accepted.sql` | generated | terms acceptance (2026-11-10) | (none) | Agreeing to the terms is recorded per trip (SCHEMA-REVIEW 4.9, BUSINESS-RULES 8.7): `trip.terms_accepted_at` (timestamptz), `terms_version` (text: `TERMS_VERSION` in `shared/domain/terms.ts`, the terms page's effective date, `2025-05-22` today), `terms_accepted_by_user_id` (FK `user` set null), `terms_accepted_ip` and `terms_accepted_user_agent` (text, null when the request didn't carry them), with CHECK `trip_terms_pair` (a time has a version, and the other way round). Written once per trip by `recordTermsAccepted`, never overwritten. No backfill: no tick was ever kept, so existing trips stay empty and their guest is asked at the next payment. On a branch of the trial: `db:schema-check` no diff. Applied to the trial (`dev`) 2026-11-10. |
| `0102_unused_values.sql` | generated, a data guard added by hand | clean-up (2026-11-10) | (none) | Values and indexes nothing uses (SCHEMA-REVIEW 4.6 and section 5): `user.status` with `status_idx` and the `UserStatus` enum; the campaign status `CANCELLED` and the owner payout method `OUTSIDE_APP` (both pg enums rebuilt without them); the commission role `WORKED` (`commission_role_valid` becomes `BROUGHT` only); the indexes `boat_rate_boat_idx`, `boat_add_on_boat_idx` and `boat_model_make_idx` (each a unique key's leading column), and `stripe_event_type_idx`, `inbound_email_parse_status_idx` and `captain_profile_license_expiry_idx` (no query filters or sorts on them). The first statement refuses the run if any row holds a value that goes (prod's one INACTIVE login, for one). |
| `0103_trip_booked_at.sql` | generated, a backfill added by hand | finance clean-up (2026-11-17) | (none) | When a trip was booked: `trip.booked_at` (timestamptz, null), the moment it last became Reserved from a request or a quote. `reserveIfPaid` writes it and reopening clears it; until now it was only in the `trip.stage_changed` event's JSON. With `trip_booked_idx` and two CHECKs: `trip_booked_at` (a Reserved, Confirmed or Completed trip has one) and `trip_not_booked_yet` (a Requested or Quoted trip has none; Lost and Cancelled may hold either). The backfill sits between the column and the CHECKs. A booked trip takes, in order: its last move into Reserved from an open stage after its last reopen, the old app's first `legacy.status_changed` to `BOOKED`, its first succeeded payment, its pay-later time, its `created_at`. A lost or cancelled trip takes only the first two and may stay empty. Also drops `trip.channel`'s default `'OTHER'`: every writer names the channel. |
| `0104_small_constraints.sql` | generated, a data guard and a backfill added by hand | finance clean-up (2026-11-17) | (none) | Three small things the schema's own rules already say (SCHEMA-REVIEW section 5): `boat.featured` becomes `NOT NULL` (an empty one is set to false first); `boat_markup_range` loses its `IS NULL OR` on a NOT NULL column; `add_on_default_price` and `boat_add_on_price` hold the two add-on prices at ≥ 0, as their cost columns are. The first statement refuses the run if an add-on price is below zero. |
| `0105_trip_figures.sql` | generated | finance (2026-11-17) | (none) | A trip's money, kept: `trip_figures`, one row per trip (`trip_id` is its key, FK `trip` cascade) holding what `shared/money` works out for it, so reports can add trips up in SQL: when it sails, the guest's side, KOS's side, and `rules_version`. One CHECK, `trip_figures_payment_status_valid`; indexes `trip_figures_sails_on_idx` and `trip_figures_owing_idx` (rows with a balance). `trip.figures_stale_at` (timestamptz, default `now()`, null when the row is current) with the partial index `trip_figures_stale_idx`. The table starts empty and the default stamps every existing trip, so all of them are behind until the refresh fills it. |
| `0106_company_entries.sql` | generated | finance (2026-11-17) | (none) | Money not tied to a trip: `company_entry` (other income and overhead as dated rows; a mistake is voided by a negative row pointing at it through the unique `voids_entry_id`, never edited) with `company_entry_occurred_idx`, and `company_recurring` (an amount that repeats every month from `starts_on` up to, not including, `ends_on`, both the 1st of a month; nothing posts it). Each has the kind list, the category-fits-its-kind CHECK and a 1 to 120 character label. Both start empty. |
| `0107_booking_source.sql` | generated, two remaps added by hand | dashboard (2026-11-19) | (none) | Where the business came from, on Luke's list: `trip.channel` and `inquiry.channel` become `source` (`BOOKING_SOURCES`: `DIRECT`, `REFERRAL`, `BROKER`, `WEBSITE`, `GOOGLE`, `PHONE`, `INSTAGRAM`, `BOATSETTER`, `GETMYBOAT`, `BACH`, `OTHER`), their CHECKs `trip_source_valid` and `inquiry_source_valid`. The contact methods `TEXT`, `EMAIL`, `WHATSAPP` and `WALK_IN` become `DIRECT`. A trip 0087 filed under `WEBSITE` or `OTHER` takes its old sheet's `sourceOverride` back from its `trip.migrated` event (the first non-blank one in member order) when it names Direct, Broker, GMB (GetMyBoat), Google or Bach. Marketplaces (no service fee): Boatsetter, GetMyBoat and Bach. `event.channel` and `message.channel` are unrelated and unchanged; an old event's JSON may still name a folded value, which `sourceLabel` words. |
| `0108_marketing_offers.sql` | generated | offers (2026-12-23) | (none) | Discount codes (BUSINESS-RULES 4.4 to 4.10). A new Postgres schema, `marketing`, with `marketing.offer` (its code, unique; a percent or an amount off the charter, exactly one; the smallest charter an amount works on; who may use it; its days, limit and website switch) and `marketing.offer_guest` (the customers of an offer made for picked guests; both FKs cascade). `trip.offer_id` (FK `offer` restrict, partial index `trip_offer_idx`) is the code on a trip: a use is counted from it, never stored. `trip_line.offer_id` (FK `offer` restrict) marks the code's own `DISCOUNT` line, one a trip (`trip_line_one_offer_idx`) and only on that kind (`trip_line_offer_kind`); a hand discount has none. Additive, no backfill: both tables start empty and both columns null. On `dev` and prod since 2026-12-23. |
| `0109_marketing_campaigns.sql` | generated | campaigns (2026-12-23) | (none) | Campaigns with a code, a calendar and results (BUSINESS-RULES 4.10, 14.6 and 14.7). `marketing_campaign` gains `offer_id` (FK `marketing.offer` restrict, so an offer in a campaign can't be deleted; partial index `marketing_campaign_offer_idx`), `planned_for` (date), six counts in people (`delivered_count`, `opened_count`, `clicked_count`, `bounced_count`, `complained_count`, `unsubscribed_count`) and `results_at`. `app_setting` gains `welcome_email_on_at` and `welcome_offer_id` (FK `marketing.offer` restrict). Additive, no backfill: every new column starts null, so campaigns sent before it show no results until Resend is asked, and the welcome email is off. On `dev` and prod since 2026-12-23. |
| `0110_marketing_social_posts.sql` | generated | social posts (2026-12-23) | (none) | The social posts the team plans (BUSINESS-RULES 14.8): one new table, `marketing.social_post` (a title for the team; one or more channels, each on the list; a day, and minutes past midnight or none; a caption and a picture; `campaign_id`, FK `marketing_campaign` set null, so deleting a draft keeps its posts; `published_at`, set by hand; `created_by_user_id`), with `social_post_day_idx` and the partial `social_post_campaign_idx`. It touches no other table and starts empty. On `dev` and prod since 2026-12-23. |
| `0111_welcome_email_words.sql` | generated | welcome email (2026-12-24) | (none) | The welcome email's words, the team's to change (BUSINESS-RULES 14.6): `app_setting.welcome_email_words` (jsonb), null while they're the ones in `domain/welcome-email.ts`. Additive, no backfill. On `dev` since 2026-12-24, not on prod yet. |
| `0112_marketing_texts.sql` | generated | offers by text (2026-12-24) | (none) | Texts that go with campaigns, and guests' own texts (BUSINESS-RULES 14.1, 14.9). `customer.marketing_sms_consent_at`, `_source` and `_phone`: the yes to offers by text, all three set or none (`customer_marketing_sms_consent_set`). `message.campaign_id` (FK `marketing_campaign` set null; one text per campaign and customer, `message_campaign_customer_idx`) and `message.delivered_at`. `marketing_campaign.text_body` (blank: no text), `text_recipient_count`, `text_due_at` and `text_finished_at` (never without a due time). `chat_message.by_text`: it came in as a text. Additive, no backfill. **It must be on the live database before the code that reads it: every insert names every column.** On `dev` since 2026-12-24, not on prod yet. |
| `0113_idea_studio.sql` | generated | Idea Studio (2026-12-24) | (none) | Idea Studio, publishing through Buffer and the AI's use (BUSINESS-RULES 14.8 and 14.10). Three new tables: `marketing.idea` (what a run came up with, saved or not, and the post or campaign made from it), `marketing.social_post_share` (one planned post on one account through Buffer, unique per post and channel, written before Buffer is asked) and `ai_use` (one request to the AI: who, for what, how it ended and its tokens, never the words; the daily limits count it). `social_post.format` and `visual`, `app_setting.brand_voice`. Additive, no backfill. **It must be on the live database before the code that reads it: `app_setting` is read whole.** On `dev` since 2026-12-24, not on prod yet. |
| `0114_regions_as_rows.sql` | generated, the months and three regions added by hand | regions (2026-12-25) | (none) | Regions are rows staff add in Settings > Regions, not a fixed list (BUSINESS-RULES 1.5). Drops the CHECK `region_id_valid`, which named the four ids. Adds `region.season_from` and `season_to` (smallint, the first and last month boats go out; both empty: all year), with CHECK `region_season_months` (both or neither, each 1 to 12; from 11 to 4 runs over New Year); the unique index `region_name_idx` on `lower(name)`; and the CHECKs `region_id_slug` (lowercase letters, digits and single hyphens) and `region_name_set` (not blank). Sets the months Idea Studio had in its code: Chicago May to September, Connecticut and Greece May to October; Miami stays empty. Adds `hamptons`, `bahamas` and `dominican-republic`, switched off. **It must be on the live database before the code that reads it: the region list reads the two new columns. The three new regions stay off until that code is live: the code before it breaks on List your boat for a region it doesn't know.** Not on prod yet. |

**Numbering.** The folder holds 111 files, 0000 to 0114. Four numbers are skipped:
0029, 0037, 0043 and 0044. Nothing is missing. 0058 and 0059 have no snapshot in `meta/`. The journal lists the
files that exist, and the runner goes by the journal.

The runner (ARCHITECTURE 12.1) applies 0084–0087 as **one transaction**. A failed check
anywhere rolls back the rename too. 0088 is a group of its own (`drop-legacy`), so it
lands whole or not at all. On `dev`, W1-B applies the group once, at the end of
wave 1. Until then every run is on a throwaway branch.

**0089.** 0000 made `boat.location` `geometry(point)`, which is SRID 0 and takes a point
of any SRID. The TS says SRID 4326, and every write sets it, so 0089 changes the type
only (`USING ST_SetSRID("location", 4326)`); `boat_spatial_idx` is rebuilt with it. It
first RAISEs, listing up to 20 boats, if a point has an SRID other than 0 or 4326, or
coordinates that can't be longitude and latitude (x outside ±180, y outside ±90, as
metres from an old import would be): relabelling it would misread its coordinates. A
point with lat and lng swapped still passes when both fit. One file, one transaction, no
group. On prod it follows 0088 in the cutover's one run (§13).

**Stopping before 0088.** `--through <tag>` stops the runner after that file, on any
target. It refuses a tag inside a tx-group, so a group never lands in part. 0088 and
every file after it are in the journal, so a run without `--through` applies them too.
`--through 0087_rebuild-data` applies the rebuild and holds the rest back, which the
rehearsal (§11) and the cutover (§13) need: the report and `after-rebuild.ts` read
`rebuild_log` and the legacy tables, and 0088 drops them. A file added later gets a
later journal time, and the runner applies pending files in journal order, so
`--through 0091_x` would apply 0088 to 0090 first. The runner refuses a `--through` run
that would apply the `drop-legacy` group unless `--include-drop` is passed. On prod it
refuses a run without `--through` the same way, so a forgotten flag at the cutover
applies nothing instead of dropping the legacy tables before the report (§13); on any
other database a run without `--through` goes to the end, which the rehearsal uses.

**Generating with drizzle-kit, which can't be answered interactively here**
1. **No add and remove together.** Never add and remove tables or columns in the same
   `generate`. That pair is what triggers the rename prompt. So: 0084 is a TS rename
   only (`--custom` + re-baseline), and 0085 is additions only.
2. **No new pg enums.** Use text + CHECK (§1), so no `ADD VALUE` ordering.
3. **Late constraints.** A CHECK or NOT NULL that existing rows would fail is left out of
   the TS when 0085 is generated. The constraint goes into 0087 after its backfill, then
   into the TS, then `schema-sync rebaseline 0087`. Today there are two:
   `boat_live_requires_region` and `boat.markup_percent NOT NULL`.
4. **Things drizzle can't express** (the EXCLUDE, seeds, data) go in custom files.
5. **Re-baselining.** `generate --custom` copies the previous snapshot, which was
   checked in the drizzle-kit 0.31 source. So after every custom file, run
   `npx tsx database/scripts/schema-sync.ts rebaseline <tag>`. It writes
   `generateDrizzleJson(schema)` (from `drizzle-kit/api`) into
   `meta/<tag>_snapshot.json`, keeping that file's `id` and `prevId`.
6. **Checking.** `npm run db:schema-check` runs `schema-sync check` and
   `schema-sync drift`.
   - `check`: `generateMigration(lastSnapshot, generateDrizzleJson(schema))` must be
     empty.
   - `drift` is advisory: `pushSchema` against `DATABASE_URL` (or `--url-env <NAME>`),
     for the `public` and `marketing` schemas, on a session that can't write, filtered to skip `rebuild_*` and the PostGIS tables.
     It prints what push would run and applies nothing. It refuses the prod host.
   - **Known noise**, which drift filters out and names apart:
     - a constraint push would drop and re-add under the same name, when the database's
       copy already says the same
     - `boat.location`'s type. drizzle-kit drops the SRID and the case of
       `geometry(Point,4326)`, so push wants to re-set it on every run. drift filters
       that line when the database has exactly `geometry(Point,4326)`, as every database
       at 0089 does, and shows it as drift otherwise.
   - push compares CHECKs by name only, so drift compares their bodies itself and lists
     any that differ. Anything else is a bug.
   - So after 0089, drift on a migrated database prints nothing real: the noise lines,
     then "No drift." That's what `dev` printed on 2026-10-23. Before 0089 the
     column is `geometry(point)`, and the location line shows as drift.
7. **If `generate` still prompts:** stop, re-baseline the previous snapshot from the TS
   state it should have had, and generate again.
8. **Better Auth's tables** (`user`, `session`, `account`, `auth_verification`,
   `rate_limit`). Better Auth checks the Drizzle tables against its own config before every
   auth call, page loads included, and TypeScript catches neither side. So a Better Auth
   table can't gain a required column without a default, and a column Better Auth writes
   (an `additionalFields` entry or a create hook) leaves `auth.ts` and the table in the
   same change, shipped with its migration, as `username` did in 0094.
9. **Testing a file that isn't applied yet.** The DB tests run on a throwaway branch made
   from `dev`, which doesn't have the new file. Apply it to that branch first:
   `npx tsx database/scripts/migrate.ts --url-env <NAME>` with the branch's connection
   string in `<NAME>`, then `schema-sync drift --url-env <NAME>`, then `npm run test:db`
   with `<NAME>` unset: the tests refuse a database that a second variable names.
   Only after that does `npm run db:migrate:dev` put it on `dev`. Production gets it
   with the release that carries it: the live build runs `migrate.ts deploy` before the
   new code is live (`docs/WORKING-TOGETHER.md`, "Going live"), so the file only adds.
10. **A data migration that changes a money input stamps the trips it touches.** A trip's
    stored figures (`trip_figures`, ARCHITECTURE section 2) are worked out again only
    when `trip.figures_stale_at` is set, and `lockTrip` is what sets it in the app. So a
    file that changes a row of the nine money tables (`trip`, `trip_boat`, `trip_line`,
    `trip_cost`, `payment`, `refund`, `dispute`, `commission`, `owner_payout`), or what a
    trip's figures read beside them (a region's `timezone`, a boat's `region_id` for a
    trip with no region, an owner account's `is_house`), ends with
    `UPDATE trip SET figures_stale_at = now() WHERE …` for the trips affected. Then
    `npm run db:figures` works them out (on prod, the 15-minute `trip-figures` step).
    No migration writes a row of `trip_figures`, and none assumes it is filled.

---

## 7. Custom DDL

### 7.1 `0084_legacy-rename.sql`

```sql
-- kos:tx-group rebuild
-- The old payment and payout tables step aside, so the new tables can take their names.
-- Index and PK/unique names are global to the schema, so every name on them gets a legacy_ prefix.
ALTER TABLE "payment" RENAME TO "legacy_payment";
--> statement-breakpoint
ALTER TABLE "owner_payout" RENAME TO "legacy_owner_payout";
--> statement-breakpoint
DO $rename$
DECLARE t text; r record;
BEGIN
  FOREACH t IN ARRAY ARRAY['legacy_payment', 'legacy_owner_payout'] LOOP
    FOR r IN SELECT conname FROM pg_constraint WHERE conrelid = t::regclass AND conname NOT LIKE 'legacy\_%' LOOP
      IF length('legacy_' || r.conname) > 63 THEN RAISE EXCEPTION 'name too long: legacy_%', r.conname; END IF;
      EXECUTE format('ALTER TABLE %I RENAME CONSTRAINT %I TO %I', t, r.conname, 'legacy_' || r.conname);  -- PK/unique rename their index
    END LOOP;
    FOR r IN SELECT c.relname FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
             WHERE i.indrelid = t::regclass AND c.relname NOT LIKE 'legacy\_%'
               AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conindid = i.indexrelid) LOOP
      IF length('legacy_' || r.relname) > 63 THEN RAISE EXCEPTION 'name too long: legacy_%', r.relname; END IF;
      EXECUTE format('ALTER INDEX %I RENAME TO %I', r.relname, 'legacy_' || r.relname);
    END LOOP;
  END LOOP;
END $rename$;
```

The TS for the two legacy tables must match the result:
- SQL names `legacy_payment` and `legacy_owner_payout`.
- Every explicit index and constraint name gets `legacy_` in front.
- Drizzle's derived names (`.unique()`, the FKs to `user`, `booking` and
  `owner_account`) come out the same as the renamed DB names on their own.
- The two FKs that point at `legacy_payment` are written with `foreignKey({ name })`:
  `legacy_payment_refunded_payment_id_payment_id_fk` and
  `legacy_owner_payout_payment_id_payment_id_fk`. Drizzle would otherwise derive
  `…_legacy_payment_id_fk`.

Then `schema-sync rebaseline 0084`, and `schema-sync drift` on the branch must be quiet
for the two tables.

**The codemod.** W1's codemod renamed the old services' imports to `legacyPayments as
payments` and `legacyOwnerPayouts as ownerPayouts`, and their raw SQL to `legacy_payment`.
Those files were later deleted or rebuilt on the new model.

### 7.2 Late constraints (the end of 0087)

```sql
UPDATE "boat" SET "markup_percent" = 15 WHERE "markup_percent" IS NULL;
ALTER TABLE "boat" ALTER COLUMN "markup_percent" SET DEFAULT 15, ALTER COLUMN "markup_percent" SET NOT NULL;
ALTER TABLE "boat" ADD CONSTRAINT "boat_live_requires_region" CHECK (NOT "active" OR "region_id" IS NOT NULL);
```

### 7.3 `0086_trip-core-custom.sql`

```sql
-- kos:tx-group rebuild
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
ALTER TABLE "busy_time" ADD CONSTRAINT "busy_time_no_overlap"
  EXCLUDE USING gist ("boat_id" WITH =, tstzrange("starts_at", "busy_until", '[)') WITH &&);
--> statement-breakpoint
INSERT INTO "region" ("id", "name", "timezone", "currency", "sort_order") VALUES
  ('miami', 'Miami', 'America/New_York', 'USD', 1),
  ('chicago', 'Chicago', 'America/Chicago', 'USD', 2),
  ('connecticut', 'Connecticut', 'America/New_York', 'USD', 3),
  ('greece', 'Greece', 'Europe/Athens', 'USD', 4)        -- euros later (Luke #9)
ON CONFLICT ("id") DO NOTHING;
--> statement-breakpoint
INSERT INTO "app_setting" ("id") VALUES (1) ON CONFLICT ("id") DO NOTHING;   -- the row may never have been saved
--> statement-breakpoint
UPDATE "app_setting" SET "service_fee_fixed_cents" = 0 WHERE "id" = 1;      -- the flat 3.99% (rule 4)
```

---

## 8. Data migration (0087)

### 8.1 Principles and order

- **One transaction with 0084–0086.** Any `RAISE EXCEPTION` rolls the whole rebuild back.
- **Kept or deterministic ids.** Old ids carry over (table below). Everything else is
  `md5('<kind>:<key>')::uuid`.
- **Inserts and conflicts.**
  - Every insert is `INSERT … ON CONFLICT (<named target>) DO NOTHING`. The target is
    always named: without one, `DO NOTHING` would also swallow exclusion violations.
  - Backfills are `UPDATE … WHERE col IS DISTINCT FROM new`.
  - Helper tables are `CREATE TABLE IF NOT EXISTS`.
  - Re-running on a database where it already ran changes nothing.
- **Nothing is skipped silently.** Anything a person should look at becomes a
  `rebuild_log` row (§10). Real conflicts RAISE.
- **One clock.** `now()` is the transaction's start time, the same in every statement.

| Kept ids | Deterministic ids |
|---|---|
| <ul><li>`trip_boat.id` = `booking.id`</li><li>`trip.id` = `booking_group_id`, or the booking id</li><li>`inquiry.id` = `booking.id` (inquiry-class bookings)</li><li>`boat_rate.id` = `boat_pricing_tier.id`</li><li>`owner_payout.id`</li><li>`trip_boat_crew.id` = `booking_crew.id`</li><li>`trip_cost.id` = `booking_expense_line.id`</li><li>`event.id` = `booking_event.id`, or `booking_status_history.id`</li><li>a merged payment keeps its earliest row's id</li></ul> | <ul><li>`customer`: `customer:email:<email>`, `customer:phone:<digits>`, `customer:booking:<booking id>`</li><li>`broker`: `broker:user:<id>`, `broker:agent:<code>`</li><li>`inquiry`: `inquiry:converted:<trip id>`</li><li>`trip_line`: `line:<booking id>:<part>`, `line:fee:<trip id>`, `line:credit:<refund id>`, `line:kept:<booking id>`, `line:discount:<booking id>`</li><li>`refund`: `refund:<stripe refund id or row id>`, `refund:legacy:<payment id>`</li><li>`dispute`: `dispute:<dispute id or legacy:payment id>`</li><li>history payment: `payment:outside:<trip id>`</li><li>`busy_time`: `busy:<trip boat id>`, `busy:block:<blocking id>`</li><li>`commission`: `commission:<trip id>:<broker id>`</li><li>migrated event: `event:migrated:<trip id>`, `event:note:<booking id>`</li></ul> |

**Order inside 0087**

| # | Step | Writes |
|---|---|---|
| R0 | Preconditions (RAISE) | — |
| R1 | Helper tables | `rebuild_*` |
| R2 | Boats, regions, rates | `boat`, `boat_rate` |
| R3 | Customers and brokers | `customer`, `broker` |
| R4 | Classify every booking | `rebuild_booking_map` |
| R5 | Inquiries | `inquiry` |
| R6 | Trips | `trip` |
| R7 | Trip boats | `trip_boat`, `trip_boat_crew`, `legacy_quote_link` |
| R8 | Lines and costs | `trip_line`, `trip_cost`, `trip_boat.owner_pay_*`, `captain_cost_cents` |
| R9 | Money | `payment`, `refund`, `dispute`, `rebuild_payment_map`, refund credits, history payments |
| R10 | Payouts and commissions | `owner_payout`, `commission`, `trip.brought_by_broker_id` |
| R11 | History | `event` |
| R12 | Calendar | `busy_time` |
| R13 | Links and leftovers | `inbound_email.inquiry_id`, `review.trip_id`, `marketing_campaign.audience` |
| V | Verification (§9) | — |
| L | Late constraints (§7.2) | `boat` |

**R0 preconditions** (each `RAISE EXCEPTION` with the first 20 ids)
- Every `booking_pricing.currency`, `legacy_payment.currency` and
  `legacy_owner_payout.currency` is `USD`. A boat with currency ≠ USD and no bookings is
  only logged.
- No booking in `PROPOSED`, `BOOKED` or `COMPLETED` lacks `boat_id`, `start_datetime` or
  `end_datetime`.
- No booking with money received (§8.2 `received_cents` > 0) lacks a boat or times.
- A boat whose currency isn't `USD` and that has no bookings is logged
  `boat_currency_not_usd` (R2).

### 8.2 Helper tables (dropped in 0088)

```sql
CREATE TABLE IF NOT EXISTS rebuild_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, kind text NOT NULL, ref_table text, ref_id text,
  detail jsonb, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS rebuild_log_key ON rebuild_log (kind, ref_table, ref_id) NULLS NOT DISTINCT;
-- Every log insert is ON CONFLICT (kind, ref_table, ref_id) DO NOTHING, so a re-run logs nothing twice.
CREATE TABLE IF NOT EXISTS rebuild_booking_map (
  booking_id uuid PRIMARY KEY,
  class text NOT NULL CHECK (class IN ('TRIP', 'INQUIRY')),
  trip_id uuid, inquiry_id uuid, converted_inquiry_id uuid,
  customer_id uuid NOT NULL,
  member_active boolean NOT NULL,          -- status <> CANCELLED
  received_cents bigint NOT NULL,          -- Σ charge rows SUCCEEDED | REFUNDED | CHARGEBACK
  kept_cents bigint NOT NULL);             -- old netPaidCents, unfloored: SUCCEEDED charges − SUCCEEDED refunds
CREATE TABLE IF NOT EXISTS rebuild_payment_map (
  legacy_id uuid PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('CHARGE', 'REFUND')),
  payment_id uuid, refund_id uuid);
```

Per-booking money, used by R0, R4 and R9:

```sql
CREATE TEMP TABLE rb_money ON COMMIT DROP AS
SELECT payable_id AS booking_id,
  coalesce(sum(amount_cents) FILTER (WHERE payment_type <> 'REFUND' AND status IN ('SUCCEEDED','REFUNDED','CHARGEBACK')), 0) AS received_cents,
  coalesce(sum(CASE WHEN payment_type = 'REFUND' THEN -amount_cents ELSE amount_cents END) FILTER (WHERE status = 'SUCCEEDED'), 0) AS kept_cents
FROM legacy_payment WHERE payable_type = 'BOOKING' GROUP BY payable_id;
```

### 8.3 Customers and brokers (R3)

**The relay test** is the same regex as `RELAY_ADDRESS_PATTERN` in
`shared/domain/contact.ts`:

```sql
-- relay(e) := lower(e) ~ '@((reply|relay|inquiry)[a-z0-9.-]*|([a-z0-9-]+\.)*(boatsetter|getmyboat))\.[a-z]{2,}$'
-- email_norm(e) := CASE WHEN nullif(btrim(e), '') IS NULL OR relay(e) THEN NULL ELSE lower(btrim(e)) END
-- digits(p) := CASE WHEN length(regexp_replace(coalesce(p,''), '\D', '', 'g')) >= 7 THEN regexp_replace(p, '\D', '', 'g') END
```

**Which customer a booking belongs to**, first match wins:

| # | Booking | Customer id | Note |
|---|---|---|---|
| 1 | `booking.user_id` is set | `md5('customer:email:' \|\| lower(user.email))` | The guest booked signed in, so today's "trips by account" stay visible |
| 2 | `email_norm(customer_email)` is set | `md5('customer:email:' \|\| email_norm)` | |
| 3 | `digits(customer_phone)` is set | `md5('customer:phone:' \|\| digits)` | |
| 4 | otherwise | `md5('customer:booking:' \|\| booking.id)` | `relay_email` = the raw address when it's a relay. Logged `relay_customer` or `customer_without_contact`. |

**Which customers exist**: the union of these sources, one row per id.
- Every `user` that is email-verified or has a booking (`source 'account'`, with
  `user_id`). Unverified users with no booking get a customer later, when they sign in
  (`linkCustomerToUser`).
- Every booking key above (`source 'booking'`).
- Every `marketing_contact` (`md5('customer:email:' || email)`, `source 'import:' ||
  source`). One contact per address counts: the oldest. A contact whose address is
  blank or a relay, or a later one with an address already taken, is logged
  `contact_skipped`.

**Fields**

| Field | Rule |
|---|---|
| `email` | The key's email. Null for phone and booking keys. |
| `user_id` | The user for user keys. Two users with the same lowercased email: the verified one, then the oldest, is linked. The other is logged as `duplicate_user_email`. |
| `name` | user first + last > the latest booking's `customer_name` > the contact's first + last > the email's local part > `'Guest'` |
| `phone` | `user.phone_number` > the latest booking's `customer_phone` (E.164 when it parses as a 10-digit US or `+` number, else as given) |
| `source` | contact > `'booking'` > `'account'` (the contact source becomes `'import:' \|\| source`) |
| `stripe_customer_id` | `user.stripe_customer_id`, else the latest `legacy_payment.stripe_customer_id` on its bookings. If the same Stripe id would go to two customers, the oldest keeps it and the other is logged as `stripe_customer_collision`. |
| `marketing_consent_at`, `marketing_consent_source` | A contact with `unsubscribed_at IS NULL` → `created_at`, `'legacy:' \|\| source` |
| `marketing_unsubscribed_at` | The contact's `unsubscribed_at`. Else, for a user with `marketing_emails_enabled = false` and no consent, `user.updated_at`. |
| `sms_consent_at`, `sms_consent_source` | The earliest booking `created_at` with `sms_consent`, and `'legacy:booking_form'` |
| `resend_contact_id`, `resend_synced_at` | From the contact (`synced_at`) |
| `created_at` | The earliest of its sources |

**Brokers**
- A user whose roles include `broker` → `md5('broker:user:' || id)`, `is_team = true`,
  `user_id`, name and email.
- Each distinct non-empty `lower(btrim(booking_ops.agent_code))` →
  `md5('broker:agent:' || code)`, `name = agent_code`, `is_team = false`.

### 8.4 Boats, regions, rates (R2)

**Region**, first match wins. The result is logged (`boat_region`) with the method and
the boat's old time zone.

| Test | Region |
|---|---|
| `location` in lat 24.0–31.1, lon −87.7 to −79.9 (Florida) | `miami` |
| `location` in lat 40.9–42.1, lon −73.8 to −71.7 | `connecticut` |
| `location` in lat 41.0–43.0, lon −88.5 to −86.5 | `chicago` |
| `location` in lat 34.5–42.0, lon 19.0 to 30.0 | `greece` |
| no location, `location_label ~* '(miami\|florida\|,\s*fl\b\|lauderdale\|key biscayne\|bal harbou?r\|haulover)'` | `miami` |
| no location, label `~* '(connecticut\|,\s*ct\b\|greenwich\|stamford\|norwalk\|new haven\|mystic)'` | `connecticut` |
| no location, label `~* '(chicago\|,\s*il\b)'` | `chicago` |
| no location, label `~* '(greece\|mykonos\|athens\|santorini)'` | `greece` |
| otherwise | null. **No guess.** |

**Other boat columns**
- `cleaning_fee_cents` = `round(cleaning_fee * 100)` when > 0.
- `advance_notice_hours` = `advance_booking_days * 24` when > 0.
- `UPDATE boat SET active = false WHERE active AND region_id IS NULL`, each logged as
  `boat_deactivated_no_region` with `{was_active: true, timezone, location_label}`
  (Luke #18).
- On dev this deactivates the 12 New York-time boats at about 44°N, the Nassau, Santo
  Domingo and Singapore boats that sit outside Florida, and every boat with no location
  and no matching label.

**Rates** (`boat_pricing_tier` → `boat_rate`, same ids)

| Column | Rule |
|---|---|
| `unit`, `quantity` | `hours % 168 = 0` → `WEEK`, `hours / 168`. Else `hours % 24 = 0` → `DAY`, `hours / 24`. Else `HOUR`, `hours`. This is one-to-one because `(boat_id, hours)` was unique. |
| `guest_price_cents` | `greatest(0, round(price * 100))` |
| `owner_net_cents` | `owner_payout_cents` |
| `guest_price_set_by_staff` | `owner_payout_cents IS NULL OR guest_price_cents <> ((owner_payout_cents * (100 + coalesce(markup_percent, 15)) + 49999) / 50000) * 500`. This is integer division on bigint, so a ceiling to $5. |
| `label`, `description`, `is_active` | From `name`, `description`, `is_active` |
| `sort_order` | 0 for `is_default`, else 1 + the rank by hours |

A non-house boat whose rate has no net is logged as `rate_no_owner_net`.

### 8.5 Classifying bookings (R4)

```sql
INSERT INTO rebuild_booking_map (booking_id, class, trip_id, inquiry_id, customer_id, member_active, received_cents, kept_cents)
SELECT b.id,
  CASE WHEN c.has_slot AND (
         b.booking_status IN ('PROPOSED','BOOKED','COMPLETED')
      OR (b.booking_status = 'INQUIRY' AND b.booking_type IN ('BOAT_REQUEST','REQUEST','INSTANT_BOOK'))      -- boat-page requests
      OR (b.booking_status = 'CANCELLED' AND (coalesce(bp.total_amount_cents, 0) > 0 OR coalesce(m.received_cents, 0) > 0
          OR b.booking_group_id IS NOT NULL OR b.published_at IS NOT NULL
          OR EXISTS (SELECT 1 FROM booking_status_history h WHERE h.booking_id = b.id AND h.to_status IN ('PROPOSED','BOOKED','COMPLETED')))))
       THEN 'TRIP' ELSE 'INQUIRY' END,
  coalesce(b.booking_group_id, b.id), b.id, cust.customer_id, b.booking_status <> 'CANCELLED',
  coalesce(m.received_cents, 0), coalesce(m.kept_cents, 0)
FROM booking b
LEFT JOIN booking_pricing bp ON bp.booking_id = b.id
LEFT JOIN rb_money m ON m.booking_id = b.id
CROSS JOIN LATERAL (SELECT b.boat_id IS NOT NULL AND b.start_datetime IS NOT NULL AND b.end_datetime IS NOT NULL AS has_slot) c
JOIN rb_customer_of_booking cust ON cust.booking_id = b.id          -- temp from R3
ON CONFLICT (booking_id) DO NOTHING;
-- then: trip_id := NULL for INQUIRY; inquiry_id := NULL for TRIP.
```

The rules after classifying:
- **Groups stay together.** If any member of a group is `TRIP`, every member with a slot
  becomes `TRIP`. A slotless member in such a group RAISEs.
- **Converted inquiries.** `converted_inquiry_id` = `md5('inquiry:converted:' ||
  trip_id)` when the trip's lead booking has `booking_type` in `GENERAL_QUOTE`,
  `TERM_CHARTER`, `MANUAL` or `MARKETPLACE`.
- **The lead booking** is a trip's earliest member by (`created_at`, `id`).
- **A `COMPLETED` booking whose end is still in the future** is treated as `BOOKED` for
  the stage, and logged `future_completed`. Rule 6.5: never completed before it ends.
- **Data an inquiry has no place for.** An `INQUIRY`-class booking with a pricing row,
  expense lines, crew, or old sheet data (agent code, GMV, commissions, source
  override) is logged `inquiry_data_dropped`, with that data in `detail`. Commissions
  come from trip boats only (R10), so an inquiry's sheet row survives only in the log.

### 8.6 Inquiries and trips (R5, R6)

**Inquiries** come from `INQUIRY`-class bookings (`id` = booking id), plus one converted
inquiry per trip with a `converted_inquiry_id`.

| inquiry | From the booking |
|---|---|
| `customer_id` | the map |
| `channel`, `website_form` | `source`:<ul><li>`HOME_PAGE` → `WEBSITE`/`HOME`</li><li>`CONTACT_PAGE` → `WEBSITE`/`CONTACT`</li><li>`TERM_CHARTER_PAGE` → `WEBSITE`/`TERM_CHARTER`</li><li>`BOAT_PAGE` → `WEBSITE`/`BOAT_PAGE`</li><li>`WEBSITE` → `WEBSITE`, with the form from the type (`GENERAL_QUOTE` → `HOME`, `TERM_CHARTER` → `TERM_CHARTER`, `BOAT_REQUEST` → `BOAT_PAGE`)</li><li>`PHONE`, `INSTAGRAM`, `WHATSAPP`, `BOATSETTER`, `GETMYBOAT` as is</li><li>`BROKER` → `BROKER`</li><li>`ADMIN`, `OTHER` or null → the marketplace for `MARKETPLACE` bookings with a marketplace relay, else `OTHER`</li></ul> |
| `status` | archived or `CANCELLED` → `CLOSED`; `first_contacted_at` set → `REPLIED`; else `NEW`. A converted inquiry → `CONVERTED`. |
| `close_reason` | From `cancellation_reason` text:<ul><li>`~* 'spam'` → `SPAM`</li><li>`'price\|expensive\|budget'` → `PRICE`</li><li>`'elsewhere\|another\|competitor'` → `WENT_ELSEWHERE`</li><li>`'avail\|booked\|sold\|taken'` → `DATE_NOT_AVAILABLE`</li><li>`'duplicate'` → `DUPLICATE`</li><li>`'no (answer\|response\|reply)\|ghost\|unresponsive'` → `NO_ANSWER`</li><li>archived with no reason → `NO_ANSWER`</li><li>else `OTHER`</li></ul>`close_note` = the original text. `closed_at` = `coalesce(cancelled_at, archived_at, updated_at)`. `closed_by_user_id` = `cancelled_by`. |
| `message` | `concat_ws(E'\n\n', customer_message, special_requests)` |
| `boat_id`, `region_id` | `boat_id`, and that boat's region |
| `preferred_date` | `preferred_date`, else the local date of `start_datetime` in the boat's region time zone (else America/New_York) |
| `preferred_time_of_day` | as is |
| `duration_days`, `duration_hours` | `requested_duration_days`, and `round(hours between start and end)` for a same-day slot |
| `guest_count`, `occasion`, `destination`, `budget_cents` | `nullif(number_of_passengers, 0)`, `occasion_type`, `destination`, `budget_cents` |
| `staff_user_id`, `first_replied_at` | `assigned_admin_id`, `first_contacted_at` (a converted one: `coalesce(first_contacted_at, published_at)`) |
| `created_at`, `updated_at` | as is |
| `admin_notes` | becomes a `note.added` event (`event:note:<booking id>`) |

**Trip stage.** It is worked out per trip over its members, in this order. "Active"
means the member's status ≠ `CANCELLED`. "Sold" means an active `BOOKED` or
`COMPLETED` member. Future means `end_datetime > now()`.

| # | Condition | Stage | Close fields and extras |
|---|---|---|---|
| 1 | no active member, received > 0 | `CANCELLED` | `cancel_reason`, from the text: `'weather\|storm\|rain\|wind'` → `WEATHER`; `'boat\|mechanic\|engine\|broke'` → `BOAT`; `'guest\|customer\|client\|changed'` → `GUEST`; else `OTHER`. `close_note` = the text. `closed_at` = `coalesce(max(cancelled_at), max(updated_at))`. `closed_by_user_id` = the lead's `cancelled_by`. |
| 2 | no active member, received = 0 | `LOST` | `lost_reason` from the inquiry text map (§8.6 above), `SPAM`/`DUPLICATE` → `OTHER`. Date passed or archived → `NO_ANSWER`. Same close fields. |
| 3 | sold, and any active member is in the future | `RESERVED` | If received = 0: `pay_later_reason` 'Marked booked before the rebuild, with no payment recorded', and `pay_later_set_at` = the lead's `updated_at`. Logged `pay_later_migrated`. Money was received but all of it went back (refunded or charged back, so paid ≤ 0, worked out in R9): pay later too, reason 'Marked booked before the rebuild; what was paid was refunded or charged back', also logged `pay_later_migrated`. So no trip sits `RESERVED` with nothing paid (V16). A mix of sold and unsold active members is logged `mixed_member_statuses`. |
| 4 | sold (all ended) | `COMPLETED` | `completed_at` = the max active end. `confirmed_at` = the lead's `confirmed_at`. `no_show` = false. |
| 5 | active `PROPOSED` with received > 0, any in the future | `QUOTED` | Paid, not reserved. Logged `paid_not_reserved` and shown in Needs attention. |
| 6 | active `PROPOSED` with received > 0, all past | `CANCELLED` | `cancel_reason` `OTHER`, note 'Paid, but the date was never secured (before the rebuild)'. Logged. |
| 7 | active `PROPOSED`, unpaid, first start passed or archived | `LOST` | `NO_ANSWER`, note 'Date passed before the rebuild' |
| 8 | active `PROPOSED`, unpaid, `published_at` set | `QUOTED` | — |
| 9 | active `PROPOSED`, unpaid, unpublished | `REQUESTED` | — |
| 10 | an `INQUIRY`-status boat request: start passed or archived | `LOST` | `NO_ANSWER` |
| 11 | an `INQUIRY`-status boat request: future | `REQUESTED` | — |

**Trip columns**

| trip | From |
|---|---|
| `id` | `trip_id` |
| `number` | `1000 + row_number() OVER (ORDER BY min(created_at), trip_id)`. After the insert: `SELECT setval(pg_get_serial_sequence('trip','number'), greatest(1000, (SELECT max(number) FROM trip)))`. |
| `customer_id` | The lead's customer. Members with other customers are logged `multiple_customers_in_trip`. |
| `booked_via` | The lead's `booking_type`: `INSTANT_BOOK` → `INSTANT_BOOK`; `BOAT_REQUEST` or `REQUEST` → `REQUEST`; else `STAFF` (`EXTERNAL_BOOKING`, `MANUAL`, `GENERAL_QUOTE` …) |
| `channel` (`source` since 0107) | The lead's `source`: website sources → `WEBSITE`; `PHONE`, `INSTAGRAM`, `WHATSAPP`, `BOATSETTER`, `GETMYBOAT` as is; `BROKER` → `BROKER`; else `OTHER`. Overridden by `booking_ops.source_override` (ILIKE `%boatsetter%`, `%getmyboat%`, `%instagram%`, `%whatsapp%`, `%referr%`, `%phone%`, `%website%`/`%direct%`). |
| `inquiry_id` | `converted_inquiry_id` |
| `region_id`, `currency` | The lead boat's region (open trips with none are logged `open_trip_without_region`). `'USD'`. |
| `staff_user_id` | The lead's `assigned_admin_id` |
| `service_fee_bps` | First match:<ol><li>channel `BOATSETTER` or `GETMYBOAT` → 0 (risk #29). If the lead had charged a fee, logged `marketplace_fee_zeroed`.</li><li>every priced member had its fee waived → 0, logged `fee_waived_migrated`</li><li>the lead's `booking_pricing.service_fee_bps`</li><li>`round(10000 × fee ÷ (total − fee))` when `total > fee > 0`</li><li>399</li></ol>The fee line is rebuilt at this rate whenever priced lines change (ARCHITECTURE §3), so a trip that charged no fee keeps charging none. A trip where only some members waived the fee is logged `mixed_fee_waiver`. |
| `deposit_bps` | `least(10000, round(10000 × Σ valid deposit ÷ Σ subtotal))` over the active priced members, where a deposit is valid when 0 < deposit < subtotal (today's `charge-plan.ts`). 10000 when none had one: they were "pay in full" terms. |
| `balance_due_days` | 1. Migrated trips keep today's 24-hour terms, so no reminder fires early. |
| `occasion`, `guest_notes`, `staff_notes` | The lead's `occasion_type`; `string_agg(DISTINCT special_requests)`; `string_agg(admin_notes)`, plus `'Drop-off: ' \|\| dropoff_location` when set |
| `created_by_user_id`, `created_at`, `updated_at` | `booking_group.created_by_id`; min and max over the members |

### 8.7 Trip boats (R7)

Each `TRIP`-class booking becomes a trip boat with the same id.

| trip_boat | From the booking |
|---|---|
| `trip_id`, `boat_id`, `starts_at`, `ends_at` | map `trip_id`, `boat_id`, `start_datetime`, `end_datetime` |
| `owner_account_id` | `coalesce(booking.owner_account_id, boat.owner_account_id)` |
| `guest_count` | `coalesce(nullif(number_of_passengers, 0), 1)` |
| `pickup_location`, `captain_user_id` | as is |
| `rate_id` | `pricing_tier_id`, if that id exists in `boat_rate` |
| `owner_pay_cents`, `owner_pay_set_at` | Σ and max(`updated_at`) of its `OWNER_PAYOUT` expense lines. Null when it has none. |
| `captain_cost_cents` | Σ `CAPTAIN` expense lines, null when none |
| `owner_confirmed_at`, `owner_confirmed_by_user_id` | `COMPLETED` trips only: the booking's `confirmed_at` and `confirmed_by_user_id`. Future trips are reconfirmed: today's "confirmed" only meant the guest was emailed. |
| `removed_at`, `removed_by_user_id`, `removed_reason` | A `CANCELLED` member of a trip that has an active member: `coalesce(cancelled_at, updated_at)`, `cancelled_by`, `coalesce(nullif(btrim(cancellation_reason), ''), 'Cancelled before the rebuild')` |
| `sort_order` | The rank by (`start_datetime`, `id`) |

Also in R7:
- **Crew.** `booking_crew` → `trip_boat_crew`, same id, user and role.
- **Quote links.** `booking.public_token` (`TRIP` class) → `legacy_quote_link(token,
  trip_id)`. A token on an `INQUIRY`-class booking is logged `inquiry_quote_link`.

### 8.8 Lines and costs (R8)

**Included members.** A trip's lines come from its active members, or from all of them
when the trip has none active.

For each included member that has a `booking_pricing` row:

| Line | kind | unit × qty | Other fields |
|---|---|---|---|
| `line:<id>:charter` | `CHARTER` | `base_price_cents` × 1 | label `'Charter: ' \|\| boat.name`, `rate_id`, `trip_boat_id` |
| `line:<id>:captain` | `OTHER` | `captain_fee_cents` × 1, when > 0 | label 'Captain' |
| `line:<id>:cleaning` | `CLEANING` | `cleaning_fee_cents` × 1, when > 0 | label 'Cleaning' |
| `line:<id>:addon:<n>` | `ADD_ON` | for each element n of `jsonb_array_elements(add_ons::jsonb)`: `round((unitPrice)*100)` × `greatest(1, quantity)`, or unit 0 when `isComplimentary` | label `name`, `add_on_id` = `catalogAddOnId` if it exists in `add_on` |
| `line:<id>:adjust` | `OTHER` (+) | residual × 1, when residual > 0 | label 'Price adjustment (before the rebuild)', `trip_boat_id` |
| `line:discount:<id>` | `DISCOUNT` (−) | residual × 1, when residual < 0 | label 'Price adjustment (before the rebuild): ' \|\| boat, trip-level |

Where `residual = (total_amount_cents − coalesce(service_fee_cents, 0)) − Σ the member's
lines above`. This makes every member exact.

Then, per trip:
- **The service fee.** `line:fee:<trip id>` (`SERVICE_FEE`) = Σ `service_fee_cents` of
  included priced members where `service_fee_waived = false`, if > 0.
  So Σ lines = Σ effective totals, with a waived member counting `total − fee`.
- **No pricing row.** An included member with none but `booking_ops.gmv_cents > 0` gets
  a `CHARTER` line = `gmv_cents`, logged `gmv_only`. A GMV that differs from a pricing
  total is logged `gmv_override_ignored` and kept in `trip.migrated` data.
- **Money kept from a dropped boat.** A removed member (active trip) with
  `kept_cents > 0` gets `line:kept:<id>`, `OTHER`, label 'Kept from ' || boat || '
  (removed from the trip)', with `trip_boat_id` = that removed trip boat. The trip's
  total then still matches its money.

**Costs.** `booking_expense_line` in `FUEL`, `DOCKAGE`, `CREW` and `OTHER` →
`trip_cost`: same id, `kind = category`, `trip_boat_id = booking_id`, label and amount,
`vendor` null. `OWNER_PAYOUT` and `CAPTAIN` lines went to trip boat columns (R7).

### 8.9 Money (R9)

**Charges** (`payment_type <> 'REFUND'`). Rows are grouped so party splits join back
into one payment:

```sql
CREATE TEMP TABLE rp ON COMMIT DROP AS
SELECT lp.*, map.trip_id,
  coalesce(lp.stripe_checkout_session_id,
           min(lp.stripe_checkout_session_id) OVER (PARTITION BY lp.stripe_payment_intent_id),   -- intent-only rows join their session
           lp.stripe_payment_intent_id, lp.id::text) AS group_key
FROM legacy_payment lp JOIN rebuild_booking_map map ON map.booking_id = lp.payable_id
WHERE lp.payable_type = 'BOOKING' AND lp.payment_type <> 'REFUND';
-- RAISE if a group spans two trips, or has two distinct session ids, or two distinct intent ids.
```

| payment | Per group |
|---|---|
| `id` | `(array_agg(id ORDER BY created_at, id))[1]` |
| `trip_id`, `amount_cents` | the one trip; Σ `amount_cents` |
| `state` | `SUCCEEDED`, `REFUNDED`, `CHARGEBACK` → `SUCCEEDED`; `PENDING` → `PENDING`; `PROCESSING` → `PROCESSING`; `FAILED` → `FAILED`; `CANCELLED` → `CANCELLED`. A group must map to one state, or it RAISEs. |
| `method` | `MANUAL` + `SUCCEEDED`, from `payment_method_detail`: `Zelle` → `ZELLE`, `Wire transfer` → `WIRE`, `Cash` → `CASH`, `Check` → `CHECK`, `~* 'boatsetter\|getmyboat'` → `MARKETPLACE`, else `OTHER`. A Stripe type + `SUCCEEDED` → `CARD` (corrected later by `after-rebuild.ts` from Stripe). Stripe + `PROCESSING` → `BANK_DEBIT`. Otherwise null. |
| Stripe ids | the first non-null session, intent and customer id in the group |
| `checkout_option` | `DEPOSIT` / `FULL_PAYMENT` → `DEPOSIT` / `FULL`, `PARTIAL` / `ADDITIONAL` → `BALANCE`, for Stripe rows |
| `checkout_expires_at` | `created_at` + 24 hours, for `PENDING` (Stripe's old default). The sweeper resolves them against Stripe. |
| `received_at` | `min(coalesce(processed_at, created_at))` for `SUCCEEDED` |
| `reference`, `note` | `string_agg(DISTINCT notes)` → `note`; the manual detail label → `reference` |
| `created_at` | min |

- Every legacy row goes into `rebuild_payment_map(legacy_id, 'CHARGE', payment_id)`.
- Legacy rows that carry only a `stripe_payment_link_id` and no session are migrated as
  `CANCELLED`, logged `payment_link_row`. Their links are deactivated at cutover.
- `PENDING` rows from the last 24 hours are logged `open_checkout_migrated`.

**Refunds** (`payment_type = 'REFUND'`). Grouped by
`coalesce(stripe_refund_id, id::text)` → `refund`.

| refund | Per group |
|---|---|
| `id` | `md5('refund:' \|\| key)` |
| `payment_id`, first match | <ol><li>the map of `refunded_payment_id`</li><li>the payment with the same `stripe_payment_intent_id`</li><li>the trip's only `SUCCEEDED` payment, logged `refund_payment_inferred`</li><li>otherwise RAISE</li></ol>A group must resolve to one payment. |
| `amount_cents` | Σ |
| `status` | `SUCCEEDED` → `SUCCEEDED`; `PENDING`/`PROCESSING` → `PENDING`; `FAILED` → `FAILED`; `CANCELLED` → `CANCELLED`; anything else RAISEs |
| `kind`, `reason`, `note` | `REFUND`, `OTHER`, `coalesce(notes, 'Refund before the rebuild')` |
| `refunded_at`, `stripe_refund_id` | `coalesce(processed_at, created_at)` for `SUCCEEDED`; as is |
| `needs_review`, `decided_by_user_id` | false, null |

- **Synthesized refunds.** For each legacy charge row with status `REFUNDED`, a refund
  of `row.amount − Σ` the `PENDING`/`SUCCEEDED` REFUND rows whose `refunded_payment_id`
  is that row, if > 0. Id `md5('refund:legacy:' || row.id)`, `SUCCEEDED`,
  `refunded_at = coalesce(processed_at, created_at)`, note 'Refunded before refunds
  were tracked'. Logged `refund_synthesized`.
- Every REFUND row goes into `rebuild_payment_map(legacy_id, 'REFUND', refund_id)`.

**Disputes**
- **From events.** For each distinct `metadata->>'disputeId'` in `booking_event` with
  `event_type` in (`booking.dispute_opened`, `booking.dispute_closed`):

  | dispute | From |
  |---|---|
  | `id` | `md5('dispute:' \|\| disputeId)` |
  | `stripe_dispute_id` | `disputeId` |
  | `payment_id` | Among the trip's Stripe payments: the one with a `CHARGEBACK` legacy row, else the only Stripe payment, else the largest. Those two fallbacks are logged `dispute_payment_guessed`, and `after-rebuild.ts` corrects them from Stripe. |
  | `amount_cents`, `reason`, `evidence_due_at` | `metadata.amountCents`, `metadata.reason`, `metadata.evidenceDueBy` |
  | `opened_at` | The first opened event's `created_at` (else the first event's) |
  | `status` | From the last closed event's `metadata.status`: `won`, `warning_closed`, `prevented` → `WON`; `lost` → `LOST`. With no closed event: `OPEN` if the payment's legacy rows are still `CHARGEBACK`, else `WON`. |
  | `closed_at` | That closed event's `created_at` |

- **Without events.** A payment with a `CHARGEBACK` row and no dispute gets
  `stripe_dispute_id = 'legacy:' || payment_id`, `OPEN`, the payment's amount and
  `opened_at = received_at`. Logged `dispute_legacy_id`.

**Refund credits** (rule 9.1, every trip, partial credits). A refund first absorbs any
overpayment, and only the rest lowers the price.

```sql
WITH g AS (SELECT trip_id, sum(amount_cents) AS gross FROM trip_line WHERE kind <> 'REFUND_CREDIT' GROUP BY trip_id),
     rcv AS (SELECT trip_id, sum(amount_cents) AS received FROM payment WHERE state = 'SUCCEEDED' GROUP BY trip_id),
     r AS (SELECT f.id, p.trip_id, f.amount_cents,
                  sum(f.amount_cents) OVER (PARTITION BY p.trip_id ORDER BY coalesce(f.refunded_at, f.created_at), f.id) AS cum,
                  greatest(0, coalesce(rcv.received, 0) - coalesce(g.gross, 0)) AS overpaid
           FROM refund f JOIN payment p ON p.id = f.payment_id
           LEFT JOIN rcv ON rcv.trip_id = p.trip_id LEFT JOIN g ON g.trip_id = p.trip_id
           WHERE f.kind = 'REFUND' AND f.status IN ('PENDING', 'SUCCEEDED'))
INSERT INTO trip_line (id, trip_id, kind, label, quantity, unit_cents, amount_cents, refund_id, sort_order, created_at, updated_at)
SELECT md5('line:credit:' || id)::uuid, trip_id, 'REFUND_CREDIT', 'Refund credit', 1, -credit, -credit, id, 100, now(), now()
FROM (SELECT *, greatest(0, cum - overpaid) - greatest(0, cum - amount_cents - overpaid) AS credit FROM r) c
WHERE credit > 0
ON CONFLICT (id) DO NOTHING;
```

**Paid before the app tracked payments** (Aidan confirmed on 2026-10-21 that every past
trip was paid). This uses 0083's fixed cutoff, not the cutover date, so later trips keep
a real balance:

```sql
-- For COMPLETED trips with completed_at < '2026-10-22T04:00:00Z':
--   fill = total (lines incl. credits) − (Σ SUCCEEDED payments − Σ SUCCEEDED refunds) − Σ PROCESSING payments
--   (disputes ignored on purpose)
-- If fill > 0: payment md5('payment:outside:' || trip_id), method OTHER, state SUCCEEDED, amount fill,
--   received_at = completed_at, reference 'Paid before the app tracked payments'. Logged history_payment_added.
-- A trip with a PROCESSING or PENDING payment is logged history_fill_open_payment, for staff to check once it resolves.
-- A completed trip with a LOST dispute keeps that amount as a balance; logged lost_dispute_balance.
```

A bank debit still clearing is money on its way, so the fill leaves it out. An open
checkout isn't: at cutover every session is expired first (§13), so one left over was
abandoned, and the fill covers it.

`booking_ops.paid_cents` or `client_paid` that disagree with the rows are logged
`ops_paid_mismatch` and nothing more. Manual payments always wrote a row as well.

### 8.10 Payouts and commissions (R10)

**`legacy_owner_payout` → `owner_payout`**
- Same id, owner, amount, method, status, `stripe_transfer_id`, `stripe_payout_id`,
  `reversed_cents`, `failure_reason`, `reference`, `created_by_user_id`, `created_at`
  and `updated_at`.
- `trip_boat_id = booking_id`. A booking that isn't a trip boat RAISEs.
- `payment_id` = the map of the legacy `payment_id`.
- `paid_at` = `coalesce(paid_at, updated_at)` for `PAID`. When it was null, logged
  `payout_paid_at_filled`.
- 0083's `OUTSIDE_APP` history rows carry over unchanged.
- `booking_ops.sent_to_owner_cents` is never turned into payouts. It was a copy. A
  mismatch is logged `ops_sent_to_owner_mismatch`.

**Commissions.** One per (trip, agent broker), from the members' `booking_ops`.

| commission | Rule |
|---|---|
| `id` | `md5('commission:' \|\| trip_id \|\| ':' \|\| broker_id)` |
| `role`, `rate_bps` | `BROUGHT`, null |
| `amount_cents` | Σ `coalesce(commission_agent_cents, commission_cents, 0)`, only if > 0 |
| `status` | `PAID` for `COMPLETED` trips (`paid_at` = `completed_at`, reference 'Paid outside the app (old spreadsheet)'); `CANCELLED` for `LOST`/`CANCELLED`; else `OWED` |
| `note` | 'From the old spreadsheet; KOS share ' \|\| `commission_kos_cents` |

`trip.brought_by_broker_id` = that broker. If there are several, the first by amount is
used and the case is logged `multiple_agents`.

### 8.11 History (R11)

| Old | → event |
|---|---|
| `booking_event` | <ul><li>Same id.</li><li>`trip_id` + `trip_boat_id` (`TRIP` class), or `inquiry_id` (`INQUIRY` class).</li><li>`type` = `event_type` (the `booking.*` strings render through `summary`).</li><li>`actor_kind`: `admin` → `STAFF`, `user` → `GUEST`, `channel = 'stripe'` → `STRIPE`, else `SYSTEM`.</li><li>`actor_user_id` = `actor_id`; `channel`; `summary` = `coalesce(display_message, event_type)`; `content`; `contact_method`.</li><li>`before` = `previous_state`, `after` = `new_state`, `data` = `metadata` \|\| `{"legacyBookingId": …}`.</li><li>`created_at` as is.</li></ul> |
| `booking_status_history` | Same id, type `legacy.status_changed`. `actor_kind` `STAFF` when `changed_by_user_id` is set, else `SYSTEM`. `summary` 'Status FROM → TO (before the rebuild)'. `data` {from, to, reason, metadata}. |
| One per trip | `event:migrated:<trip id>`, type `trip.migrated`, `SYSTEM`, summary 'Moved to the new trip model'. `data`: the members' old statuses and types, the group name, `dropoff_location`, `estimated_value_cents`, `deposit_amount_cents`, the `booking_ops` row (`paid_cents`, `client_paid`, `expense_cents`, `sent_to_owner_cents`, `gmv_cents`, `source_override`, `commission_kos_cents`). |
| `admin_notes` on inquiries | `event:note:<booking id>`, type `note.added`, `SYSTEM`, `content` = the notes |

### 8.12 Calendar (R12)

Kinds are written in this order. Each later kind must fit around the earlier ones.

1. **`TRIP` rows.** For the active trip boats of `RESERVED`, `CONFIRMED` and `COMPLETED`
   trips with `ends_at + turnaround > now()`. They're plain inserts, so a true overlap
   RAISEs. A gap shorter than the turnaround is fitted:

   ```sql
   -- Pre-check first: true overlaps between candidates RAISE with both ids (fix by hand, as with 0056).
   WITH c AS (
     SELECT tb.id, tb.boat_id, tb.starts_at, tb.ends_at, b.turnaround_minutes,
            lead(tb.starts_at) OVER (PARTITION BY tb.boat_id ORDER BY tb.starts_at, tb.id) AS next_start
     FROM trip_boat tb JOIN trip t ON t.id = tb.trip_id JOIN boat b ON b.id = tb.boat_id
     WHERE t.stage IN ('RESERVED','CONFIRMED','COMPLETED') AND tb.removed_at IS NULL
       AND tb.ends_at + make_interval(mins => b.turnaround_minutes) > now())
   INSERT INTO busy_time (id, boat_id, kind, trip_boat_id, starts_at, ends_at, busy_until, created_at, updated_at)
   SELECT md5('busy:' || id)::uuid, boat_id, 'TRIP', id, starts_at, ends_at,
          CASE WHEN next_start IS NOT NULL AND next_start < ends_at + make_interval(mins => turnaround_minutes)
               THEN greatest(ends_at, next_start) ELSE ends_at + make_interval(mins => turnaround_minutes) END,
          now(), now()
   FROM c
   ON CONFLICT (id) DO NOTHING;
   -- Every fitted row → rebuild_log 'turnaround_shortened' {trip_boat_id, wanted, got}.
   ```

2. **`PAYMENT_CLEARING`.** For the active trip boats of `QUOTED` trips with a
   `PROCESSING` payment. `busy_until` = end + turnaround.
3. **Blocks.** `boat_blocking` rows with `end_time + turnaround > now()`:
   - `kind`: `MAINTENANCE`, `OWNER_USE` and `WEATHER` stay as they are. `ADMIN_BLOCK`,
     `HOLIDAY`, `SEASONAL` and `CUSTOM` → `BLOCK`, with note = `blocking_type || ': ' ||
     reason`.
   - `busy_until` = end + turnaround. `created_by_user_id = created_by`.
   - A recurring row copies only the stored occurrence, logged `recurring_block`.
   - A block that ends when it starts (or before) holds nothing, and `busy_time_range`
     would refuse it. It is logged `block_skipped` with reason 'empty range'.
4. **`QUOTE_HOLD`.** For the active trip boats of `QUOTED` trips that are not hidden,
   with no clearing payment, a future start, and a lead whose `published_at > now() −
   make_interval(hours => app_setting.quote_hold_hours)`. `expires_at = published_at +
   quote_hold_hours`.

Steps 2–4 insert row by row in a PL/pgSQL loop, so a conflict is reported, never
skipped silently:

```sql
DO $busy$ DECLARE r record; BEGIN
  FOR r IN SELECT … FROM candidates ORDER BY kind_rank, boat_id, starts_at LOOP
    BEGIN
      INSERT INTO busy_time (…) VALUES (…) ON CONFLICT (id) DO NOTHING;
    EXCEPTION WHEN exclusion_violation THEN
      INSERT INTO rebuild_log (kind, ref_table, ref_id, detail)
      VALUES (r.skip_kind, r.ref_table, r.ref_id, jsonb_build_object('boat_id', r.boat_id, 'starts_at', r.starts_at));
    END;
  END LOOP;
END $busy$;
```

The skip kinds are `clearing_hold_skipped`, `block_skipped` and `quote_hold_skipped`. A
skipped clearing hold is a real conflict (paid, but the date was taken). It shows up as
`paid_not_reserved` too.

### 8.13 Links and leftovers (R13)

- **Inbound emails.** `inbound_email.inquiry_id` = the map's `inquiry_id` for
  `deal_id`. For a deal that became a trip, it's that trip's converted inquiry, else
  null and logged `inbound_email_unlinked`.
- **Reviews.** `review.trip_id` = the map's `trip_id` for `booking_id`. A review whose
  booking didn't become a trip is logged `review_unlinked`.
- **Campaign audiences.** `marketing_campaign.audience`: `'Accounts'` → `'account'`,
  `'Bookings'` → `'booking'`, `'ALL'` stays, anything else → `'import:' || audience`.

---

## 9. Verification (inside 0087)

One `DO $verify$` block, run before the late constraints. Each check
`RAISE EXCEPTION 'V<n> …: %', <first 20 offending ids>`, so a mismatch rolls the whole
rebuild back.

| # | Check |
|---|---|
| V1 | **Coverage.** Every `booking` is in `rebuild_booking_map` exactly once. `TRIP` ⇒ a `trip_boat` with its id. `INQUIRY` ⇒ an `inquiry` with its id. |
| V2 | **Trips.** `count(trip)` = the count of distinct `trip_id` over `TRIP`. Every trip has ≥ 1 trip boat. No `hidden_until_paid`. |
| V3 | **Price per trip.** Σ `trip_line` excluding `REFUND_CREDIT` = Σ effective totals of its included priced members (`total − fee` when waived) + Σ gmv-only charters + Σ kept-from-removed. |
| V4 | **Payments.** Σ `amount_cents` of `SUCCEEDED` payments not `payment:outside:*` = Σ legacy charge rows in `SUCCEEDED`, `REFUNDED` and `CHARGEBACK`. Counts by mapped state are equal. Every `legacy_payment` row is in `rebuild_payment_map`, and every map row resolves. |
| V5 | **Refunds.** Σ refunds by status, not synthesized, = Σ legacy REFUND rows by mapped status. Per payment, Σ `PENDING` + `SUCCEEDED` refunds ≤ the payment's amount. |
| V6 | **Paid per trip.** Paid (`SUCCEEDED` payments − `SUCCEEDED` refunds − `LOST` disputes − history fills) = Σ members' `kept_cents` + Σ `CHARGEBACK` row amounts − Σ `LOST` dispute amounts − Σ synthesized refunds + Σ `REFUNDED` row amounts. For trips with no `REFUNDED` or `CHARGEBACK` rows this reduces to "new paid = old unfloored net paid", which must hold exactly. |
| V7 | **Credits.** Each credit ≤ its refund. A credit line exists only for live `REFUND`-kind refunds. |
| V8 | **Owner payouts.** Count, Σ `amount_cents`, Σ `reversed_cents` and the count per status equal `legacy_owner_payout`. Every `trip_boat_id` resolves. `payment_id` is null exactly where it was. |
| V9 | **Owner pay and costs.** Σ `owner_pay_cents` = Σ `OWNER_PAYOUT` lines. Σ `captain_cost_cents` = Σ `CAPTAIN` lines. Σ `trip_cost` = Σ `FUEL`, `DOCKAGE`, `CREW` and `OTHER` lines (TRIP class). `count(trip_boat_crew)` = the TRIP-class `booking_crew`. |
| V10 | **Customers.** Every trip and inquiry has one. No `customer.email` matches the relay regex. Every non-relay booking email that didn't go to a user's customer has a customer with that email. |
| V11 | **Calendar.** Every active trip boat of a `RESERVED`/`CONFIRMED` trip with `ends_at > now()` has exactly one `TRIP` row. No busy row on `LOST`/`CANCELLED` trips or removed trip boats. Every `TRIP` row has `busy_until = ends_at + turnaround`, unless logged `turnaround_shortened`. |
| V12 | **Rates.** `count(boat_rate)` = `count(boat_pricing_tier)`, and Σ `guest_price_cents` = Σ `greatest(0, round(price*100))`. |
| V13 | **Regions.** No active boat has a null region. |
| V14 | **Links.** `count(legacy_quote_link)` = the distinct TRIP-class `public_token`s. Every `inbound_email` with a `deal_id` has an `inquiry_id`, or an `inbound_email_unlinked` log row. |
| V15 | **History.** `count(event)` ≥ `count(booking_event)` + `count(booking_status_history)` + `count(trip)`. |
| V16 | **Stages.** No `RESERVED` trip with nothing received and no pay later. The trip CHECKs did the rest. |

---

## 10. The report and edge cases

`database/scripts/rebuild-report.sql` is read-only. It prints `rebuild_log` grouped by
kind with every row, plus these lists:
- trips per stage, before and after
- money per sail month, before and after
- house-account boats with trips
- rates with no net on non-house boats
- customers with 2 or more trips (a sanity check of the merge)
- inquiries per status and channel

Every kind 0087 writes, by the step that writes it. The kinds marked **(new)** were
added while building 0087 and weren't in the first draft of this file.

| `rebuild_log` kind | Step | Meaning | Who acts |
|---|---|---|---|
| `boat_region`, `boat_deactivated_no_region` | R2 | How each region was set. Boats hidden for lacking one (`was_active`). | Staff set regions in the boat form. Luke reviews the prod list (#18). |
| `boat_currency_not_usd` **(new)** | R2 | A boat priced in another currency, with no bookings (R0 refuses one with bookings) | Review. Prices are USD (risk #22). |
| `rate_no_owner_net` | R2 | A non-house boat's rate has no net | Staff fill in nets before quoting |
| `contact_skipped` **(new)** | R3 | A marketing contact with a blank or relay address, or a second contact for an address already taken | Review |
| `stripe_customer_collision`, `duplicate_user_email`, `relay_customer`, `customer_without_contact` | R3 | Customer merge notes | Review |
| `future_completed` | R4 | A completed booking that hasn't ended yet, migrated as booked | Review |
| `inquiry_data_dropped` **(new)** | R4 | An inquiry-class booking had pricing, expense lines, crew or sheet data. `detail` keeps it. | Review |
| `mixed_member_statuses`, `multiple_customers_in_trip` | R6 | Odd old data, migrated by the rules | Review |
| `paid_not_reserved`, `pay_later_migrated` | R6, R9, R12 | Money without a held date. Booked with $0, or with everything paid given back. | Needs attention shows both |
| `fee_waived_migrated` **(new)** | R6 | Every priced member had its fee waived, so the trip's fee rate is 0 | Review |
| `mixed_fee_waiver` **(new)** | R6 | Some members waived the fee and some didn't. The trip takes the lead's rate. | Review the trip's price |
| `marketplace_fee_zeroed` **(new)** | R6 | A Boatsetter or GetMyBoat trip whose lead had a fee. Marketplace trips are priced at 0 (risk #29). | Review |
| `open_trip_without_region` | R6 | An open trip whose lead boat has no region | Staff set the boat's region |
| `inquiry_quote_link` **(new)** | R7 | A quote link on a booking that became an inquiry. It has no trip to open. | Review |
| `gmv_only`, `gmv_override_ignored` | R8 | Price taken from the old GMV, or a GMV that disagreed with the price | Review |
| `payment_link_row`, `open_checkout_migrated` | R9 | Payment Link rows migrated as cancelled. Checkouts opened in the last 24 hours. | Review. Links are deactivated and sessions expired at cutover. |
| `refund_synthesized`, `refund_payment_inferred` | R9 | Refunds rebuilt from status, or attached by inference | Review |
| `dispute_legacy_id`, `dispute_payment_guessed` | R9 | Disputes to re-sync | `after-rebuild.ts` |
| `history_payment_added`, `lost_dispute_balance` | R9 | Completed trips filled as paid outside the app. A lost chargeback left as a balance. | Review |
| `history_fill_open_payment` **(new)** | R9 | A completed trip before the cutoff with a payment still clearing or open. The fill left the clearing one out. | Staff check it once the payment resolves |
| `ops_paid_mismatch` | R9 | `booking_ops` paid figures that disagree with the rows | Review |
| `payout_paid_at_filled` **(new)** | R10 | A paid owner payout with no `paid_at`, given its `updated_at` | Review |
| `ops_sent_to_owner_mismatch`, `multiple_agents` | R10 | The old sheet's owner-paid figure disagrees with the payouts. A trip with several agents. | Review |
| `turnaround_shortened`, `clearing_hold_skipped`, `block_skipped`, `quote_hold_skipped`, `recurring_block` | R12 | Calendar fits and conflicts. `block_skipped` also covers a block with an empty range. | Staff check those boats |
| `inbound_email_unlinked` | R13 | An inbound email whose old deal didn't map to an inquiry | Review |
| `review_unlinked` **(new)** | R13 | A review whose booking didn't become a trip | Review |

On the `dev` branch (2026-10-23), before 0088 dropped it, the log held only
`boat_region` (224), `boat_deactivated_no_region` (42), `history_fill_open_payment`,
`history_payment_added` and `ops_paid_mismatch` (1 each).

**Edge cases**

| Case | Handling |
|---|---|
| A party payment split across rows | Merged by session or intent (§8.9). Shared refunds are merged by Stripe refund id. |
| `CHARGEBACK` rows | Payment `SUCCEEDED` plus a dispute. An open dispute counts as paid, and a lost one subtracts. |
| `REFUNDED` rows with no refund rows | A synthesized refund for the rest |
| Unkeyed REFUND rows | Their own refund, attached by `refunded_payment_id` or the intent |
| Refunding money paid twice | No credit. A refund that straddles the overpayment gets a partial credit. |
| Inquiry types (`GENERAL_QUOTE`, `TERM_CHARTER`, `MANUAL`, `MARKETPLACE`) | An inquiry. Priced ones become a trip plus a converted inquiry. |
| Boat-page requests | A boat and times → a `REQUESTED` trip (or `LOST` if past). Priced only if a pricing row exists. |
| Overlap holds (`PROPOSED` with money) | `QUOTED` if future (paid, not reserved), `CANCELLED` if past |
| Booked with $0 | `RESERVED` with pay later and a reason |
| A cancelled boat inside a sold trip | A removed trip boat with no busy row. Its kept money becomes a "Kept from" line. |
| House-account boats | Migrated as they are. Luke's list is applied after cutover with `correctBoatOwner`. |
| Future trips confirmed today | `RESERVED`. Staff reconfirm per boat (6.3). |
| Old proposal and draft links | `legacy_quote_link` → the trip page, after sign-in |
| Open checkouts | Migrated `PENDING` and found by session id. On prod they're expired first (§13). |
| Migrated cancelled trips and dropped boats | `owner_pay_set_at` = the last owner-line edit, so the decision hold applies as for new ones. Needs attention shows only those that ended within the last 30 days or later. Older ones are in the report. |
| Prices of 0 on old rates | Kept as 0. Pricing treats a 0 rate as no rate. |

---

## 11. Fixtures and rehearsal

_History. The rehearsal script, the fixtures and the report were removed after the
switch-over night of 2026-12-22 (every database is past 0088). They are in git history up
to `4c18893d`._

**Fixtures.** `database/scripts/rebuild-fixtures.sql` inserts synthetic legacy rows. The
ids start with `f1f7…` (the rest is an md5, so each is a valid uuid) so they're easy to
spot. It runs only on a throwaway branch from
`redesign-base`, before the rebuild group. The cases:

| Area | Cases |
|---|---|
| Groups | 1. A 2-boat group paid by one session (split rows), with one Stripe refund split across both rows. 15. A cancelled boat inside a sold group, with money kept. |
| Disputes | 2. A `CHARGEBACK` with an opened event (open); one opened and closed `won`; one closed `lost`. 3. A `CHARGEBACK` with no events. |
| Refunds | 4. A `REFUNDED` row with no refund rows, on a completed trip. 5. An unkeyed REFUND row. 6. A trip paid twice and refunded once (no credit), and one where the refund straddles the overpayment (partial credit). |
| Inquiries | 7. A marketplace relay lead with an `inbound_email.deal_id`. 8. A future boat-page request, and a past one. 9. A `GENERAL_QUOTE` priced to `PROPOSED`, a cancelled unpriced one, and an archived inquiry. |
| Calendar | 10. Two future booked trips 15 minutes apart, with 30 minutes' turnaround (fitted). 21. A block overlapping a future trip (skipped and logged), and a recurring block. 24. A quote published 1 hour ago (held) and one published 3 days ago (not held). |
| Rates and boats | 11. A house boat with no net, and a non-house rate with no net. 19. A boat with no location labelled "Venetian Marina", and one at 44°N (both deactivated). |
| Spreadsheet | 12. `booking_ops` with an agent, a commission, `paid_cents` beyond the rows, and a GMV-only trip. |
| Payments and stages | 13. A `PROCESSING` bank debit on a `PROPOSED` trip. 14. A `PENDING` session from today, and one from last week. 16. A future `BOOKED` trip with $0. 17. A `PROPOSED` trip with money, future, and another past. 18. A completed trip before the cutoff with no payments (filled), and one after the cutoff (stays owing). |
| Payouts | 20. Legacy payouts: one `HELD`, one `PAID` `OUTSIDE_APP`, one Zelle `PAID`. |
| Customers | 22. A user with `marketing_emails_enabled = false`, an unsubscribed contact, and a contact who has an account. 23. A booking with a blank email and only a phone. |

`database/scripts/rebuild-fixtures-overlap.sql` adds a future `COMPLETED` booking that
overlaps a future `BOOKED` one on the same boat. 0056's constraint covers `BOOKED` only,
so this can exist. The rebuild **must RAISE** on it.

**What the fixtures must produce.** `database/scripts/rebuild-fixtures-expect.sql`
checks the outcome of each fixture case, row by row, and RAISEs on the first one that
differs. Most V-checks compare the new rows with the temp tables the steps read, so a
change to 0087 that breaks a rule could pass them. This file catches it.

**Rehearsal.** `npm run db:rehearse -- [--fixtures] [--overlap] [--keep] [--name <branch>]
[--parent <neon branch>] [--orphan-payments=remove] [--inactive-logins=deactivate|activate]
[--delete-reviews] [--fix-out <folder>]` runs `database/scripts/rehearse-rebuild.ts`: the
whole chain in the night's order (§13), on a throwaway branch.
1. Make the branch `rh-<timestamp>` (or `--name`) from `redesign-base`, or from
   `--parent` (a copy of `production`, say), with the neon CLI.
2. Guards. The branch must be this run's own: the name was free before, the branch is
   new, its parent is the one asked for, it is neither the default nor a protected
   branch, and the connection string is for the endpoint made with it. Its host must
   differ from `PROD_DATABASE_URL` and from `DATABASE_URL`, and it must have none of the
   rebuild group yet. Every write goes to that branch; the parent is only copied.
3. Apply the fixtures (`--fixtures`) and the overlap case (`--overlap`), if asked. Both
   are written for `redesign-base` and refused with another `--parent`.
4. Run the pre-rebuild fix (below). `--orphan-payments` is passed on to it; when it
   finds rows and the flag is missing it refuses, and the rehearsal fails there. Its
   export goes where step 9's does.
5. Run the runner with `--url-env REHEARSAL_DATABASE_URL --through 0087_rebuild-data`,
   and check 0087 was recorded. The rest waits, because the next three steps read what
   0088 drops.
6. Print `rebuild-report.sql`, then `cutover-checks-0087.sql`: counts of what the
   migrations after the rebuild drop or rewrite without asking (0094's columns, 0095's
   assignments and commissions, what 0088 and 0102 look at).
7. With `--fixtures`, run `rebuild-fixtures-expect.sql`, in a transaction it rolls back.
8. Run `after-rebuild.ts --no-stripe`: every query it makes at 0087, with no key and no
   call to Stripe, and nothing written (it stops before each update, and stamps no
   trip). Its real run against Stripe is the night's; its updates run once beforehand in
   test mode (APP-STATE 16.3).
9. Run the pre-drop fix (below). `--inactive-logins` and `--delete-reviews` are passed
   on to it; when one is needed and missing it refuses, and the rehearsal fails there.
   Its export goes to a temporary folder removed at the end, or is kept in `--fix-out`.
10. Run the runner again, without `--through`, so 0088 to the journal's end land on the
    rebuilt data. Check the journal's last migration was recorded.
11. Fill every trip's stored figures (`trip-figures.ts`), then run it with `--check`,
    which must end "All current." Then print `cutover-checks-0107.sql`: who the first
    scheduled runs would write to, what the first owner-payouts run would pull back,
    boats with expired insurance, and guests who can't sign in on their own (§13.3).
12. Delete the branch by the id it was made with, unless `--keep`, and check the project
    no longer lists it. If the delete fails, the last lines say the branch was not
    deleted, never "Rehearsal passed."

It refuses to start when `PROD_DATABASE_URL` is unset, since it couldn't rule the prod
host out. A new branch that fails the name, parent or default/protected check is named with its id
and left for a person to delete. One whose connection string can't be read, or isn't the
new endpoint's, is deleted at once. One that fails the host or rebuild-group check is
deleted at the end, unless `--keep`.

Each step prints how long it took. With `--overlap`, it stops after step 5: the rebuild
must fail on the overlap. It exits non-zero on any failure, or when `--overlap` did not
fail. A branch made from `production` holds real customer data: delete it once it has
been read.
`npm run db:rehearse -- --report <ENV_NAME>` prints only the report, on a session that
can't write, against the database that variable points at. The report reads the legacy
tables, so it works only before 0088.
`npm run db:rehearse -- --checks <ENV_NAME>` prints only the checks, the same way: the
0087 file where `rebuild_log` is still there, the 0107 file where the journal's last
migration is recorded, and a refusal anywhere else. The 0107 lists name guests, owners
and captains, so their output stays out of git.

**The pre-rebuild fix** (`database/scripts/pre-rebuild-fix.ts`, `npm run
db:pre-rebuild-fix`). 0087 carries a payment by joining it to its booking (R9), and the
old app let a booking be deleted and left its payment behind. Such a row is carried
nowhere, so V4 refuses the whole rebuild: "money received differs" when it was received,
"legacy payment row not mapped" in any status. The first rehearsal on a copy of
production stopped there on one row; `redesign-base` has none. That payment was
cancelled or a test (Aidan, 2026-12-18), so its record is saved to a file and removed.
The fix runs on the old schema, before the migration through 0087 (on the night, after
the `pre-rebuild` branch, so that branch keeps the row):
- It **finds** the rows of the old `payment` table whose `payable_type` is BOOKING and
  whose `payable_id` is no booking's id, whatever their status. It prints how many, and
  per status the count and the sum in cents.
- It **refuses, and changes nothing**, until it is given `--orphan-payments=remove`. No
  flag gets a refund or an owner payout past: a row that is itself a refund, a refund
  row that points at one of them (`payment.refunded_payment_id`) or an owner payout that
  does (`owner_payout.payment_id`) stops it, with a count, and is decided by hand. Both
  pointers are `ON DELETE SET NULL`, so the delete would quietly empty them: they are
  counted before it, with the rows locked.
- One transaction: lock, count, write each row whole as one JSON line (the shape of
  the pre-drop fix's whole-row lines) and sync the file, delete, ask the condition again
  (it must find none), commit. The file is `pre-rebuild-fix-<host>-<time>.jsonl` in
  `~/kos-cutover-exports` (or `--out`), readable by its owner only; a folder inside git
  that isn't ignored is refused. A second run finds nothing, writes no file and exits 0.
  Where the rebuild has already run it says so and exits 0.
- Targets and `--dry-run` as the pre-drop fix: `--url-env <NAME>`, or `--prod
  --confirm-prod=<prod host>` from `main`, and no default. It prints counts,
  sums and the host, never a value of a row.

The condition, the refusals and the export's shape are in `pre-rebuild-fix.rules.ts`,
with tests that compare them with 0087 and with the foreign keys the old migrations made.

**The pre-drop fix** (`database/scripts/pre-drop-fix.ts`, `npm run db:pre-drop-fix`).
0100 and 0102 each start with a guard that refuses the whole file while a value they
drop holds data. On old data they do: `redesign-base` has 8 logins with old terms and
privacy dates, one captain with a city, state and zip, and one login whose status isn't
ACTIVE. 0088 starts with a guard too (§12): it refuses while a login's Stripe customer id
is on no customer row, as it is for a guest who signed up and never booked. The fix runs
after 0087 and before 0088 (on the night, after the branch kept at 0087, so that branch
keeps the originals):
- It **exports first**: one JSON line per value (table, row id, column, value, and who:
  an email or a boat's name) to a file in `~/kos-cutover-exports` (or `--out`), readable
  by its owner only. A folder inside git that isn't ignored is refused: the repo is
  public. After 0100 the file is the only copy outside the kept branch.
- It **clears** exactly what 0100's guard reads and 0100 drops: `boat.average_rating`
  and `total_reviews`, `user.terms_accepted_at` and `privacy_policy_accepted_at`, and
  the captain profile's wish-list fields. For 0102 it sets `user.status` to ACTIVE. For
  0088 it clears `user.stripe_customer_id` on exactly the logins its guard lists; an id
  a customer row has is left alone.
- It **refuses, and changes nothing, where there is no safe answer**: a login that isn't
  ACTIVE needs `--inactive-logins=deactivate` (switched off the way the app does it:
  banned with a reason, signed out, reset links spent, a line on its Activity) or
  `=activate` (the old status is forgotten); reviews need `--delete-reviews` (each row
  exported whole, then deleted); a CANCELLED campaign, an OUTSIDE_APP owner account or
  a WORKED commission stops it, with a count, and is decided by hand.
- One transaction: lock, export, clear, run the three guards' own conditions (they must
  pass), write and sync the file, commit. A second run finds nothing and writes no
  file. Where 0088, 0100 or 0102 has already run, that part is skipped and said.
- Targets: `--url-env <NAME>`, or `--prod --confirm-prod=<prod host>` from
  `main`. One of the two must be given: unlike `db:figures` it has no default,
  so a run that names no database clears nothing. `--dry-run` prints the counts and
  changes nothing. It prints counts and the host, never a value.

The guard conditions, the list of columns and the refusals are in
`pre-drop-fix.rules.ts`, with tests that compare them with the three migration files.

**After applying** (`database/scripts/after-rebuild.ts`, test or live mode by
deployment; `--live` writes to prod, so it needs `--confirm-prod=<prod host>` and
`main`, as the runner does; `--no-stripe` in a rehearsal, which runs every
query, asks Stripe nothing and writes nothing at all, the stamp below included):
- re-sync disputes logged `dispute_legacy_id` or `dispute_payment_guessed` from Stripe
- backfill `stripe_fee_cents`, `stripe_charge_id`, `stripe_method_type` and `method`
- list `PENDING` payments with their Stripe status
- mark every trip's stored figures behind (`trip.figures_stale_at`), where that column
  exists

It is safe to re-run. It reads `rebuild_log` to find the disputes, so it runs at 0087,
before 0088 drops the log. It reads what the database has first, and exits 0 on either
side:
- **At 0087** (the cutover): the disputes come from the log. `trip.figures_stale_at`
  isn't there yet (0105 adds it), so the last step is skipped and says so. Nothing is
  lost: 0105's column default marks every trip behind when it lands.
- **After 0088:** it says `rebuild_log` is gone. It re-syncs only the `legacy:`
  placeholders still on record, which say what they are, and counts the other disputes
  it left alone: the ones whose payment was guessed can't be told from the rest without
  the log, which the branch kept at 0087 still has. From 0105 on it stamps every trip.
- **Before 0084:** it refuses; there is nothing rebuilt to work on.

The parts with no database or Stripe in them (`planFor`, and Stripe's statuses and
method types in the app's terms) are in `after-rebuild.rules.ts`, with tests.

---

## 12. Dropping the old (0088, wave 4)

It runs in this order, in one transaction:
1. **A guard.** It stops the migration if any user's Stripe customer id is on no
   customer row. 0087 copied the ids of the accounts it made customers from, and of the
   latest legacy payments. Any other id would go with `user.stripe_customer_id` and leave
   no trace. The error lists up to 20 users. The pre-drop fix (section 11) exports and
   clears these ids before 0088 runs, so on the night this guard should find nothing. If
   it still refuses, put each id on its customer, or clear it on the user, then run 0088
   again.
2. **The two columns that still point at `booking`:** `review.booking_id` and
   `inbound_email.deal_id`, with their foreign keys.
3. **The 16 tables, without CASCADE.** Anything else that depends on them, such as a
   view or a foreign key made outside the migrations, stops the run instead of quietly
   going too.
4. The old columns on `boat`, `app_setting` and `user`, then the old enums.

```sql
-- kos:tx-group drop-legacy
-- The old model goes (SCHEMA §12): the booking tables, the legacy payment and payout tables,
-- pricing tiers, blockings, marketing contacts and 0087's helper tables, the columns the new
-- model replaced, and the enums only those used.
--
-- First it refuses if a user's Stripe customer id is on no customer row. 0087 copied the ids
-- of the accounts it made customers from and of the latest legacy payments, so any other one
-- would go with user.stripe_customer_id and leave no trace.
DO $$
DECLARE
  missing text[];
BEGIN
  SELECT array_agg(u.id::text ORDER BY u.id) INTO missing
  FROM "user" u
  WHERE nullif(btrim(u.stripe_customer_id), '') IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM customer c WHERE c.stripe_customer_id = btrim(u.stripe_customer_id));
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION '0088: % user(s) have a Stripe customer id that no customer row has: %',
      cardinality(missing), array_to_string(missing[1:20], ', ')
      USING HINT = 'Put each id on its customer, or clear it on the user, then run 0088 again.';
  END IF;
END $$;
--> statement-breakpoint
-- The two columns that still point at booking go first, and their foreign keys with them. The
-- tables then drop without CASCADE: anything else that depends on them, such as a view or a
-- foreign key made outside the migrations, stops the run instead of quietly going too.
ALTER TABLE "review" DROP COLUMN "booking_id";
--> statement-breakpoint
ALTER TABLE "inbound_email" DROP COLUMN "deal_id";
--> statement-breakpoint
DROP TABLE "booking_crew", "booking_expense_line", "booking_event", "booking_status_history", "booking_ops",
  "booking_pricing", "legacy_owner_payout", "legacy_payment", "booking", "booking_group", "boat_pricing_tier",
  "boat_blocking", "marketing_contact", "rebuild_booking_map", "rebuild_payment_map", "rebuild_log";
--> statement-breakpoint
ALTER TABLE "boat" DROP COLUMN "deposit_amount", DROP COLUMN "cleaning_fee", DROP COLUMN "currency",
  DROP COLUMN "timezone", DROP COLUMN "advance_booking_days";
--> statement-breakpoint
ALTER TABLE "app_setting" DROP COLUMN "service_fee_fixed_cents";
--> statement-breakpoint
ALTER TABLE "user" DROP COLUMN "marketing_emails_enabled", DROP COLUMN "stripe_customer_id";
--> statement-breakpoint
DROP TYPE "BookingType", "BookingStatus", "BookingSource", "BookingExpenseCategory", "BookingExpenseLineSource",
  "PaymentStatus", "PaymentType", "PaymentMethodType", "PayableType", "BlockingType", "OwnerPayoutStatus", "timezone";
```

W4-2 deleted the matching TS (tables, columns, enums, relations) and ran
`schema-sync rebaseline 0088`, so `drizzle-kit generate` reports no changes. On prod,
0088 runs on the cutover night, after the branch kept at 0087 and the pre-drop fix
(§13). The same run then applies 0089 (§6) and the rest, each in a transaction of its
own, so a refusal there leaves 0088 in place.

---

## 13. Running it on prod

_History: done on 2026-12-22 (APP-STATE 16.8). The one-time scripts this section names
(`after-rebuild.ts`, the pre-rebuild and pre-drop fixes, the checks, `cutover-stripe.ts`)
were removed afterwards and are in git history up to `4c18893d`._

One night, one release (rewritten 2026-12-13). APP-STATE section 16 is the checklist to
follow, with what to expect at each step and what to do if it differs; the step numbers
below are its. This section says why each thing sits where it does.

**Why not two releases.** The app at HEAD needs the schema at 0107 (`trip.source`,
`booked_at`, `figures_stale_at`, `trip_figures`, chat, payout release). 0091 to 0107 come
after 0088 in the journal and the runner applies in journal order, so nothing reaches
0107 without the drop. Reordering isn't worth it: 0102's `DROP TYPE` needs 0088's drop
first, and the trial database has recorded this order. The week of old tables to compare
against is two kept Neon branches instead.

**Where prod stands.** At 0080: `main`'s journal ends at
`0080_direct-deposit-since`, and the runner migrates prod from `main` only. The
rehearsal on a copy of production read the same from the database on 2026-12-18
(APP-STATE 16.1). The runner's "Last applied:" line says it again on the night, and
the same commands work from 0080 or 0083: 0081 to 0083 run one file each, ahead of the
rebuild group.

### 13.1 The chain, and why each step is where it is

| Night step | Schema | What runs | Why there |
|---|---|---|---|
| 2 to 4 | old | `MAINTENANCE=1`; `cutover-stripe.ts --live`; `MAINTENANCE_WEBHOOKS=1`; the Stripe webhook seen answering 503 | 0084 renames `payment` and `owner_payout` under the old app, so it must take no writes. `cutover-stripe.ts` reads `stripe_event`, which the old schema has. The Stripe webhook stays open until the script says quiet, so payments in flight land on the old code. |
| 5 | old | Reviewed fixes to the old data, if the rehearsal on a copy wrote any down | 0087's R0 and R12 checks and 0088's guard read rows a week of new bookings can change. Before the branch, so step 7 rehearses them too. |
| 6 | old | Neon branch `pre-rebuild-<date>`, kept | The only way back. Taken only after the 503 is seen: an event the old app answered 200 after the branch would be gone after a restore, and Stripe wouldn't send it again. |
| 7 | a copy | `npm run db:rehearse -- --parent pre-rebuild-<date> …` | The whole chain on tonight's data, on a throwaway child. Production is dark, so the child is identical: the real run becomes a repeat. A refusal after 0088 on production would leave the old tables dropped and a build that needs 0107; here it costs nothing. |
| 7b | old | `npm run db:pre-rebuild-fix -- --prod --confirm-prod=<prod host> --orphan-payments=remove`, first with `--dry-run` | 0087 carries a payment by its booking, so a payment whose booking is gone stops the rebuild at V4. The fix exports each such row to a file, then removes it (§11). After the branch, so `pre-rebuild-<date>` keeps the row; after step 7, which has just run the same fix on tonight's copy; before step 8, which it clears the way for. |
| 8 | 0080 → 0087 | `npm run db:migrate:prod -- --confirm-prod=<prod host> --through 0087_rebuild-data` | 0081 to 0083 one file each, then 0084 to 0087 as one transaction (`rebuild`): all of it or none. `--through` holds the other 20 back, because the next three steps read what 0088 drops. |
| 9 | 0087 | `npm run db:rehearse -- --report PROD_DATABASE_URL`, then `-- --checks PROD_DATABASE_URL` | The report reads `rebuild_log`, the maps, `booking*` and `trip.channel`: 0088 drops the first three and 0107 renames the last. The checks at 0087 read the columns 0094 drops. Both on a session that can't write. |
| 10 | 0087 | `npx tsx database/scripts/after-rebuild.ts --live --confirm-prod=<prod host>` | It finds the disputes to re-sync in `rebuild_log` (§11). It updates disputes and payments a statement at a time, so it asks for the host and the branch like every other script that writes to prod. |
| 11 | 0087 | Neon branch `at-0087-<date>`, kept | The last moment the old tables, the log and the maps exist. Before the fix, so it also keeps the values the fix clears. |
| 12 | 0087 | `npm run db:pre-drop-fix -- --prod --confirm-prod=<prod host> --inactive-logins=…` | 0088 refuses while a login's Stripe customer id is on no customer row, and 0100 and 0102 refuse while the columns they drop hold data. The fix exports every value to a file first, then clears it (§11). After 0087 because it needs the rebuilt tables; before 0088 so the whole run after it is uninterrupted. |
| 13 | 0087 → 0107 | `npm run db:migrate:prod -- --confirm-prod=<prod host> --include-drop` | No `--through`: 20 files, each its own transaction. `--include-drop` says steps 9 to 12 are done: on prod the runner refuses any run that would apply 0088 without it, so step 8 with `--through` forgotten applies nothing. |
| 14 | 0107 | `set-super-admin.ts <email> --prod --confirm-prod=<prod host>` | No migration makes a super admin, and refunds, owner pay, settings and the team each need one. It writes an `event` row, which needs 0085. |
| 15 | 0107 | `npm run db:rehearse -- --checks PROD_DATABASE_URL` | The two sets the first owner-payouts run would reverse, read from production itself before anything can run. |
| 17 | 0107 | Both maintenance variables removed from Vercel; nothing redeployed | A deployment keeps the variables it was built with. The old deployment stays dark; the build made next comes up without them. Built with them, the new build would be born in maintenance and a promote would put a dark site live. |
| 18 | 0107 | `git push origin main`; Vercel builds, not promoted | The build reads the database (the featured boat pages are built ahead of time), so it comes after 0107. It also means a failed night leaves GitHub untouched. |
| 19 | 0107 | Promote, between 0:00 and 9:00 local in every region with trips | The first `tick` is within 15 minutes. Its guest emails have a "from 9:00" or "from 10:00 local" gate and no upper bound, and their dedupe keys are new, so nothing the old app sent holds them back. |
| 20 | 0107, new build live | `npm run db:figures -- --prod --confirm-prod=<prod host>`, then with `--check` | Only once the build that stamps trips is live: an older build doesn't mark what it changes, so a row filled before could go wrong with no flag (`--all` repairs that). |

**What each script needs to be at.** `pre-rebuild-fix.ts` works only before 0084 and
exits 0 from there on. `rebuild-report.sql`, `rebuild-fixtures-expect.sql`
and `cutover-checks-0087.sql` run only between 0087 and 0088. `after-rebuild.ts` exits 0
on both sides of 0088 but finds guessed disputes only before it. `pre-drop-fix.ts` runs
from 0087 on and skips what 0088, 0100 or 0102 has already dropped. `trip-figures.ts` and
`cutover-checks-0107.sql` need 0107. `set-super-admin.ts` needs 0085.

**Where each runs from.** `migrate.ts`, `trip-figures.ts`, `pre-rebuild-fix.ts`,
`pre-drop-fix.ts`, `set-super-admin.ts` and `after-rebuild.ts --live` refuse production unless
`main` is checked out and the host is typed back in `--confirm-prod`; they share
one rule (`database/scripts/target.rules.ts`), which also refuses every other run while
`PROD_DATABASE_URL` is unset, since the prod host can't be ruled out then.
`cutover-stripe.ts --live` and `after-rebuild.ts --live` pair the live Stripe key with
`PROD_DATABASE_URL` and nothing else. `--report` and `--checks` take the name of an env
var and open a session that can't write. So the night runs with the one
folder switched to `main`, fast-forwarded to `dev` and not pushed.

### 13.2 What can stop a migration, and what it leaves

Each file is one transaction with a 10 second lock timeout; "refuses" means nothing from
that file landed.

| File | Refuses when | Left behind |
|---|---|---|
| 0084 to 0087 | Any of 0087's 46 checks: money not in USD, a sold booking with no boat or times, two trips truly overlapping on one boat (R12), a V check | The four roll back together. 0081 to 0083 may have landed; they change only old data. A payment whose booking is gone stops V4. The pre-rebuild fix exports and removes it (§11): run it, then run again. |
| 0088 | A login's Stripe customer id is on no customer row; anything unexpected depends on a dropped table (no CASCADE) | Prod at 0087. The pre-drop fix exports and clears those ids (§11): run it, then run again. |
| 0089 | A boat's map pin in another SRID, or coordinates that can't be longitude and latitude | 0088 is in. Fix or clear the pins, run again. |
| 0094 | Something depends on `two_factor` | It drops old login address fields and a few boat fields **without asking**. The checks at 0087 count them. |
| 0095 | Never | It un-assigns trips and leads from logins that aren't an admin or the guest's broker, and cancels some owed commissions. The checks print the counts before and after. |
| 0100 | A review, a rating, a terms date or a captain wish-list field holds data | The pre-drop fix exists for this. |
| 0102 | A login that isn't ACTIVE; a CANCELLED campaign; an OUTSIDE_APP owner account; a WORKED commission | The fix settles the first with `--inactive-logins`; it stops on the other three for a decision. |
| 0103, 0104, 0107 | A CHECK the backfill missed (not expected); an add-on price below zero | Fix the row, run again. |
| any | "canceling statement due to lock timeout" | Run the same command again. |

A refusal from 0088 on happens with the old tables possibly gone and the site dark.
That is why step 7 runs the chain on tonight's data first, and why step 13's answer to a
refusal that can't be fixed in the window is the restore.

### 13.3 What the first scheduled runs do

Vercel's documentation says crons run on the production deployment only, so nothing
should run until the promote. **Nobody has checked that on this project** (whether the
schedule is registered when the build is made or when it is promoted): step 18 looks,
in Vercel's logs and in the checks' "Messages made in the last 2 hours". There is no
switch that holds one job. The schedule has five entries (`vercel.json`):

| Run | When | On migrated data it |
|---|---|---|
| `tick` | Within 15 minutes of the promote | Emails trip details for boats starting within 48 hours (from 9:00 local), balance reminders (from 9:00), thank-yous for trips ended 1 to 3 days ago (from 10:00). Alerts the team about Reserved trips starting soon. Completes ended trips, loses expired quotes. |
| `daily` | 13:00 UTC | Captains of boats starting tomorrow. Owners whose boat's insurance ends within 30 days. On the 1st to the 3rd: a statement to every owner but the fleet with a trip or a payout last month. **`close-stale-leads` closes every migrated New or Replied lead that has been quiet 21 days, or whose fixed date passed with nothing since, as "no answer", all in the one run** (no message is sent; each gets a timeline line). The run's other steps (`stripe-reconcile`, `clear-old-sessions`, `trip-figures-audit`) write to no guest or owner; what each does on migrated data hasn't been read through for this table. |
| `marketing-sync` | :30 every hour, so within the hour after the promote | Pushes to Resend every customer whose consent or unsubscribe hasn't been pushed yet (`resend_synced_at` empty, with consent, an unsubscribe or a Resend id on record). On migrated data that can be the whole mailing list on the first runs. It sends no email and adds nobody without consent on record. (So it was that night. Once the change of 2026-12-23 is live, everyone who gets marketing email goes on Resend's lists, rule 14.2.) |
| `calendar-sync` | :00 every hour | Imports each boat's outside calendar feeds (iCal), then flags imports that clash with a trip. If the rebuild carried a boat's feed addresses over, they are fetched on the first run (not checked on a copy of prod yet). |
| `owner-payouts` | 15:00 UTC | Before any release, it **reverses** held transfers: every HELD payout whose owner isn't the trip boat's owner now (0087 takes the boat's current owner where the booking had none), and held money above the migrated owner pay. No super admin approves that. Releases wait for an approval and a release (0099 approves nobody). |

`cutover-checks-0107.sql` lists these from the data (the guest, captain, owner and
payout lists by name; the leads `close-stale-leads` would close and the customers
`marketing-sync` would push as counts; `calendar-sync` has no list): every rehearsal prints it
after the figures fill, and `npm run db:rehearse -- --checks <ENV_NAME>` prints it
alone. The two reversal lists must be empty, or each row understood, before the promote
(step 15) and again before 15:00 UTC (step 23). On a rehearsal copy, a local run of
`tick` and `daily` followed by the checks' last list ("Messages made in the last 2
hours") shows exactly who was written to; `owner-payouts` is never called there, because
test keys can't see live transfers.

**Also new at the switch**
- **Expired insurance is a hard refusal** (`boat-rules.ts`, `INSURANCE_EXPIRED`): a boat
  whose `insurance_expiry` has passed can't be booked or quoted by anyone. Production
  never enforced it. The checks list those boats; Luke decides each before the night.
- **Old proposal links** (`/bookings/proposal/<token>`) redirect to the trip, which asks
  for a login whose verified email is the customer's. Guests with no email, or only a
  marketplace relay address, have no way in on their own. The checks list them.
- **KOSi**, Luke's own back office, finds website leads by searching for the old team
  email (subject "New inquiry", a "Customer" line). The new app sends "New lead: …" with
  "Guest". Its intake stops silently at the promote unless that is planned for.

### 13.4 The rehearsal on a copy of prod

`npm run db:rehearse -- --parent production --name prod-rehearsal-<date> --keep
--orphan-payments=remove --inactive-logins=deactivate --fix-out <a folder outside git>`
runs §11's steps on a
child of `production`. The script proves the child is its own before it writes (§11
step 2); `--fixtures` and `--overlap` are refused with another parent. It prints each
step's time: 0087's sets the length of the night, and on copies of production on
2026-12-18 the files 0081 to 0087 took about 11 seconds together (APP-STATE 16.1).
`--keep` leaves the copy at 0107 for the click-through. It holds real customer data:
delete it the day it's read.

What it can't prove: `after-rebuild.ts --live`. Test keys can't see live charges, so the
rehearsal runs it with `--no-stripe`, which writes nothing. Its first real run is step
10. It only fills gaps and is safe to repeat. Its updates run once beforehand in test
mode on the dev copy (APP-STATE 16.3), so the night isn't the first time they execute.

The rehearsal's output on a copy of prod is customer data: the report's merge check and
the 0107 lists print names, emails and phone numbers. It stays outside git.

**The restore, practised in its real shape.** The way back for steps 8 to 17 is
`neon branches restore production pre-rebuild-<date> --preserve-under-name
failed-cutover-<date> --project-id plain-base-30929906`: it overwrites the project's
default branch from its own child while a second child (`at-0087`) exists. So practise
that shape, not a restore between two unrelated branches: a copy, a child of it, migrate
the copy through 0087, a second child, restore the copy from the first child, then run
the runner on the copy's same connection string with `--through
0080_direct-deposit-since`. It must print the same host, "Last applied:
0080_direct-deposit-since" and "nothing to apply". The commands are in APP-STATE 16.4.
A restore in this shape ran once, on 2026-12-18, on a copy of the dev base, and took
under a second (APP-STATE 16.1). It has not run on a copy of production yet; if Neon
refuses it there, the plan needs another way back before a night is picked.

### 13.5 Going back

- **Dark, nothing migrated (steps 1 to 7b):** remove the variables and redeploy the old
  deployment. Then, in the folder and still on `main`, `git reset --hard
  origin/main` (`git status`: "up to date with 'origin/main'") and `git
  switch dev`: step 1 fast-forwarded the local `main` to the new code
  without pushing, and a later push of it would put the new app on the old database.
  Expired checkouts stay expired; Payment Links can be switched on again by hand. Fixes
  run at step 5 stay unless prod is restored from `pre-fix-<date>`.
- **Migrating, not promoted (steps 8 to 17):** the restore above, then `npm run
  db:migrate:prod -- --confirm-prod=<prod host> --through 0080_direct-deposit-since`
  (it must print "Last applied: 0080_direct-deposit-since" and "nothing to apply"; run
  it before the reset, since the old runner has no `--through`), then the same. Every
  write path of the old app was refused and the branch was made after Stripe's 503, so
  nothing is lost; Stripe sends the held events again.
- **The build fails (step 18):** stay dark, fix, push again. To give up instead: the
  restore and its check (stage 2), then, just before the reset, GitHub's `main` goes back
  to the old commit written down at step 1 by a force-push: APP-STATE 16.6 stage 3.
- **After the promote:** fix forward. The old code can't read the new schema, so
  Vercel's instant rollback is no way back, and restoring `pre-rebuild` would lose every
  booking and payment made since while Stripe keeps the money. The new app can be paused
  only if its own maintenance switch was built in its own route handlers and tested
  (APP-STATE 16.2): the old app's switch doesn't come across in a merge, because the
  routes differ. `at-0087-<date>` is for looking things up.

**Kept afterwards:** `pre-rebuild-<date>`, `at-0087-<date>` (the report can be run on it
any time with `--report`), and the two fixes' export files.

## 14. Chat (0097)

Each trip's messages between its guest and the KOS team, with the trip's key updates in
the same thread (ARCHITECTURE 7.1, PORTALS 3.6), owned by `features/chat`. The file is
`database/schema/tables/chat.table.ts`, word for word, with the imports left out. Unlike
every other table, the keys are the snake_case column names: Neon Realtime's live rows
carry Postgres's names, so the rows the server reads and the rows that arrive live have
one shape, and the live queries alias only computed fields.

```ts
/**
 * A trip's conversation: the guest on one side, the KOS team on the other
 * (admins, and the broker the trip is assigned to). One per trip for now.
 * Each side has one read mark, the team's shared by everyone on it, and the
 * time that side was last emailed about what's waiting.
 */
export const chatConversations = pgTable("chat_conversation", {
  id: pk(),
  trip_id: uuid("trip_id")
    .notNull()
    .unique()
    .references(() => trips.id, { onDelete: "cascade" }),
  created_at: createdAt(),
  /** When its newest line was posted: the inboxes' order. */
  last_message_at: ts("last_message_at").notNull(),
  /** What each side has read: everything posted by then. Null: never opened. */
  guest_read_at: ts("guest_read_at"),
  team_read_at: ts("team_read_at"),
  /** When each side was last emailed that something is waiting (the chat-nudges job). */
  guest_nudged_at: ts("guest_nudged_at"),
  team_nudged_at: ts("team_nudged_at"),
});

/** A line in a thread, as posted. Lines are never edited or deleted. */
export const chatMessages = pgTable(
  "chat_message",
  {
    /** A message's id is made by the browser, so the row it shows while sending and the saved one share it. */
    id: pk(),
    conversation_id: uuid("conversation_id")
      .notNull()
      .references(() => chatConversations.id, { onDelete: "cascade" }),
    /** GUEST or TEAM wrote it; UPDATE is a trip update the app posted (domain/trip-updates.ts). */
    sender: text("sender", { enum: CHAT_SENDERS }).notNull(),
    /** Who wrote it. Null for an update, and once the writer's login is deleted. */
    author_user_id: uuid("author_user_id").references(() => users.id, { onDelete: "set null" }),
    /** Trimmed, 1 to 4,000 characters (chat.validation.ts); an update's words as posted. */
    body: text("body").notNull(),
    created_at: createdAt(),
  },
  (t) => [
    index("chat_message_conversation_idx").on(t.conversation_id, t.created_at),
    check("chat_message_sender_valid", oneOf(t.sender, CHAT_SENDERS)),
    check("chat_message_body_length", sql`char_length(${t.body}) BETWEEN 1 AND 4000`),
  ]
);
```

- **Times.** A message's `created_at` is the use case's clock (`ctx.now`); an update's is
  its event's (`logEvent`'s time, so a use case's lines keep its events' order). The read
  marks and `last_message_at` only move forward (`greatest`).
- **Unread** for a side: the other side's lines after its read mark (all of them before
  its first). For the guest that's the team's messages and the updates; for the team,
  the guest's messages. It is never stored. The team's mark is one for everyone on the
  team: any admin or the trip's broker reading it clears it for all of them.
- **A second thread on a trip** (a captain and the guest, say) would add a `kind` column
  and make the unique (`trip_id`, `kind`). Nothing else in the table assumes one.
- **Realtime.** Enabling Neon Realtime on a branch needs no migration: no publication,
  trigger or grant, only a primary key on each table a live query reads (`trip`,
  `customer`, `trip_boat`, `boat` and `user` have theirs).
