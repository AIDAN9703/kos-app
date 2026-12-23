/** Shapes the marketing pages show (from marketing.data.ts). Client-safe. */

import type { marketingCampaigns } from "@/database/schema";
import type { MarketingStatus } from "./domain/lists";

type CampaignStatus = (typeof marketingCampaigns.$inferSelect)["status"];

/** One customer on the marketing list (rule 14.2): consent given, or an unsubscribe. */
export interface MarketingContactRow {
  customerId: string;
  email: string;
  name: string;
  /** customer.source: the list they're on. */
  source: string;
  status: Exclude<MarketingStatus, "NONE">;
  /** When and how they agreed (null for someone who only ever unsubscribed). */
  consentAt: Date | null;
  consentHow: string | null;
  unsubscribedAt: Date | null;
  /** False while a change is waiting to be pushed to Resend. */
  synced: boolean;
  createdAt: Date;
}

export interface MarketingList {
  /** customer.source, which is also a campaign's audience. */
  source: string;
  label: string;
  subscribed: number;
}

export interface ContactSummary {
  /** Customers on the list: subscribed or unsubscribed. */
  total: number;
  subscribed: number;
  unsubscribed: number;
  /** Changes that haven't reached Resend yet. */
  pending: number;
  /** Lists with subscribed customers, largest first. */
  lists: MarketingList[];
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

/** One import file's addresses that KOS already knows, before anything is saved. */
export interface ImportPreview {
  /** Already subscribed: nothing changes for them. */
  subscribed: number;
  /** Unsubscribed before: an import never signs them up again. */
  unsubscribed: number;
  /** Customers with no marketing record yet: the import records their consent. */
  known: number;
}

/** What one import batch did. */
export interface ImportOutcome {
  /** New customers, subscribed. */
  added: number;
  /** Existing customers who now have consent on record. */
  subscribed: number;
  alreadySubscribed: number;
  /** Unsubscribed before, so left as they are. */
  keptUnsubscribed: number;
  /** Addresses that can't be used (a marketplace relay). */
  skipped: number;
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
