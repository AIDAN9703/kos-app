import type { CampaignEmailOffer } from "@/features/marketing/lib/campaign-email";
import type { EmailWords } from "@/features/marketing/marketing.types";
import type { UnsubscribeLinks } from "@/features/marketing/unsubscribe-link";
import type { TripEmailData } from "@/features/trips/trip-email.types";
import type { LocalDate } from "@/shared/domain/local-time";
import { gsmSafe } from "@/shared/domain/sms";
import type { CancelReason, PaymentMethod, PayoutMethod } from "@/shared/domain/values";
import type { Role } from "@/shared/lib/auth/permissions";
import type { Receipt } from "@/shared/money";
import type { TeamAlert } from "../alerts";
import { accountTemplates } from "./account";
import { captainTemplates, type CaptainTripSheet } from "./captain";
import { draftToText, type EmailAttachment, type EmailDraft } from "./draft";
import { guestTemplates, type Built } from "./guest";
import { ownerTemplates, type OwnerCharterNote, type OwnerPayoutDetailsChanged } from "./owner";
import { draftToHtml } from "./layout";

/**
 * Every email and text the app sends (ARCHITECTURE section 7). Pure: each
 * template turns its payload into a plain draft (./draft.ts), which renders as
 * the text body, the branded HTML body (./layout.ts) and a text message.
 */
export type TemplateName =
  | "guest.inquiry_received"
  | "guest.request_received"
  | "guest.trip_link"
  | "guest.payment_receipt"
  | "guest.payment_clearing"
  | "guest.payment_failed"
  | "guest.trip_confirmed"
  | "guest.balance_changed"
  | "guest.balance_reminder"
  | "guest.balance_due"
  | "guest.trip_details"
  | "guest.thank_you"
  | "guest.trip_cancelled"
  | "guest.refund_issued"
  | "guest.account_invite"
  | "guest.reply"
  | "guest.new_message"
  | "guest.welcome"
  | "guest.campaign_text"
  | "guest.offer_texts_on"
  | "auth.sign_in_code"
  | "auth.reset_password"
  | "owner.paid"
  | "owner.invite"
  | "owner.insurance_expiring"
  | "owner.monthly_statement"
  | "owner.confirm_request"
  | "owner.confirm_reminder"
  | "owner.new_booking"
  | "owner.trip_cancelled"
  | "owner.answer_recorded"
  | "owner.date_released"
  | "owner.payout_details_changed"
  | "guest.request_declined"
  | "guest.trip_rescheduled"
  | "captain.trip_assigned"
  | "captain.trip_tomorrow"
  | "captain.trip_cancelled"
  | "team.alert";

/** One owner payout line on owner.paid and owner.monthly_statement. */
export interface OwnerPayoutLine {
  tripRef: string;
  boatName: string;
  tripDate: LocalDate;
  amountCents: number;
}

/**
 * The payload of each template. It is stored on the message row (jsonb), and a
 * retry re-renders the same message from that stored copy. So every payload is
 * plain JSON: a time is an ISO string, never a Date (checked below).
 */
export interface TemplateData {
  "guest.inquiry_received": {
    name: string;
    boatName: string | null;
    preferredDate: LocalDate | null;
    /** The reply promise (RULES.inquiryReplyHours). */
    replyWithinHours: number;
  };
  "guest.request_received": {
    trip: TripEmailData;
    /** ISO: the owner's deadline on an Ask boat ("You'll hear by Fri 6:00 PM EDT", PORTALS 7.9). */
    hearBy?: string | null;
  };
  /** The owner can't do a website request (PORTALS 7.7). `day`: "Nov 28". */
  "guest.request_declined": { trip: TripEmailData; boatName: string; day: string };
  /** A booked trip's time changed. `was`: the old time, worded ("Sat, Nov 7 · 10:00 AM – 2:00 PM EST"). */
  "guest.trip_rescheduled": { trip: TripEmailData; was: string };
  "guest.trip_link": {
    trip: TripEmailData;
    /** ISO time. */
    holdExpiresAt: string | null;
    tripUrl: string;
  };
  "guest.payment_receipt": {
    trip: TripEmailData;
    receipt: Receipt;
    /** The trip was Confirmed when it was sent: no "we check your date with the boat". */
    confirmed?: boolean;
  };
  "guest.payment_clearing": { trip: TripEmailData; amountCents: number };
  "guest.payment_failed": { trip: TripEmailData; amountCents: number };
  "guest.trip_confirmed": { trip: TripEmailData };
  /** A booked trip's price went up (rule 9.6). */
  "guest.balance_changed": { trip: TripEmailData; totalBeforeCents: number };
  "guest.balance_reminder": { trip: TripEmailData; dueDate: LocalDate };
  "guest.balance_due": { trip: TripEmailData; dueDate: LocalDate };
  /**
   * Where, when, what to bring, and that gratuity isn't included (rules 14, 4.3). One per trip
   * boat: the renderer picks trip.boats by tripBoatId, the same id as the dedupe key.
   */
  "guest.trip_details": { trip: TripEmailData; tripBoatId: string };
  "guest.thank_you": { trip: TripEmailData; reviewUrl: string | null };
  "guest.trip_cancelled": { trip: TripEmailData; reason: CancelReason };
  "guest.refund_issued": { trip: TripEmailData; amountCents: number; method: PaymentMethod | null };
  /** "See your trip: sign in with your email" (rule 2.2). */
  "guest.account_invite": {
    name: string;
    email: string;
    signInUrl: string;
    tripRef: string | null;
  };
  /**
   * An emailed code. `purpose`: signing in (or signing up); confirming the
   * signed-in account's email (the booking's email step, profile's Verify);
   * or the profile's email change: approving it from the current address
   * ("approve-email-change", which names `newEmail`), then making the new
   * address the account's ("change-email", sent to it).
   */
  "auth.sign_in_code": {
    code: string;
    expiresInMinutes: number;
    purpose: "sign-in" | "confirm-email" | "approve-email-change" | "change-email";
    /** approve-email-change: the address the account is changing to. */
    newEmail?: string | null;
  };
  /**
   * The password email, chosen when it's sent (features/users/sign-in-state.ts):
   * "setup" for a login an admin made that hasn't signed in, "choose-password"
   * for one that signs in without a password, "reset" for one with a password.
   * `url` is the link to choose a password; it works for one hour.
   */
  "auth.reset_password":
    | { kind: "choose-password" | "reset"; name: string | null; url: string }
    | {
        kind: "setup";
        name: string | null;
        url: string;
        /** The address they sign in with, shown in the email. */
        email: string;
        /** The sign-in page, with nothing about them in it. */
        signInUrl: string;
        /** What they were added as, from their roles when it's sent. */
        roles: Role[];
      };
  "owner.paid": {
    ownerName: string;
    method: PayoutMethod;
    totalCents: number;
    payouts: OwnerPayoutLine[];
    /** The owner portal's Earnings page, for the button. */
    earningsUrl?: string | null;
  };
  "owner.invite": {
    accountName: string;
    invitedBy: string | null;
    role: "OWNER" | "MANAGER";
    acceptUrl: string;
    /** ISO time. */
    expiresAt: string;
  };
  "owner.insurance_expiring": {
    boatName: string;
    expiry: LocalDate;
    /** The owner, or the team (rule 3.7). */
    audience: "owner" | "team";
    boatUrl: string | null;
  };
  /** Last month's trips, owner pay and payouts (rule 11.6). */
  "owner.monthly_statement": {
    ownerName: string;
    /** "YYYY-MM". */
    month: string;
    trips: OwnerPayoutLine[];
    ownerPayCents: number;
    paidCents: number;
    owedCents: number;
    payouts: OwnerPayoutLine[];
    /** The owner portal's Earnings page, for the button. */
    earningsUrl?: string | null;
  };
  /** The trip sheet and a calendar invite, when a captain is put on a boat (PORTALS 10.1 row 25). */
  "captain.trip_assigned": {
    sheet: CaptainTripSheet;
    /** ISO: when they were put on it. The invite's stamp, so a newer one replaces an older. */
    issuedAt: string;
  };
  /** The day before, from the daily job. */
  "captain.trip_tomorrow": { sheet: CaptainTripSheet };
  /** The trip is off for this captain: cancelled, or their boat dropped or swapped off. */
  "captain.trip_cancelled": { sheet: CaptainTripSheet; why: "CANCELLED" | "TAKEN_OFF" };
  /**
   * An owner's ask (PORTALS 7.3) and its reminder (7.8). `answerBy` is worded on
   * the boat's clock ("Fri 2:15 PM EST"); `changed` says what moved when it's asked
   * again ("was Sat 10 AM–2 PM, now Sat 1–5 PM").
   */
  "owner.confirm_request": { charter: OwnerCharterNote; answerBy: string; changed: string | null };
  "owner.confirm_reminder": { charter: OwnerCharterNote; answerBy: string; changed: string | null };
  /**
   * A guest paid for a charter (7.11). `answerBy` is set when the owner's ask is
   * still running: they still have to answer, by then ("Fri 2:15 PM EST"); null
   * when they already said yes.
   */
  "owner.new_booking": { charter: OwnerCharterNote; answerBy: string | null };
  /** Cancelled, or the boat dropped (10.1 row 17). `booked`: the guest had paid. */
  "owner.trip_cancelled": { charter: OwnerCharterNote; dropped: boolean; booked: boolean };
  /** Staff answered for the owner from a call or a text. `reason`: the no's, in the owner's words. */
  "owner.answer_recorded": {
    charter: OwnerCharterNote;
    answer: "YES" | "NO";
    via: "PHONE" | "TEXT";
    recordedBy: string | null;
    reason: string | null;
  };
  /** The quote hold ran out after the owner's yes (10.1 row 19). Email only. */
  "owner.date_released": { charter: OwnerCharterNote };
  /** An Owner changed the account's Zelle contact or payout method (AUTH-4): every Owner is emailed. Email only. */
  "owner.payout_details_changed": OwnerPayoutDetailsChanged;
  /** A staff member's reply from a lead or a trip (PORTALS 6.1 b): their words, as written. */
  "guest.reply": { text: string; tripRef: string | null };
  /**
   * Something new in a trip's messages has waited unread for 10 minutes (the chat-nudges job).
   * `url` opens the trip's messages, through sign-in when they aren't signed in.
   */
  "guest.new_message": { name: string | null; tripRef: string; url: string };
  /** Marketing (rule 14.6), an hour after someone signs up. Email only, from the welcome-email job. */
  "guest.welcome": {
    /** "Robin", or "there". */
    firstName: string;
    words: EmailWords;
    /** Null with none picked, or when it doesn't work today. */
    offer: CampaignEmailOffer | null;
    mailingAddress: string;
    unsubscribe: UnsubscribeLinks;
  };
  /** The text that goes with a campaign (rule 14.9), as campaignText wrote it. Text only. */
  "guest.campaign_text": { text: string };
  /** The first text after a yes to offers by text (rule 14.9). Text only. */
  "guest.offer_texts_on": Record<string, never>;
  "team.alert": TeamAlert;
}

/** True when a Date sits anywhere inside T (it would come back from jsonb as a string). */
type HasDate<T> = T extends Date
  ? true
  : T extends readonly (infer U)[]
    ? HasDate<U>
    : T extends object
      ? true extends { [K in keyof T]-?: HasDate<T[K]> }[keyof T]
        ? true
        : false
      : false;
type ExpectFalse<T extends false> = T;
/** Fails typecheck if a payload gains a Date field. */
type _PayloadsAreJson = ExpectFalse<HasDate<TemplateData>>;

export interface RenderedEmail {
  subject: string;
  previewText: string;
  html: string;
  text: string;
  /** Only when the template sends a file (a calendar invite). */
  attachments?: EmailAttachment[];
  /**
   * Only marketing email has it: where a mail app's own Unsubscribe button posts. One with it goes
   * out from Marketing's address (send.ts).
   */
  oneClickUnsubscribe?: string;
}

type AnyBuilt = Built<EmailDraft | RenderedEmail>;

const TEMPLATES: { [K in TemplateName]: (data: TemplateData[K]) => AnyBuilt } = {
  ...guestTemplates,
  ...accountTemplates,
  ...captainTemplates,
  ...ownerTemplates,
};

/** For checking a stored message row's template before a retry renders it. */
export function isTemplateName(name: string): name is TemplateName {
  return Object.hasOwn(TEMPLATES, name);
}

function build<T extends TemplateName>(name: T, data: TemplateData[T]): AnyBuilt {
  const template = TEMPLATES[name] as (data: TemplateData[T]) => AnyBuilt;
  if (!template) throw new RangeError(`Unknown message template: ${name}`);
  return template(data);
}

/** Pure: the email for this template and payload. */
export function renderEmail<T extends TemplateName>(name: T, data: TemplateData[T]): RenderedEmail {
  const { email } = build(name, data);
  if ("html" in email) return email;
  return {
    subject: email.subject,
    previewText: email.previewText,
    html: draftToHtml(email),
    text: draftToText(email),
    ...(email.attachments?.length ? { attachments: email.attachments } : {}),
  };
}

/**
 * Pure: the text message for this template and payload, in the GSM alphabet where the copy
 * allows ("Reply STOP to opt out" is added when sending).
 */
export function renderSms<T extends TemplateName>(name: T, data: TemplateData[T]): string {
  return gsmSafe(build(name, data).sms);
}
