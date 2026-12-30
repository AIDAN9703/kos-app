import * as z from "zod";
import { emailSchema, phoneRequiredSchema } from "@/shared/lib/validation/common";

/**
 * Shared inquiry validation schemas
 * Single source of truth for the website's inquiry forms (Request to Book,
 * the experience pages). Consumed by features/inquiries/public-inquiry.data.ts.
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

/**
 * The experience pages (/experiences/[slug]), each with the words its request
 * carries on the lead as the occasion, so the team sees what the guest is after.
 */
export const EXPERIENCE_OCCASIONS = {
  "sand-bar": "Sandbar day",
  watersports: "Watersports",
  "sunset-cruises": "Sunset cruise",
  "special-events": "Special event",
  fishing: "Fishing trip",
  "term-charters": "Term charter",
} as const;
export type ExperienceSlug = keyof typeof EXPERIENCE_OCCASIONS;
export const EXPERIENCE_SLUGS = Object.keys(EXPERIENCE_OCCASIONS) as [
  ExperienceSlug,
  ...ExperienceSlug[],
];

/**
 * An experience page's request. `detail` is the page's own question (the
 * occasion, the activities, the kind of fishing); `duration` and
 * `destination` are the term charters page's.
 */
export const experienceInquirySchema = baseContactSchema.extend({
  experience: z.enum(EXPERIENCE_SLUGS),
  date: z.string().optional(),
  guests: z.string().optional(),
  budget: z.string().optional(),
  detail: z.string().max(200).optional(),
  duration: z.string().optional(),
  destination: z.string().max(200).optional(),
  message: z.string().max(5000).optional(),
  termsAgreed: z.boolean().refine((val) => val === true, {
    message: "You must agree to the terms and conditions",
  }),
  ...textConsentFields,
});

export type RequestToBookFormData = z.infer<typeof requestToBookSchema>;
/** What a form holds before it's checked: the boxes for texts may still be unset. */
export type RequestToBookFormInput = z.input<typeof requestToBookSchema>;
export type ExperienceFormData = z.infer<typeof experienceInquirySchema>;
export type ExperienceFormInput = z.input<typeof experienceInquirySchema>;
