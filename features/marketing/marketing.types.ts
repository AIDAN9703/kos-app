/** Shapes the marketing pages show (from marketing.data.ts). Client-safe. */

import type { marketingCampaigns } from "@/database/schema";
import type { WhyNotMailed } from "./domain/mailable";
import type { ListStatus } from "./queries/contacts.reads";

type CampaignStatus = (typeof marketingCampaigns.$inferSelect)["status"];

/** One customer on the mailing list (rule 14.2): gets marketing email, or asked to stop. */
export interface MarketingContactRow {
  customerId: string;
  email: string;
  name: string;
  /** customer.source: the list they're on. */
  source: string;
  status: ListStatus;
  /** When and how they said yes, if they ever did: nobody needs to have. */
  consentAt: Date | null;
  consentHow: string | null;
  unsubscribedAt: Date | null;
  /** When KOS first had them. */
  createdAt: Date;
}

export interface MarketingList {
  /** customer.source, which is also a campaign's audience. */
  source: string;
  label: string;
  subscribed: number;
}

/** A list as the Mailing list's filter shows it: the ones where everyone unsubscribed too. */
export interface MailingListCount extends MarketingList {
  unsubscribed: number;
}

export interface ContactSummary {
  /** Customers on the list: subscribed or unsubscribed. */
  total: number;
  subscribed: number;
  unsubscribed: number;
  /** Changes that haven't reached Resend yet. */
  pending: number;
  /** Lists with subscribed customers, largest first: the ones a campaign can go to. */
  lists: MarketingList[];
  /** Every list, for the Mailing list's filter. */
  allLists: MailingListCount[];
}

export interface CampaignListItem {
  id: string;
  name: string;
  subject: string;
  audience: string;
  status: CampaignStatus;
  scheduledAt: Date | null;
  sentAt: Date | null;
  recipientCount: number | null;
  updatedAt: Date;
}

export interface Campaign extends CampaignListItem {
  previewText: string;
  heading: string;
  body: string;
  imageUrl: string | null;
  buttonLabel: string | null;
  buttonUrl: string | null;
  resendBroadcastId: string | null;
}

/** What the team edits on a draft. */
export type CampaignFields = Pick<
  Campaign,
  | "name"
  | "subject"
  | "previewText"
  | "heading"
  | "body"
  | "imageUrl"
  | "buttonLabel"
  | "buttonUrl"
  | "audience"
>;

export interface CampaignAudience {
  value: string;
  label: string;
  size: number;
}

/** Of a file's people, before anything is saved. */
export interface ImportPreview {
  /** Adding: already in KOS. Unsubscribing: already unsubscribed. Nothing happens to them. */
  unchanged: number;
  /**
   * Adding only: new to KOS as guests, but the rule leaves them out (they work with KOS, or
   * their login is deactivated), so they aren't added.
   */
  leftOut: number;
}

/** What one batch of a file did. */
export interface ImportOutcome extends ImportPreview {
  /** Adding: new to KOS, now on the list. Unsubscribing: now unsubscribed. */
  changed: number;
}

/** What adding one person by hand did. Only ADDED changed anything. */
export type AddPersonOutcome =
  | { result: "ADDED" }
  | { result: "ALREADY_ON" }
  /** They asked to stop, on this day: only they can undo it. */
  | { result: "UNSUBSCRIBED"; at: Date | null }
  /** Already in KOS, and the rule leaves them off the list. */
  | { result: "LEFT_OUT"; whyNot: WhyNotMailed };

/** The Mailing list as a file to save. */
export interface ContactsExport {
  fileName: string;
  csv: string;
  rows: number;
}

export interface SyncNowResult {
  pushed: number;
  /** Every change still waiting, the refused ones included. */
  remaining: number;
  /** Contacts this slice read: none means only refused ones are left. */
  read: number;
  /** The contacts Resend refused in this slice: the next call skips them. */
  failedIds: string[];
  /** The first of them, masked ("ro…@example.com"), for the closing message. */
  refused: string | null;
  /** Why the sync stopped (a rate limit, an outage), in plain words: try again later. */
  error: string | null;
}
