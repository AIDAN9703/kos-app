import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, pk, ts, updatedAt } from "../columns";
import { marketingSchema } from "../marketing.schema";
import { marketingCampaigns } from "./marketing.table";
import { socialPosts } from "./socialPosts.table";
import { users } from "./users.table";

/**
 * What Idea Studio came up with, kept as soon as it arrives. An idea is only words: nothing goes
 * out until someone makes a post or a campaign from it.
 */
export const ideas = marketingSchema.table("idea", {
  id: pk(),
  runId: uuid("run_id").notNull(),                           // one press of Generate
  position: integer("position").notNull(),                   // its place in the run
  kind: text("kind", { enum: ["POST", "EMAIL"] }).notNull(),
  content: jsonb("content").notNull(),                       // ideaContentSchema (features/marketing/studio.validation.ts)
  /** What the run was about, for its heading: "Sunset cruises". */
  topic: text("topic").notNull().default(""),
  savedAt: ts("saved_at"),                                   // when the team saved it; null: only in its maker's recent ones
  campaignId: uuid("campaign_id").references(() => marketingCampaigns.id, { onDelete: "set null" }),
  socialPostId: uuid("social_post_id").references(() => socialPosts.id, { onDelete: "set null" }),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  check("idea_kind", sql`${t.kind} IN ('POST', 'EMAIL')`),
  check("idea_position", sql`${t.position} >= 0`),
  index("idea_owner_idx").on(t.createdByUserId, t.createdAt),
  index("idea_saved_idx").on(t.savedAt).where(sql`${t.savedAt} IS NOT NULL`),
  index("idea_campaign_idx").on(t.campaignId).where(sql`${t.campaignId} IS NOT NULL`),
  index("idea_post_idx").on(t.socialPostId).where(sql`${t.socialPostId} IS NOT NULL`),
]);
