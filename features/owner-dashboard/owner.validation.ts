import { z } from "zod";
import { RATE_UNITS } from "@/shared/domain/values";
import { OWNER_BLOCK_KINDS } from "./owner-presentation";

/** What the owner portal's doors accept. */

const uuid = (what: string) => z.string().uuid(`${what} not found`);
const localDay = (message: string) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, message);
const clockTime = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick a time")
  .nullable()
  .optional();

/** The charters list, optionally for one boat. */
export const myChartersSchema = z
  .object({ boatId: uuid("Boat").optional() })
  .strict()
  .default({});

/**
 * Dates the owner blocks on their boat's calendar, as days on the boat's
 * clock: whole days, or from one time to another.
 */
export const blockMyDatesSchema = z
  .object({
    boatId: uuid("Boat"),
    kind: z.enum(OWNER_BLOCK_KINDS, { errorMap: () => ({ message: "Pick what it's for" }) }),
    fromDate: localDay("Pick the first day"),
    toDate: localDay("Pick the last day"),
    allDay: z.boolean().default(true),
    fromTime: clockTime,
    toTime: clockTime,
    note: z
      .string()
      .trim()
      .max(500, "Keep the note under 500 characters")
      .transform((v) => v || null)
      .nullable()
      .optional(),
  })
  .superRefine((v, ctx) => {
    if (v.toDate < v.fromDate) {
      ctx.addIssue({
        code: "custom",
        path: ["toDate"],
        message: "The last day can't be before the first",
      });
    }
    if (!v.allDay) {
      if (!v.fromTime)
        ctx.addIssue({ code: "custom", path: ["fromTime"], message: "Pick a start time" });
      if (!v.toTime)
        ctx.addIssue({ code: "custom", path: ["toTime"], message: "Pick an end time" });
    }
  });
export type BlockMyDatesInput = z.input<typeof blockMyDatesSchema>;

/** The owner's nets for some of the boat's lengths, in cents. */
export const setMyNetRatesSchema = z.object({
  boatId: uuid("Boat"),
  rates: z
    .array(
      z.object({
        unit: z.enum(RATE_UNITS),
        quantity: z.number().int().min(1, "Pick a length").max(365),
        ownerNetCents: z
          .number({ invalid_type_error: "Enter what you earn" })
          .int()
          .min(0, "Enter what you earn")
          .max(100_000_00, "Check the amount"),
      })
    )
    .min(1, "Enter at least one rate")
    .max(30),
});
export type SetMyNetRatesInput = z.input<typeof setMyNetRatesSchema>;
