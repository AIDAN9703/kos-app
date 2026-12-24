import { z } from "zod";
import { POST_FORMATS, SOCIAL_CHANNELS } from "@/shared/domain/values";
import { TEXT_BODY_MAX } from "./domain/campaign-text";
import { CAMPAIGN_NAME_MAX } from "./domain/campaign-words";
import { CAMPAIGN_STARTERS } from "./domain/starters";
import { safeUrl } from "./lib/campaign-email";
import { IMPORT_MODES } from "./lib/import-file";
import { CONTACT_FILTERS } from "./searchParams";

/** The marketing doors' input. */

export const idSchema = z.string().guid("This link isn't valid.");

export const contactListSchema = z.object({
  search: z.string().trim().max(200).optional(),
  /** A list (customer.source); none = every list. */
  list: z.string().trim().max(120).nullish(),
  filter: z.enum(CONTACT_FILTERS).nullish(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(25),
});

/** The list as the screen filters it, for its download. */
export const contactExportSchema = contactListSchema.pick({
  search: true,
  list: true,
  filter: true,
});

/** One contact unsubscribed by staff, and from what. */
export const unsubscribeContactSchema = z.object({
  customerId: idSchema,
  from: z.enum(["MARKETING_EMAIL", "SMS_MARKETING"]),
});
export type UnsubscribeContactInput = z.input<typeof unsubscribeContactSchema>;

/** Contacts one request adds or unsubscribes: a file goes in batches. */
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
    .max(IMPORT_BATCH_MAX, `Send up to ${IMPORT_BATCH_MAX} contacts at a time.`),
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
    .min(1, "Enter an email address.")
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

/** "Sync unsubscribes": where the last call got to (none: from the start). */
export const unsubscribeCheckSchema = z.object({
  after: z
    .string()
    .trim()
    .max(200)
    .nullish()
    .transform((v) => v || null),
});

export const mailingAddressSchema = z.string().max(600);

/** Said of a draft's words that are too long, with the bar's "Not saved:" before it. */
const shorten = (what: string, max: number) =>
  `Shorten the ${what} to ${max.toLocaleString("en-US")} characters.`;

const optionalUrl = z
  .string()
  .trim()
  .max(2000, shorten("link", 2000))
  .transform((v) => v || null)
  .refine((v) => v === null || safeUrl(v) !== null, "Links must start with https://");

/** An email's words, a campaign's or the welcome email's. */
export const emailWordsSchema = z.object({
  subject: z.string().trim().max(150, shorten("subject line", 150)),
  previewText: z.string().trim().max(200, shorten("preview text", 200)),
  heading: z.string().trim().max(150, shorten("headline", 150)),
  body: z.string().max(20000, shorten("body", 20000)),
  imageUrl: optionalUrl,
  buttonLabel: z
    .string()
    .trim()
    .max(40, shorten("button text", 40))
    .transform((v) => v || null),
  buttonUrl: optionalUrl,
});
export type EmailWordsInput = z.input<typeof emailWordsSchema>;

export const campaignDraftSchema = emailWordsSchema.extend({
  /** May be empty: the screens show "Untitled campaign". */
  name: z.string().trim().max(CAMPAIGN_NAME_MAX, shorten("campaign name", CAMPAIGN_NAME_MAX)),
  audience: z.string().trim().min(1).max(120),
  offerId: idSchema.nullable(),
  /** The text that goes with it. A page opened before there was one sends none. */
  textBody: z.string().trim().max(TEXT_BODY_MAX, shorten("message", TEXT_BODY_MAX)).default(""),
});

export type CampaignDraftInput = z.input<typeof campaignDraftSchema>;

/** A real day on the calendar: "2027-02-30" isn't one. */
export const daySchema = z.iso.date("Select a date.");

export const createCampaignSchema = z.object({
  starter: z.enum(CAMPAIGN_STARTERS),
  offerId: idSchema.nullable().default(null),
  plannedFor: daySchema.nullable().default(null),
});
export type CreateCampaignInput = z.input<typeof createCampaignSchema>;

export const planCampaignSchema = z.object({ campaignId: idSchema, day: daySchema.nullable() });
export type PlanCampaignInput = z.input<typeof planCampaignSchema>;

/** The longest caption any of the channels takes (a YouTube description). */
export const CAPTION_MAX = 5000;
export const POST_TITLE_MAX = 120;
/** What to photograph or film. */
export const VISUAL_MAX = 600;

export const socialPostSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Enter a title.")
    .max(POST_TITLE_MAX, shorten("title", POST_TITLE_MAX)),
  channels: z
    .array(z.enum(SOCIAL_CHANNELS))
    .min(1, "Select at least one channel.")
    .transform((picked) => SOCIAL_CHANNELS.filter((c) => picked.includes(c))),
  day: daySchema,
  minutes: z.number().int().min(0).max(1439).nullable().default(null),
  format: z.enum(POST_FORMATS).nullable().default(null),
  visual: z.string().trim().max(VISUAL_MAX, shorten("visual direction", VISUAL_MAX)).default(""),
  caption: z.string().trim().max(CAPTION_MAX, shorten("caption", CAPTION_MAX)).default(""),
  imageUrl: optionalUrl.nullable().default(null),
  campaignId: idSchema.nullable().default(null),
});
export type SocialPostInput = z.input<typeof socialPostSchema>;
export type SocialPostFields = z.output<typeof socialPostSchema>;

export const moveSocialPostSchema = z.object({ postId: idSchema, day: daySchema });

export const markSocialPostSchema = z.object({ postId: idSchema, published: z.boolean() });

export const sendCampaignSchema = z.object({
  campaignId: idSchema,
  scheduledAt: z
    .string()
    .datetime({ offset: true, message: "Select a valid time." })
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

const testAddress = z.string().trim().max(320);

export const testSendSchema = z.object({ campaignId: idSchema, to: testAddress });

export const welcomeTestSchema = z.object({ words: emailWordsSchema, to: testAddress });
