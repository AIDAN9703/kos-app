import { describe, expect, it } from "vitest";
import { DEFAULT_POLICY, RULES } from "./policy";

describe("DEFAULT_POLICY", () => {
  it("holds the business-rules defaults", () => {
    expect(DEFAULT_POLICY).toEqual({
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
  });

  it("can't be changed by accident", () => {
    expect(Object.isFrozen(DEFAULT_POLICY)).toBe(true);
  });
});

describe("RULES", () => {
  it("holds the code constants", () => {
    expect(RULES).toEqual({
      checkoutHoldMinutes: 30,
      checkoutGraceMinutes: 5,
      checkoutReuseMinMinutes: 5,
      tripDetailsHoursBefore: 48,
      reminderLocalHour: 9,
      thankYouLocalHour: 10,
      inquiryReplyHours: 24,
      inquiryAlertHours: 20,
      alertLookbackHours: 48,
      insuranceReminderDays: 30,
      defaultMarkupPercent: 15,
      marketplaceServiceFeeBps: 0,
      messageRetryLimit: 5,
      processingStaleDays: 7,
      ownerAnswerFarDays: 7,
      ownerAnswerMidHours: 8,
      ownerAnswerNearWithinHours: 48,
      ownerAnswerNearHours: 2,
      ownerAnswerCapHours: 3,
      ownerTextFromHour: 8,
      ownerTextUntilHour: 21,
      offerTextFromHour: 12,
      offerTextSundayFromHour: 14,
      offerTextUntilHour: 20,
      offerTextLastStartHour: 19,
      ownerHoldGraceHours: 2,
    });
    expect(Object.isFrozen(RULES)).toBe(true);
  });
});
