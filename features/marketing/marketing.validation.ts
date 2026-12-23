import { z } from "zod";
import { CAMPAIGN_NAME_MAX } from "./domain/campaign-words";
import { CAMPAIGN_STARTERS } from "./domain/starters";
import { safeUrl } from "./lib/campaign-email";
import { IMPORT_MODES } from "./lib/import-file";

/** The marketing doors' input. */

export const idSchema = z.string().guid("That id isn't valid.");

export const contactListSchema = z.object({
  search: z.string().trim().max(200).optional(),
  /** A list (customer.source); none = every list. */
  list: z.string().trim().max(120).nullish(),
  filter: z.enum(["subscribed", "unsubscribed", "pending"]).nullish(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(25),
});

/** The list as the screen filters it, for its download. */
export const contactExportSchema = contactListSchema.pick({
  search: true,
  list: true,
  filter: true,
});

/** People one request adds or unsubscribes: a file goes in batches. */
export const IMPORT_BATCH_MAX = 250;
/** Addresses one request checks before anything is saved. */
export const IMPORT_CHECK_MAX = 5_000;

const importModeSchema = z.enum(IMPORT_MODES);

export const importBatchSchema = z.object({
  mode: importModeSchema,
  list: z.string().max(200),
  people: z
    .array(
      z.object({
        email: z.string().max(320),
        firstName: z.string().max(200).nullish(),
        lastName: z.string().max(200).nullish(),
      })
    )
    .min(1)
    .max(IMPORT_BATCH_MAX, `Send up to ${IMPORT_BATCH_MAX} people at a time.`),
});
export type ImportBatchInput = z.input<typeof importBatchSchema>;

export const importCheckSchema = z.object({
  mode: importModeSchema,
  emails: z
    .array(z.string().max(320))
    .max(IMPORT_CHECK_MAX, `Check up to ${IMPORT_CHECK_MAX} addresses at a time.`),
});
export type ImportCheckInput = z.input<typeof importCheckSchema>;

export const addPersonSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "Enter their email address.")
    .max(320, "That email address is too long."),
  name: z
    .string()
    .trim()
    .max(120, "Keep the name under 120 characters.")
    .nullish()
    .transform((v) => v || null),
});
export type AddPersonInput = z.input<typeof addPersonSchema>;

/** Contacts one "Sync to Resend" round skips because Resend refused them. */
export const SYNC_SKIP_MAX = 2000;

export const syncNowSchema = z.object({
  skipIds: z.array(idSchema).max(SYNC_SKIP_MAX).default([]),
});

/** "Check with Resend": where the last call got to (none: from the start). */
export const unsubscribeCheckSchema = z.object({
  after: z
    .string()
    .trim()
    .max(200)
    .nullish()
    .transform((v) => v || null),
});

export const mailingAddressSchema = z.string().max(600);

const optionalUrl = z
  .string()
  .trim()
  .max(2000)
  .transform((v) => v || null)
  .refine((v) => v === null || safeUrl(v) !== null, "Links must start with https://");

export const campaignDraftSchema = z.object({
  /** May be empty: the screens show "Untitled campaign". */
  name: z
    .string()
    .trim()
    .max(CAMPAIGN_NAME_MAX, `Keep the name under ${CAMPAIGN_NAME_MAX} characters.`),
  subject: z.string().trim().max(150),
  previewText: z.string().trim().max(200),
  heading: z.string().trim().max(150),
  body: z.string().max(20000),
  imageUrl: optionalUrl,
  buttonLabel: z
    .string()
    .trim()
    .max(40)
    .transform((v) => v || null),
  buttonUrl: optionalUrl,
  audience: z.string().trim().min(1).max(120),
  offerId: idSchema.nullable(),
});

export type CampaignDraftInput = z.input<typeof campaignDraftSchema>;

/** A real day on the calendar: "2027-02-30" isn't one. */
export const daySchema = z.iso.date("Pick a day.");

export const createCampaignSchema = z.object({
  starter: z.enum(CAMPAIGN_STARTERS),
  offerId: idSchema.nullable().default(null),
  plannedFor: daySchema.nullable().default(null),
});
export type CreateCampaignInput = z.input<typeof createCampaignSchema>;

export const planCampaignSchema = z.object({ campaignId: idSchema, day: daySchema.nullable() });
export type PlanCampaignInput = z.input<typeof planCampaignSchema>;

export const sendCampaignSchema = z.object({
  campaignId: idSchema,
  scheduledAt: z
    .string()
    .datetime({ offset: true, message: "Pick a valid time." })
    .nullish()
    .transform((v) => (v ? new Date(v) : null)),
  /** What the sender saw (ReviewedCampaign), read as a save reads it. */
  reviewed: z.object({
    fields: campaignDraftSchema,
    offer: z
      .object({
        code: z.string().max(200),
        gives: z.string().max(200),
        bookBy: z.string().max(200).nullable(),
      })
      .nullable(),
  }),
});
export type ReviewedCampaignInput = z.input<typeof sendCampaignSchema>["reviewed"];

export const testSendSchema = z.object({
  campaignId: idSchema,
  to: z.string().trim().max(320),
});
