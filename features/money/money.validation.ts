import { z } from "zod";
import { COMPANY_CATEGORIES } from "@/shared/domain/values";
import { monthSchema, pastDaySchema } from "@/shared/lib/validation/common";

/** Mark sent, for a guest's refund paid back by hand (Money > To pay). */
export const markRefundSentSchema = z.object({
  refundId: z.string().uuid("That refund doesn't exist."),
  sentOn: pastDaySchema,
  reference: z
    .string()
    .trim()
    .max(120, "Keep it under 120 characters")
    .nullish()
    .transform((v) => v || null),
  notifyGuest: z.boolean(),
});

const pickCategory = { errorMap: () => ({ message: "Pick a category." }) };

/** A category of its kind's: the shape company_entry's CHECK holds. */
const kindAndCategory = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("INCOME"),
    category: z.enum(COMPANY_CATEGORIES.INCOME, pickCategory),
  }),
  z.object({
    kind: z.literal("EXPENSE"),
    category: z.enum(COMPANY_CATEGORIES.EXPENSE, pickCategory),
  }),
]);

const amountCents = z
  .number()
  .int("Whole cents only.")
  .positive("Above zero.")
  .max(100_000_000_000);

/** Other income or overhead: once on a day, or every month from that day's month. */
export const addCompanyEntrySchema = z.intersection(
  z.object({
    label: z.string().trim().min(1, "Say what it is.").max(120, "Keep it under 120 characters"),
    amountCents,
    everyMonth: z.boolean(),
    on: pastDaySchema,
  }),
  kindAndCategory
);

/** Remove a one-off entry: a void row, with why. */
export const voidCompanyEntrySchema = z.object({
  entryId: z.string().uuid("That entry doesn't exist."),
  reason: z
    .string()
    .trim()
    .min(1, "Say why it's being removed.")
    .max(200, "Keep it under 200 characters"),
});

/** A monthly amount from a month: a new amount, or null to end it. */
export const changeCompanyRecurringSchema = z.object({
  id: z.string().uuid("That monthly amount doesn't exist."),
  fromMonth: monthSchema,
  monthlyCents: amountCents.nullable(),
});
