import { z } from "zod";

/** A calendar day, not one still to come. */
const pastDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the date")
  .refine((v) => !Number.isNaN(new Date(`${v}T12:00:00Z`).getTime()), "Pick the date")
  .refine((v) => new Date(`${v}T12:00:00Z`).getTime() < Date.now() + 864e5, "That day hasn't happened yet");

/** Mark sent, for a guest's refund paid back by hand (Money > To pay). */
export const markRefundSentSchema = z.object({
  refundId: z.string().uuid("That refund doesn't exist."),
  sentOn: pastDay,
  reference: z
    .string()
    .trim()
    .max(120, "Keep it under 120 characters")
    .nullish()
    .transform((v) => v || null),
  notifyGuest: z.boolean(),
});

/** Money > Report's month, "YYYY-MM"; left out, the current month. */
export const reportMonthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Pick a month")
  .nullish()
  .transform((v) => v ?? null);
