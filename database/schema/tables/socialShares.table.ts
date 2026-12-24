import { sql } from "drizzle-orm";
import { check, index, text, unique, uuid } from "drizzle-orm/pg-core";
import { SOCIAL_CHANNELS, SOCIAL_SHARE_STATUSES } from "@/shared/domain/values";
import { createdAt, pk, ts, updatedAt } from "../columns";
import { marketingSchema } from "../marketing.schema";
import { socialPosts } from "./socialPosts.table";
import { users } from "./users.table";

const oneOf = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(", "));

/**
 * One planned post on one of KOS's accounts, published through Buffer. The row is written before
 * Buffer is asked, and there's one a channel, so a second press can't publish it twice.
 */
export const socialShares = marketingSchema.table("social_post_share", {
  id: pk(),
  postId: uuid("post_id").notNull().references(() => socialPosts.id, { onDelete: "cascade" }),
  channel: text("channel", { enum: SOCIAL_CHANNELS }).notNull(),
  bufferChannelId: text("buffer_channel_id").notNull(),      // the very account it was sent to
  status: text("status", { enum: SOCIAL_SHARE_STATUSES }).notNull(),
  dueAt: ts("due_at").notNull(),
  bufferPostId: text("buffer_post_id").unique("social_post_share_buffer_key"),
  /** Why it wasn't published, in Buffer's words. */
  error: text("error"),
  createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  unique("social_post_share_channel_key").on(t.postId, t.channel),
  check("social_post_share_channel", sql`${t.channel} IN (${oneOf(SOCIAL_CHANNELS)})`),
  check("social_post_share_status", sql`${t.status} IN (${oneOf(SOCIAL_SHARE_STATUSES)})`),
  check("social_post_share_scheduled", sql`${t.status} NOT IN ('SCHEDULED', 'NEEDS_APPROVAL', 'PUBLISHED')
    OR ${t.bufferPostId} IS NOT NULL`),
  index("social_post_share_open_idx").on(t.status, t.dueAt),
]);
