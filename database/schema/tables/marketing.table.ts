import { pgTable, text, timestamp, uuid, integer } from "drizzle-orm/pg-core";
import { users } from "./users.table";
import { marketingCampaignStatusEnum } from "../enums/marketing.enums";

/** One marketing email: written here, sent through a Resend broadcast. */
export const marketingCampaigns = pgTable("marketing_campaign", {
  id: uuid("id").defaultRandom().primaryKey(),
  /** For the team only; recipients never see it. */
  name: text("name").notNull(),
  subject: text("subject").notNull().default(""),
  previewText: text("preview_text").notNull().default(""),
  heading: text("heading").notNull().default(""),
  /** Plain text with blank lines between paragraphs; **bold** and [links](https://…) allowed. */
  body: text("body").notNull().default(""),
  imageUrl: text("image_url"),
  buttonLabel: text("button_label"),
  buttonUrl: text("button_url"),
  /** "ALL", or a contact source to send to just that list. */
  audience: text("audience").notNull().default("ALL"),
  status: marketingCampaignStatusEnum("status").default("DRAFT").notNull(),
  resendBroadcastId: text("resend_broadcast_id"),
  scheduledAt: timestamp("scheduled_at", { mode: "date", withTimezone: true }),
  sentAt: timestamp("sent_at", { mode: "date", withTimezone: true }),
  /** Subscribed contacts in the audience when it was sent. */
  recipientCount: integer("recipient_count"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
});
