import { z } from "zod";
import { zelleContactSchema } from "@/features/owner-accounts/owner-accounts.validation";
import { parsePercentToBps } from "@/features/people/domain/people";
import { emailSchema, phoneSchema } from "@/shared/lib/validation/common";

/** Brokers as staff add and edit them (Add person, and the broker's person page). */

const id = z.string().uuid("That broker doesn't exist.");

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v === undefined ? undefined : v || null));

const email = optional(320).refine(
  (v) => v == null || z.string().email().safeParse(v).success,
  "That email isn't valid."
);

/** "12.5" → 1250 basis points; blank → no default rate. */
const percent = z
  .string()
  .nullish()
  .transform((v, ctx) => {
    if (v === undefined) return undefined;
    const parsed = parsePercentToBps(v);
    if (!parsed.ok) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: parsed.message });
      return z.NEVER;
    }
    return parsed.bps;
  });

const nameSchema = z.string().trim().min(1, "Required").max(60);

/**
 * Add person > Broker: a broker who signs in, with their rate. The rate is
 * required: with none, their trips earn nothing.
 */
export const addBrokerSchema = z.object({
  firstName: nameSchema,
  lastName: nameSchema,
  email: emailSchema,
  phoneNumber: phoneSchema,
  commissionPercent: z
    .string()
    .nullish()
    .transform((v, ctx) => {
      const parsed = parsePercentToBps(v);
      if (!parsed.ok) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: parsed.message });
        return z.NEVER;
      }
      if (parsed.bps === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Give their rate: with none, their trips earn nothing.",
        });
        return z.NEVER;
      }
      return parsed.bps;
    }),
});

export const brokerIdSchema = id;

export const brokerActiveSchema = z.boolean();

/** One row at a time: a field left out stays as it is. */
export const brokerPatchSchema = z
  .object({
    name: z.string().trim().min(1, "Give the broker a name.").max(200).optional(),
    email,
    phone: optional(40),
    commissionPercent: percent,
    zelleContact: zelleContactSchema,
    notes: optional(5000),
  })
  .strict();
