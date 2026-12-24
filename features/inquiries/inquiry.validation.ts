import * as z from "zod";
import { emailSchema, phoneRequiredSchema } from "@/shared/lib/validation/common";

/**
 * Shared inquiry validation schemas
 * Single source of truth for the website's inquiry forms (Request to Book,
 * Term Charter). Consumed by features/inquiries/public-inquiry.data.ts.
 */

/** Base contact fields - shared across all inquiry types */
const baseContactSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters"),
  email: emailSchema,
  phone: phoneRequiredSchema,
});

/**
 * The two boxes for texts (TextConsentBoxes): trips, and offers. Never needed, so that saying no
 * to texts never stops a lead.
 */
const textConsentFields = {
  smsConsent: z.boolean().default(false),
  offerTextsConsent: z.boolean().default(false),
};

/** Fuzzy time-of-day preference — mirrors the PreferredTimeOfDay pg enum. */
const preferredTimeOfDaySchema = z.enum(["MORNING", "AFTERNOON", "EVENING", "FLEXIBLE"]);

/** Day charter / Request to Book - date, time-of-day, budget, guests */
export const requestToBookSchema = baseContactSchema.extend({
  date: z.string().optional(),
  timeOfDay: preferredTimeOfDaySchema.optional(),
  budget: z.string().optional(),
  guests: z.string().optional(),
  message: z.string().optional(),
  termsAgreed: z.boolean().refine((val) => val === true, {
    message: "You must agree to the terms and conditions",
  }),
  ...textConsentFields,
});

/** Term charter - structured fields, stored in real inquiry columns */
export const termCharterInquirySchema = baseContactSchema.extend({
  startDate: z.string().optional(),
  duration: z.string().optional(),
  destination: z.string().optional(),
  guests: z.string().optional(),
  budget: z.string().optional(),
  accommodations: z.string().optional(),
  message: z.string().optional(),
  termsAgreed: z.boolean().refine((val) => val === true, {
    message: "You must agree to the terms and conditions",
  }),
  ...textConsentFields,
});

export type RequestToBookFormData = z.infer<typeof requestToBookSchema>;
/** What a form holds before it's checked: the boxes for texts may still be unset. */
export type RequestToBookFormInput = z.input<typeof requestToBookSchema>;
export type TermCharterFormData = z.infer<typeof termCharterInquirySchema>;
export type TermCharterFormInput = z.input<typeof termCharterInquirySchema>;
