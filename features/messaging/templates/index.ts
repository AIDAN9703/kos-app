import type { TripEmailData } from "@/features/trips/trip-email.types";
import type { LocalDate } from "@/shared/domain/local-time";
import type { CancelReason, PaymentMethod, PayoutMethod } from "@/shared/domain/values";
import type { Receipt } from "@/shared/money";
import type { TeamAlert } from "../alerts";
import { accountTemplates } from "./account";
import { captainTemplates, type CaptainTripSheet } from "./captain";
import { draftToText, type EmailAttachment } from "./draft";
import { gsmSafe } from "./format";
import { guestTemplates, type Built } from "./guest";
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
  | "auth.sign_in_code"
  | "auth.verify_email"
  | "auth.reset_password"
  | "auth.change_email"
  | "owner.paid"
  | "owner.invite"
  | "owner.insurance_expiring"
  | "owner.monthly_statement"
  | "captain.trip_assigned"
  | "captain.trip_tomorrow"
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
  "guest.request_received": { trip: TripEmailData };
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
  "auth.sign_in_code": { code: string; expiresInMinutes: number };
  "auth.verify_email": { name: string | null; url: string };
  "auth.reset_password": {
    name: string | null;
    url: string;
    /** An account an admin created has no password yet: the email is its invitation. */
    accountSetup?: boolean;
  };
  "auth.change_email": { name: string | null; newEmail: string; url: string };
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
  /** A staff member's reply from a lead or a trip (PORTALS 6.1 b): their words, as written. */
  "guest.reply": { text: string; tripRef: string | null };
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
}

const TEMPLATES: { [K in TemplateName]: (data: TemplateData[K]) => Built } = {
  ...guestTemplates,
  ...accountTemplates,
  ...captainTemplates,
};

/** Every template name, for checking a stored message row before a retry renders it. */
export const TEMPLATE_NAMES = Object.keys(TEMPLATES) as TemplateName[];

export function isTemplateName(name: string): name is TemplateName {
  return Object.hasOwn(TEMPLATES, name);
}

function build<T extends TemplateName>(name: T, data: TemplateData[T]): Built {
  const template = TEMPLATES[name] as (data: TemplateData[T]) => Built;
  if (!template) throw new RangeError(`Unknown message template: ${name}`);
  return template(data);
}

/** Pure: the email for this template and payload. */
export function renderEmail<T extends TemplateName>(name: T, data: TemplateData[T]): RenderedEmail {
  const { email } = build(name, data);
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
