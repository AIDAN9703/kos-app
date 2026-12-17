import { z } from "zod";
import { pastDaySchema } from "@/shared/lib/validation/common";

/** Mark paid (Money > Commissions): one broker's commissions, the day, and a reference. */
export const markCommissionsPaidSchema = z.object({
  brokerId: z.string().guid("That broker doesn't exist."),
  commissionIds: z
    .array(z.string().guid("That commission doesn't exist."))
    .min(1, "There's nothing to pay.")
    .max(500, "That's too many at once."),
  /** A calendar day; not one still to come. */
  paidOn: pastDaySchema,
  reference: z
    .string()
    .trim()
    .max(120, "Keep it under 120 characters")
    .nullish()
    .transform((v) => v || null),
});
