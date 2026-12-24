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
  /** How long an owner has to answer an ask for a trip more than 7 days out (PORTALS 7.4). */
  ownerAnswerHours: number;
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
  ownerAnswerHours: 24,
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
  defaultMarkupPercent: 15,
  /** Boatsetter and GetMyBoat trips carry no KOS service fee (Luke #11). */
  marketplaceServiceFeeBps: 0,
  messageRetryLimit: 5,
  processingStaleDays: 7,
  /**
   * The owner's answer window (PORTALS 7.4). More than ownerAnswerFarDays
   * out, the owner has app_setting.owner_answer_hours; from
   * ownerAnswerNearWithinHours to that, ownerAnswerMidHours; closer,
   * ownerAnswerNearHours. The deadline is never later than
   * ownerAnswerCapHours before the start; under that, staff call instead.
   */
  ownerAnswerFarDays: 7,
  ownerAnswerMidHours: 8,
  ownerAnswerNearWithinHours: 48,
  ownerAnswerNearHours: 2,
  ownerAnswerCapHours: 3,
  /** Texts to owners go only from 8 AM to 9 PM, boat-local (short notice overrides it). */
  ownerTextFromHour: 8,
  ownerTextUntilHour: 21,
  /**
   * Offers go by text only from noon to 8 PM in Miami, daytime from New York to Alaska: nobody's
   * own time zone is on record (rule 14.9). On Sundays from 2 PM: Texas allows none before noon
   * its time. An email after 7 PM is followed the next day.
   */
  offerTextFromHour: 12,
  offerTextSundayFromHour: 14,
  offerTextUntilHour: 20,
  offerTextLastStartHour: 19,
  /** The date stays held this long past the owner's deadline, for staff to call. */
  ownerHoldGraceHours: 2,
} as const);
