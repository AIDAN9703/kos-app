/** Shapes the marketing pages show (from marketing.data.ts). Client-safe. */

import type { marketingCampaigns } from "@/database/schema";
import type { OfferListItem, OfferStatus } from "@/features/offers/offer.types";
import type { LocalDate } from "@/shared/domain/local-time";
import type { OfferOpenTo } from "@/shared/domain/values";
import type { Cents } from "@/shared/money/types";
import type { WhyNotMailed } from "./domain/mailable";
import type { ListStatus } from "./queries/contacts.reads";

export type CampaignStatus = (typeof marketingCampaigns.$inferSelect)["status"];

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

export interface Campaign extends CampaignListItem {
  previewText: string;
  heading: string;
  body: string;
  buttonLabel: string | null;
  buttonUrl: string | null;
  offerId: string | null;
  offer: CampaignOffer | null;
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
  | "offerId"
>;

export interface CampaignAudience {
  value: string;
  label: string;
  size: number;
  /** Of those, the ones Resend already has: a campaign sent now reaches only them. */
  ready: number;
}

/** What a calendar day holds. `at` is null for a draft's planned day. */
export interface CalendarCampaign {
  id: string;
  label: string;
  status: CampaignStatus;
  day: LocalDate;
  at: Date | null;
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
  offers: CalendarOffer[];
}

/** Something on the Overview the team has to look at. Beside `sync` goes the Sync contacts button. */
export interface MarketingProblem {
  kind: "address" | "not-sent" | "spam" | "sync";
  message: string;
  campaignId?: string;
  /** With `sync`: how many changes wait. */
  waiting?: number;
}

/** Marketing's front page. "30" is the last 30 days. */
export interface MarketingOverview {
  /** Customers who get marketing email. */
  people: number;
  joined30: number;
  /** Over the campaigns sent in the 30 days that have results; null when none has. */
  delivered30: number | null;
  /** Null while nobody counts clicks (clicksCounted). */
  clicked30: number | null;
  campaigns30: number;
  bookedWithCodes30: number;
  /** Null without trip:view-economics. */
  bookedCents30: Cents | null;
  /** The next campaign to go out, or the one going out now. */
  next: CampaignListItem | null;
  /** Up to 5, the last sent first. */
  recent: CampaignListItem[];
  /** Up to 3 emails started and not sent, those planned for a day first. */
  drafts: CampaignListItem[];
  /** Every offer guests can use now, the one that ends first on top. */
  liveOffers: OfferListItem[];
  /** The first steps. `offer`: there's one to email. `sent`: a campaign went out, or is scheduled to. */
  setup: { offer: boolean; sent: boolean };
  problems: MarketingProblem[];
}

export interface WelcomeEmail {
  /** When it was switched on; null while it's off. */
  onAt: Date | null;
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
