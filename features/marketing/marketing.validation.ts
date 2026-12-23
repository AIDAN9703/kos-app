import { z } from "zod";
import { CAMPAIGN_NAME_MAX } from "./domain/campaign-words";
import { MAX_CONSENT_HOW, MAX_CONSENT_WHEN } from "./domain/lists";
import { safeUrl } from "./lib/campaign-email";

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

const contactSchema = z.object({
  email: z.string().max(320),
  firstName: z.string().max(200).nullish(),
  lastName: z.string().max(200).nullish(),
});

/** One import file is sent in batches of up to this many contacts. */
const IMPORT_BATCH_MAX = 250;

export const importBatchSchema = z.object({
  list: z.string().max(200),
  how: z
    .string()
    .trim()
    .min(3, "Say how these people agreed to marketing email.")
    .max(MAX_CONSENT_HOW, `Keep how they agreed under ${MAX_CONSENT_HOW} characters.`),
  when: z
    .string()
    .trim()
    .min(2, "Say when these people agreed to marketing email.")
    .max(MAX_CONSENT_WHEN, `Keep when they agreed under ${MAX_CONSENT_WHEN} characters.`),
  contacts: z
    .array(contactSchema)
    .min(1)
    .max(IMPORT_BATCH_MAX, `Send up to ${IMPORT_BATCH_MAX} contacts at a time.`),
});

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

export const previewEmailsSchema = z.array(z.string().max(320)).max(20000);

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
});

export type CampaignDraftInput = z.input<typeof campaignDraftSchema>;

export const sendCampaignSchema = z.object({
  campaignId: idSchema,
  scheduledAt: z
    .string()
    .datetime({ offset: true, message: "Pick a valid time." })
    .nullish()
    .transform((v) => (v ? new Date(v) : null)),
});

export const testSendSchema = z.object({
  campaignId: idSchema,
  to: z.string().trim().max(320),
});
