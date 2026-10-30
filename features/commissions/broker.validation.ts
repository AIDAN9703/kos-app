import { z } from "zod";
import { parsePercentToBps } from "@/features/people/domain/people";

/** Brokers as staff add and edit them (the People pages, and Money > Commissions' Broker rates). */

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

export const createBrokerSchema = z.object({
  name: z.string().trim().min(1, "Give the broker a name.").max(200),
  email,
  phone: optional(40),
  isTeam: z.boolean().default(false),
  commissionPercent: percent,
  notes: optional(5000),
});

export const brokerIdSchema = id;

/** One row at a time: a field left out stays as it is. */
export const brokerPatchSchema = z
  .object({
    name: z.string().trim().min(1, "Give the broker a name.").max(200).optional(),
    email,
    phone: optional(40),
    isTeam: z.boolean().optional(),
    commissionPercent: percent,
    notes: optional(5000),
  })
  .strict();
