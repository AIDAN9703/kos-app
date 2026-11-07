import * as z from "zod";
import { CAPTAIN_NOTES_MAX } from "./captain-details.validation";

/**
 * Admin "Make a captain": optional staff notes, like Make crew. The license
 * (its type, number and the day it runs out) is added later in Captain
 * details on their page (captain-details.validation.ts), and a captain can't
 * go on a trip until that day is on file (captain-checks.ts).
 */
export const promoteCaptainFormSchema = z.object({
  adminNotes: z
    .string()
    .trim()
    .max(CAPTAIN_NOTES_MAX, `Notes are too long: ${CAPTAIN_NOTES_MAX} characters at most.`)
    .optional()
    .nullable(),
});

export type PromoteCaptainFormInput = z.infer<typeof promoteCaptainFormSchema>;
