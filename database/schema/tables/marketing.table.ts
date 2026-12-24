import { sql } from "drizzle-orm";
import { check, date, index, pgTable, text, timestamp, uuid, integer } from "drizzle-orm/pg-core";
import { offers } from "./offers.table";
import { users } from "./users.table";
import { marketingCampaignStatusEnum } from "../enums/marketing.enums";

/** One marketing email, sent through a Resend broadcast, and the text that can go with it. */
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
  /** The code the email shows. An offer in a campaign can't be deleted, only turned off. */
  offerId: uuid("offer_id").references(() => offers.id, { onDelete: "restrict" }),
  /** The day the team plans to send a draft, on the calendar only: it sends nothing. */
  plannedFor: date("planned_for", { mode: "string" }),
  status: marketingCampaignStatusEnum("status").default("DRAFT").notNull(),
  resendBroadcastId: text("resend_broadcast_id"),
  scheduledAt: timestamp("scheduled_at", { mode: "date", withTimezone: true }),
  sentAt: timestamp("sent_at", { mode: "date", withTimezone: true }),
  /** Subscribed contacts in the audience when it was sent. */
  recipientCount: integer("recipient_count"),
  /** What Resend says happened, in people. Null until it has answered (results_at). */
  deliveredCount: integer("delivered_count"),
  openedCount: integer("opened_count"),
  clickedCount: integer("clicked_count"),
  bouncedCount: integer("bounced_count"),
  complainedCount: integer("complained_count"),
  unsubscribedCount: integer("unsubscribed_count"),
  resultsAt: timestamp("results_at", { mode: "date", withTimezone: true }),
  /** The text's words, without the name in front or the STOP line behind. Blank: no text goes. */
  textBody: text("text_body").notNull().default(""),
  /** Who could get the text when Send was pressed. */
  textRecipientCount: integer("text_recipient_count"),
  /** When texts may start. Set once Resend took the email; null means none may go. */
  textDueAt: timestamp("text_due_at", { mode: "date", withTimezone: true }),
  /** Everyone was tried, the day's hours ended, or someone stopped it. */
  textFinishedAt: timestamp("text_finished_at", { mode: "date", withTimezone: true }),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { mode: "date", withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("marketing_campaign_offer_idx").on(t.offerId).where(sql`${t.offerId} IS NOT NULL`),
  check("marketing_campaign_text_finished_after_due", sql`${t.textFinishedAt} IS NULL OR ${t.textDueAt} IS NOT NULL`),
]);
