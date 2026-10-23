import { z } from "zod";

const whole = (what: string, min: number, max: number) =>
  z
    .number({ invalid_type_error: `${what} must be a number.` })
    .int(`${what} must be a whole number.`)
    .min(min, `${what} can't be under ${min}.`)
    .max(max, `${what} can't be over ${max}.`);

/**
 * The settings screen's policy numbers. Every field is optional: one row is
 * saved at a time. The ranges are app_setting's CHECKs (updatePolicy checks
 * them again, with the same words).
 */
export const updatePolicySchema = z
  .object({
    serviceFeeBps: whole("The service fee", 0, 2000),
    depositBps: whole("The deposit", 0, 10000),
    balanceDueDays: whole("Balance due", 0, 60),
    quoteHoldHours: whole("The quote hold", 1, 336),
    balanceReminderDays: whole("The balance reminder", 0, 30),
    notConfirmedAlertHours: whole("The not-confirmed alert", 1, 336),
    brokerMaxDiscountBps: whole("The broker discount limit", 0, 10000),
    priceRoundingCents: whole("The guest price rounding", 1, 10000),
    mailingAddress: z.string().max(500, "Keep the address under 500 characters.").nullable(),
  })
  .partial();

export type UpdatePolicyInput = z.infer<typeof updatePolicySchema>;
