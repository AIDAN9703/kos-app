import { z } from "zod";

/** Mark paid (Money > Commissions): one broker's commissions, the day, and a reference. */
export const markCommissionsPaidSchema = z.object({
  brokerId: z.string().uuid("That broker doesn't exist."),
  commissionIds: z
    .array(z.string().uuid("That commission doesn't exist."))
    .min(1, "There's nothing to pay.")
    .max(500, "That's too many at once."),
  /** A calendar day; not one still to come. */
  paidOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the date")
    .refine((v) => !Number.isNaN(new Date(`${v}T12:00:00Z`).getTime()), "Pick the date")
    .refine((v) => new Date(`${v}T12:00:00Z`).getTime() < Date.now() + 864e5, "That day hasn't happened yet"),
  reference: z
    .string()
    .trim()
    .max(120, "Keep it under 120 characters")
    .nullish()
    .transform((v) => v || null),
});

export type MarkCommissionsPaidInput = z.input<typeof markCommissionsPaidSchema>;
