import { sql } from "drizzle-orm";
import { check, date, index, integer, text, uuid } from "drizzle-orm/pg-core";
import { SOCIAL_CHANNELS } from "@/shared/domain/values";
import { createdAt, pk, ts, updatedAt } from "../columns";
import { marketingSchema } from "../marketing.schema";
import { marketingCampaigns } from "./marketing.table";
import { users } from "./users.table";

/**
 * A post the team plans for KOS's social accounts, on Marketing's calendar. KOS publishes nothing
 * itself: someone posts it, then marks it published. One post can go on several channels, and can
 * be part of an email campaign, which is how a campaign has posts over several days.
 */
export const socialPosts = marketingSchema.table("social_post", {
  id: pk(),
  title: text("title").notNull(),                            // for the team only
  channels: text("channels", { enum: SOCIAL_CHANNELS }).array().notNull(),
  day: date("day", { mode: "string" }).notNull(),            // the team's day
  minutes: integer("minutes"),                               // past midnight on the team's clock; null: no time set
  caption: text("caption").notNull().default(""),
  imageUrl: text("image_url"),
  /** A deleted draft leaves its posts on the calendar. */
  campaignId: uuid("campaign_id").references(() => marketingCampaigns.id, { onDelete: "set null" }),
  publishedAt: ts("published_at"),                           // when someone marked it; null: still planned
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  check("social_post_title", sql`btrim(${t.title}) <> ''`),
  check("social_post_channels", sql`cardinality(${t.channels}) > 0
    AND ${t.channels} <@ ARRAY[${sql.raw(SOCIAL_CHANNELS.map((c) => `'${c}'`).join(", "))}]::text[]`),
  check("social_post_minutes", sql`${t.minutes} IS NULL OR ${t.minutes} BETWEEN 0 AND 1439`),
  index("social_post_day_idx").on(t.day),
  index("social_post_campaign_idx").on(t.campaignId).where(sql`${t.campaignId} IS NOT NULL`),
]);
