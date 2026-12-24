import { z } from "zod";
import { POST_FORMATS, SOCIAL_CHANNELS } from "@/shared/domain/values";
import { IDEA_THEMES } from "./domain/brand";
import { TEXT_BODY_MAX } from "./domain/campaign-text";
import {
  CAPTION_MAX,
  daySchema,
  idSchema,
  POST_TITLE_MAX,
  VISUAL_MAX,
} from "./marketing.validation";

/** Idea Studio: what a person asks for, what the model answers, and what is kept. */

export const IDEA_KINDS = ["POST", "EMAIL"] as const;
export type IdeaKind = (typeof IDEA_KINDS)[number];

/** How many a run gives. */
export const IDEAS_PER_RUN: Record<IdeaKind, number> = { POST: 4, EMAIL: 3 };

export const ABOUT_MAX = 500;
export const CHANGES_MAX = 300;

export const briefSchema = z
  .object({
    kind: z.enum(IDEA_KINDS),
    /** "Bachelorette weekend, March, up to 12 guests" */
    about: z
      .string()
      .trim()
      .max(ABOUT_MAX, `Shorten the brief to ${ABOUT_MAX} characters.`)
      .default(""),
    theme: z.enum(IDEA_THEMES).nullable().default(null),
    boatId: idSchema.nullable().default(null),
    offerId: idSchema.nullable().default(null),
    /** A KeyDate's key. */
    keyDate: z.string().max(80).nullable().default(null),
    channels: z
      .array(z.enum(SOCIAL_CHANNELS))
      .default([])
      .transform((picked) => SOCIAL_CHANNELS.filter((c) => picked.includes(c))),
  })
  .refine((b) => b.kind === "EMAIL" || b.channels.length > 0, {
    path: ["channels"],
    message: "Select at least one channel.",
  });
export type BriefInput = z.input<typeof briefSchema>;
export type Brief = z.output<typeof briefSchema>;

export const reviseSchema = z.object({
  ideaId: idSchema,
  changes: z
    .string()
    .trim()
    .min(1, "Enter the changes.")
    .max(CHANGES_MAX, `Shorten the changes to ${CHANGES_MAX} characters.`),
});

export const saveIdeaSchema = z.object({ ideaId: idSchema, saved: z.boolean() });

/** "Add to calendar", for one idea or a run's. */
export const planIdeasSchema = z.object({ ideaIds: z.array(idSchema).min(1).max(8) });

/** "Generate" beside a post's caption: what the form has so far. */
export const captionSchema = z.object({
  title: z.string().trim().max(POST_TITLE_MAX).default(""),
  channels: z.array(z.enum(SOCIAL_CHANNELS)).min(1, "Select at least one channel."),
  format: z.enum(POST_FORMATS).nullable().default(null),
  visual: z.string().trim().max(VISUAL_MAX).default(""),
  day: daySchema.nullable().default(null),
  campaignId: idSchema.nullable().default(null),
  /** The post's photo: which boat it shows, when it's one of KOS's. */
  imageUrl: z.string().max(2_000).nullable().default(null),
  /** What's written already, to work from. */
  caption: z.string().trim().max(CAPTION_MAX).default(""),
});
export type CaptionInput = z.input<typeof captionSchema>;

/** What the route takes: one of the three. */
export const studioRequestSchema = z.union([
  z.object({ brief: briefSchema }).strict(),
  z.object({ revise: reviseSchema }).strict(),
  z.object({ caption: captionSchema }).strict(),
]);
export type StudioRequest = z.input<typeof studioRequestSchema>;

export const VOICE_MAX = 600;
export const AVOID_MAX = 300;
export const SAMPLE_MAX = 600;
export const SAMPLES_MAX = 5;
export const HASHTAGS_MAX = 5;

export const brandVoiceSchema = z.object({
  voice: z.string().trim().max(VOICE_MAX, `Shorten this to ${VOICE_MAX} characters.`).default(""),
  avoid: z.string().trim().max(AVOID_MAX, `Shorten this to ${AVOID_MAX} characters.`).default(""),
  samples: z
    .array(z.string().trim().max(SAMPLE_MAX, `Shorten this caption to ${SAMPLE_MAX} characters.`))
    .max(SAMPLES_MAX, `Add up to ${SAMPLES_MAX} captions.`)
    .transform((all) => all.filter(Boolean))
    .default([]),
  hashtags: z
    .array(
      z
        .string()
        .trim()
        .regex(/^#?[\p{L}\p{N}_]{1,50}$/u, "Use letters and numbers only.")
        .transform((h) => h.replace(/^#/, ""))
    )
    .max(HASHTAGS_MAX, `Add up to ${HASHTAGS_MAX} hashtags.`)
    .default([]),
});
export type BrandVoiceInput = z.input<typeof brandVoiceSchema>;
export type BrandVoice = z.output<typeof brandVoiceSchema>;

/**
 * What the model answers with. No length limits here: the prompt gives them, and cleanIdeas
 * applies the hard ones, so one long caption doesn't lose the whole answer.
 */
const modelPost = z.object({
  title: z.string().describe("Name for the team, 3 to 7 words"),
  format: z.enum(POST_FORMATS),
  channels: z.array(z.enum(SOCIAL_CHANNELS)),
  day: z.string().nullable().describe("YYYY-MM-DD"),
  minutes: z.number().nullable().describe("Minutes after midnight, Eastern Time, on a half hour"),
  caption: z.string(),
  hashtags: z.array(z.string()),
  visual: z.string(),
  boat: z.string().nullable(),
  offerCode: z.string().nullable(),
});
export type ModelPost = z.output<typeof modelPost>;

export const postIdeasOutput = z.object({ ideas: z.array(modelPost) });

const modelEmail = z.object({
  title: z.string().describe("Campaign name for the team, 3 to 7 words"),
  angle: z.string().describe("One sentence: who it is for and why now"),
  subject: z.string(),
  previewText: z.string(),
  heading: z.string(),
  body: z.string(),
  buttonLabel: z.string(),
  day: z.string().nullable().describe("The day to send it, YYYY-MM-DD"),
  sms: z.string(),
  boat: z.string().nullable(),
  offerCode: z.string().nullable(),
  posts: z.array(modelPost),
});
export type ModelEmail = z.output<typeof modelEmail>;

export const emailIdeasOutput = z.object({ ideas: z.array(modelEmail) });

export const captionOutput = z.object({ caption: z.string(), hashtags: z.array(z.string()) });

/** What marketing.idea keeps. Read back with safeParse: a row that doesn't fit is left out. */
const keptPost = z.object({
  title: z.string().min(1).max(POST_TITLE_MAX),
  format: z.enum(POST_FORMATS),
  channels: z.array(z.enum(SOCIAL_CHANNELS)).min(1),
  day: daySchema.nullable(),
  minutes: z.number().int().min(0).max(1439).nullable(),
  /** With its hashtags at the end. */
  caption: z.string().max(CAPTION_MAX),
  visual: z.string().max(VISUAL_MAX),
  boatId: idSchema.nullable(),
  boatName: z.string().nullable(),
  imageUrl: z.string().nullable(),
  offerCode: z.string().nullable(),
});
export type KeptPost = z.output<typeof keptPost>;

export const ideaContentSchema = z.discriminatedUnion("kind", [
  keptPost.extend({ kind: z.literal("POST") }),
  z.object({
    kind: z.literal("EMAIL"),
    title: z.string().min(1).max(POST_TITLE_MAX),
    angle: z.string().max(400),
    subject: z.string().max(150),
    previewText: z.string().max(200),
    heading: z.string().max(150),
    body: z.string().max(20000),
    buttonLabel: z.string().max(40).nullable(),
    day: daySchema.nullable(),
    sms: z.string().max(TEXT_BODY_MAX),
    boatId: idSchema.nullable(),
    boatName: z.string().nullable(),
    imageUrl: z.string().nullable(),
    offerId: idSchema.nullable(),
    offerCode: z.string().nullable(),
    posts: z.array(keptPost).max(2),
  }),
]);
export type IdeaContent = z.output<typeof ideaContentSchema>;
export type PostIdea = Extract<IdeaContent, { kind: "POST" }>;
export type EmailIdea = Extract<IdeaContent, { kind: "EMAIL" }>;
