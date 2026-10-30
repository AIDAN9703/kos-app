import * as z from "zod";
import {
  CAPTAIN_NOTES_MAX,
  LICENSE_NUMBER_MAX,
  LICENSE_TYPE_MAX,
  licenseDaySchema,
} from "./captain-details.validation";

/**
 * Admin "Make a captain": core compliance and contact fields. The license
 * and notes take the same checks as the person page's Captain details
 * (captain-details.validation.ts); the expiry is a day, or blank.
 */
export const promoteCaptainFormSchema = z.object({
  uscgLicensed: z.boolean(),
  licenseType: z.string().max(LICENSE_TYPE_MAX).optional().nullable(),
  licenseNumber: z.string().max(LICENSE_NUMBER_MAX).optional().nullable(),
  licenseExpiry: z
    .union([z.literal(""), licenseDaySchema])
    .optional()
    .nullable(),
  emergencyContactName: z.string().max(200).optional().nullable(),
  emergencyContactPhone: z.string().max(50).optional().nullable(),
  yearsExperience: z.preprocess(
    (v) => (v === "" || v === null || v === undefined ? undefined : v),
    z.coerce.number().int().min(0).max(80).optional()
  ),
  city: z.string().max(100).optional().nullable(),
  state: z.string().max(50).optional().nullable(),
  zip: z.string().max(20).optional().nullable(),
  adminNotes: z.string().max(CAPTAIN_NOTES_MAX).optional().nullable(),
});

export type PromoteCaptainFormInput = z.infer<typeof promoteCaptainFormSchema>;
