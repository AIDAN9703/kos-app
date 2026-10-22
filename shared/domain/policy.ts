/**
 * The policy numbers. Settings (`app_setting`) are the ones Luke can change
 * without new code; each trip snapshots the ones it was priced with. RULES are
 * code constants, not settings.
 */
export interface Policy {
  serviceFeeBps: number;
  depositBps: number;
  balanceDueDays: number;
  quoteHoldHours: number;
  balanceReminderDays: number;
  notConfirmedAlertHours: number;
  brokerMaxDiscountBps: number;
  priceRoundingCents: number;
  mailingAddress: string | null;
  updatedAt: Date | null;
}

/** The business-rules defaults (section 16): 3.99% fee, 50% deposit, due 7 days before. */
export const DEFAULT_POLICY: Policy = Object.freeze({
  serviceFeeBps: 399,
  depositBps: 5000,
  balanceDueDays: 7,
  quoteHoldHours: 48,
  balanceReminderDays: 3,
  notConfirmedAlertHours: 48,
  brokerMaxDiscountBps: 1000,
  priceRoundingCents: 500,
  mailingAddress: null,
  updatedAt: null,
});

export const RULES = Object.freeze({
  /** Stripe Checkout's minimum session life. */
  checkoutHoldMinutes: 30,
  /** A checkout hold outlives its session by this much (ARCHITECTURE 5.1). */
  checkoutGraceMinutes: 5,
  /** An open checkout is reused only with more than this left. */
  checkoutReuseMinMinutes: 5,
  tripDetailsHoursBefore: 48,
  reminderLocalHour: 9,
  thankYouLocalHour: 10,
  /** The site promises a reply within 24 hours (rule 5.3). */
  inquiryReplyHours: 24,
  inquiryAlertHours: 20,
  alertLookbackHours: 48,
  insuranceReminderDays: 30,
  /** Owners are paid the day after the trip (rule 11.2). */
  ownerPayoutDelayHours: 24,
  defaultMarkupPercent: 15,
  /** Boatsetter and GetMyBoat trips carry no KOS service fee (Luke #11). */
  marketplaceServiceFeeBps: 0,
  messageRetryLimit: 5,
  processingStaleDays: 7,
} as const);
