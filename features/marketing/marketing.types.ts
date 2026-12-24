/** Shapes the marketing pages show (from marketing.data.ts). Client-safe. */

import type { marketingCampaigns } from "@/database/schema";
import type { OfferStatus } from "@/features/offers/offer.types";
import type { LocalDate } from "@/shared/domain/local-time";
import type { OfferOpenTo, PostFormat, SocialChannel } from "@/shared/domain/values";
import type { Cents } from "@/shared/money/types";
import type { WhyNotMailed } from "./domain/mailable";
import type { ListStatus } from "./queries/contacts.reads";
import type { SocialShare } from "./social-shares.types";

type CampaignStatus = (typeof marketingCampaigns.$inferSelect)["status"];

/** One customer on the mailing list (rule 14.2): gets marketing email, or asked to stop. */
export interface MarketingContactRow {
  customerId: string;
  email: string;
  name: string;
  /** customer.source: the list they're on. */
  source: string;
  status: ListStatus;
  /** Gets offers by text (rule 14.9). */
  smsSubscribed: boolean;
  /** When and how they said yes, if they ever did: nobody needs to have. */
  consentAt: Date | null;
  consentHow: string | null;
  unsubscribedAt: Date | null;
  /** When KOS first had them. */
  createdAt: Date;
}

interface MarketingList {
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
  /** Who gets offers by text, in all and by list (customer.source). */
  sms: { all: number; bySource: Record<string, number> };
  /** Changes that haven't reached Resend yet. */
  pending: number;
  /** Lists with subscribed customers, largest first: the ones a campaign can go to. */
  lists: MarketingList[];
  /** Every list, for the Mailing list's filter. */
  allLists: MailingListCount[];
}

/** The offer on a campaign or the welcome email, as the marketing screens show it. */
export interface CampaignOffer {
  id: string;
  code: string;
  name: string;
  /** "10% off the charter" */
  gives: string;
  openTo: OfferOpenTo;
  /** For offerSendProblem: a scheduled email may go before the code works. */
  startsAt: Date;
  endsAt: Date | null;
  status: OfferStatus;
}

/** What Resend says happened, in people. */
export interface CampaignResults {
  delivered: number;
  opened: number;
  clicked: number;
  bounced: number;
  complained: number;
  unsubscribed: number;
  /** When Resend last said so. */
  at: Date;
}

export interface CampaignListItem {
  id: string;
  name: string;
  subject: string;
  audience: string;
  status: CampaignStatus;
  imageUrl: string | null;
  offerCode: string | null;
  /** The day the team plans to send a draft, on the calendar only. */
  plannedFor: LocalDate | null;
  scheduledAt: Date | null;
  sentAt: Date | null;
  /** A draft whose last send reached nobody (Resend failed it): when it should have gone. */
  failedSend: Date | null;
  recipientCount: number | null;
  /** Null for a draft, and for one Resend never answered for. */
  resendBroadcastId: string | null;
  /** Null until Resend has counted some. */
  results: CampaignResults | null;
  updatedAt: Date;
}

/** What became of the texts sent with a campaign, in people. */
export interface CampaignTextResults {
  sent: number;
  delivered: number;
  failed: number;
  /** Texted STOP after it. */
  unsubscribed: number;
  /** Someone pressed Cancel sending. */
  cancelled: boolean;
}

export interface Campaign extends CampaignListItem {
  previewText: string;
  heading: string;
  body: string;
  buttonLabel: string | null;
  buttonUrl: string | null;
  offerId: string | null;
  offer: CampaignOffer | null;
  /** The text that goes with it. Blank: none does. */
  textBody: string;
  /** Who could get the text when it was sent. */
  textRecipientCount: number | null;
  /** When texts may start. Null until the email service has the campaign. */
  textDueAt: Date | null;
  textFinishedAt: Date | null;
}

/** Trips booked with the code of a campaign that went out, however the guest came by it. */
export interface CampaignBookings {
  /** Reserved, Confirmed or Completed. */
  trips: number;
  /** Null without trip:view-economics. */
  bookedCents: Cents | null;
  /** The campaigns that went out with this code: over 1, these trips count for all of them. */
  campaigns: number;
}

/** What the team edits on a draft. */
export type CampaignFields = EmailWords &
  Pick<Campaign, "name" | "audience" | "offerId" | "textBody">;

/** What the team writes in an email: a campaign's, or the welcome email's. */
export type EmailWords = Pick<
  Campaign,
  "subject" | "previewText" | "heading" | "body" | "imageUrl" | "buttonLabel" | "buttonUrl"
>;

export interface CampaignAudience {
  value: string;
  label: string;
  size: number;
  /** Of those, the ones Resend already has: a campaign sent now reaches only them. */
  ready: number;
  /** How many phones its text reaches: people who said yes to offers by text (rule 14.9). */
  texts: number;
}

/** What a calendar day holds. `at` is null for a draft's planned day. */
export interface CalendarCampaign {
  id: string;
  label: string;
  status: CampaignStatus;
  day: LocalDate;
  at: Date | null;
  /** A draft whose last send reached nobody. */
  notSent: boolean;
}

/** A post the team plans for KOS's social accounts. */
export interface SocialPost {
  id: string;
  title: string;
  channels: SocialChannel[];
  day: LocalDate;
  /** Minutes after midnight on the team's clock: 600 is 10:00 AM. Null: no time set. */
  minutes: number | null;
  /** Null: not decided. */
  format: PostFormat | null;
  /** What to photograph or film. */
  visual: string;
  caption: string;
  imageUrl: string | null;
  /** The campaign it's part of. */
  campaign: CampaignChoice | null;
  /** When it was marked published, by someone or because Buffer published it. */
  publishedAt: Date | null;
  /** What Buffer has of it; null when KOS has no Buffer account connected. */
  buffer: {
    shares: SocialShare[];
    /** Why it can't be changed, moved, deleted or marked as published now; null when it can. */
    hold: string | null;
  } | null;
}

/** A post as it's stored, before anything is asked about Buffer. */
export type StoredPost = Omit<SocialPost, "buffer">;

/** A campaign a post can be part of. */
export interface CampaignChoice {
  id: string;
  label: string;
}

/** An offer's days: from its first to its last, or with no end. */
export interface CalendarOffer {
  id: string;
  code: string;
  /** "10% off", "$200 off". */
  discount: string;
  from: LocalDate;
  to: LocalDate | null;
  status: OfferStatus;
}

/** One month in whole weeks (calendarDays), on the team's clock. */
export interface MarketingCalendar {
  /** "2026-12" */
  month: string;
  campaigns: CalendarCampaign[];
  posts: SocialPost[];
  offers: CalendarOffer[];
}

export interface WelcomeEmail {
  /** When it was switched on; null while it's off. */
  onAt: Date | null;
  words: EmailWords;
  offer: CampaignOffer | null;
  sent: number;
  /** Null with no offer. */
  booked: number | null;
  offerProblem: string | null;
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
