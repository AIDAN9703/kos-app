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
