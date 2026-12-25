import type { TimelineItem } from "@/features/history/queries/events.reads";
import type { TemplateName } from "@/features/messaging/templates";
import { DECLINE_REASON_STAFF } from "@/features/trips/domain/owner-ask";
import { ownerWordsFor } from "@/features/trips/domain/owner-words";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { MoneyLens } from "@/shared/lib/auth/money-access";

/**
 * Every staff timeline as its viewer may read it (staff roles spec 7): the
 * trip page, the lead, the person page and the owner page, and a boat's
 * should it get one. One rule for all of them, so none can drift.
 *
 * A viewer with the money permissions an admin holds (KOS's economics, owner
 * payouts, commissions) reads the timeline as it is; only the company's own
 * money stays with company:view. Anyone else (Operations, a broker, an admin
 * looking through the broker portal) reads a timeline built from an
 * ALLOW-list: each event type and message template below says which money
 * permissions its line needs, and a type that isn't listed, or is listed as
 * null, never reaches them. So a new event type stays hidden from them until
 * someone decides it carries no money (the Record types make that decision
 * part of adding one). On that list:
 * - the guest's side of money is open (the price, what they paid, refunds,
 *   disputes); owner pay going out, payout details, commissions (but a
 *   broker's own, `ownBrokerId`: 13.4), who brought a trip in, boat rates
 *   and owner nets, a markup change and company money are not;
 * - no raw data reaches the page (amounts, fees, before/after): a message
 *   keeps only its channel, an event none, and an owner-pay note stays with
 *   who sees owner pay;
 * - an owner's own words (their yes, their no, a problem they reported)
 *   reach a viewer without the economics with any dollar figure read as "an
 *   amount", and a no for the price not at all: what an owner wants to be
 *   paid is owner pay;
 * - a message to an owner reads as its template's label, not its subject
 *   ("Email to sam@…: Their pay was sent", never "KOS Yachts sent you $…").
 * Pure: the door works out the lens (moneyLens) and passes it in.
 */

type Money = keyof MoneyLens;

/** The money permissions a line needs (all of them), or a rule that says so per line. */
type Needs = readonly Money[] | ((item: TimelineItem) => readonly Money[]);

const NONE: readonly Money[] = [];
const ECONOMICS: readonly Money[] = ["economics"];
/** Owner pay going out: what the owner is paid (economics) and their payouts. */
const OWNER_PAY: readonly Money[] = ["economics", "payouts"];
const PAYOUTS: readonly Money[] = ["payouts"];
const COMMISSIONS: readonly Money[] = ["commissions"];
const COMPANY: readonly Money[] = ["company"];

type EventTypeValue = (typeof EVENT_TYPES)[keyof typeof EVENT_TYPES];

/** "Booking settings changed on Kismet: markup, turnaround": the markup is KOS's margin. */
const markupChange = (i: TimelineItem) => (/\bmarkup\b/i.test(i.summary) ? ECONOMICS : NONE);

/**
 * Each event type a money-free viewer may read, and what its line needs.
 * null: never on their timeline.
 */
const EVENT_NEEDS: Record<EventTypeValue, Needs | null> = {
  [EVENT_TYPES.TRIP_CREATED]: NONE,
  [EVENT_TYPES.STAGE_CHANGED]: NONE,
  [EVENT_TYPES.DETAILS_CHANGED]: NONE,
  [EVENT_TYPES.RESCHEDULED]: NONE,
  [EVENT_TYPES.BOAT_ADDED]: NONE,
  [EVENT_TYPES.BOAT_SWAPPED]: NONE,
  [EVENT_TYPES.BOAT_DROPPED]: NONE,
  // The guest's price, quote and pay link: the guest's side of money.
  [EVENT_TYPES.PRICED]: NONE,
  [EVENT_TYPES.QUOTE_SENT]: NONE,
  [EVENT_TYPES.BALANCE_LINK_SENT]: NONE,
  [EVENT_TYPES.HOLD_EXTENDED]: NONE,
  [EVENT_TYPES.HOLD_EXPIRED]: NONE,
  [EVENT_TYPES.PAY_LATER_SET]: NONE,
  [EVENT_TYPES.SCHEDULE_CHANGED]: NONE,
  [EVENT_TYPES.OWNER_CONFIRMED]: NONE,
  [EVENT_TYPES.OWNER_ASKED]: NONE,
  [EVENT_TYPES.OWNER_DECLINED]: NONE,
  [EVENT_TYPES.OWNER_NO_ANSWER]: NONE,
  [EVENT_TYPES.OWNER_DATE_TAKEN]: NONE,
  [EVENT_TYPES.OWNER_TOLD]: NONE,
  [EVENT_TYPES.OWNER_REPORTED_PROBLEM]: NONE,
  // No cost in the line (assign-captain.ts); the cost is in before/after, which never shows.
  [EVENT_TYPES.CAPTAIN_ASSIGNED]: NONE,
  [EVENT_TYPES.CREW_CHANGED]: NONE,
  // "Owner pay set for Kismet": no amount in the line, and its note is hidden (shapeLine).
  [EVENT_TYPES.OWNER_PAY_SET]: NONE,
  // "Trip costs updated": the amounts are in before/after only.
  [EVENT_TYPES.COSTS_CHANGED]: NONE,
  [EVENT_TYPES.CLAIMED]: NONE,
  [EVENT_TYPES.ASSIGNED]: NONE,
  [EVENT_TYPES.IMPORT_CLASH]: NONE,
  [EVENT_TYPES.SLOT_TAKEN]: NONE,
  [EVENT_TYPES.MIGRATED]: NONE,
  [EVENT_TYPES.NOTE_ADDED]: NONE,
  [EVENT_TYPES.CONTACT_LOGGED]: NONE,
  [EVENT_TYPES.CONTACT_RECEIVED]: NONE,
  [EVENT_TYPES.CHECKOUT_STARTED]: NONE,
  [EVENT_TYPES.CHECKOUT_EXPIRED]: NONE,
  [EVENT_TYPES.PAYMENT_RECEIVED]: NONE,
  [EVENT_TYPES.PAYMENT_CLEARING]: NONE,
  [EVENT_TYPES.PAYMENT_FAILED]: NONE,
  [EVENT_TYPES.PAYMENT_RECORDED]: NONE,
  [EVENT_TYPES.PAYMENT_CORRECTED]: NONE,
  [EVENT_TYPES.PAYMENT_ON_CLOSED_TRIP]: NONE,
  [EVENT_TYPES.REFUND_ISSUED]: NONE,
  [EVENT_TYPES.REFUND_SYNCED]: NONE,
  [EVENT_TYPES.REFUND_FAILED]: NONE,
  [EVENT_TYPES.REFUND_CREDIT_SET]: NONE,
  [EVENT_TYPES.DISPUTE_OPENED]: NONE,
  [EVENT_TYPES.DISPUTE_UPDATED]: NONE,
  [EVENT_TYPES.DISPUTE_CLOSED]: NONE,
  // Owner pay going out: its lines carry the amounts.
  [EVENT_TYPES.PAYOUT_SPLIT]: OWNER_PAY,
  [EVENT_TYPES.PAYOUT_MADE_UP]: OWNER_PAY,
  [EVENT_TYPES.PAYOUT_RELEASED]: OWNER_PAY,
  [EVENT_TYPES.PAYOUT_REVERSED]: OWNER_PAY,
  [EVENT_TYPES.PAYOUT_RECORDED]: OWNER_PAY,
  [EVENT_TYPES.PAYOUT_VOIDED]: OWNER_PAY,
  [EVENT_TYPES.PAYOUT_FAILED]: OWNER_PAY,
  [EVENT_TYPES.PAY_RELEASED]: OWNER_PAY,
  // How an owner is paid: their Zelle and bank.
  [EVENT_TYPES.PAYOUT_DETAILS_CHANGED]: PAYOUTS,
  [EVENT_TYPES.PAYOUT_ACCOUNT_APPROVED]: PAYOUTS,
  [EVENT_TYPES.OWNER_MEMBER_INVITED]: NONE,
  [EVENT_TYPES.OWNER_MEMBER_ROLE_CHANGED]: NONE,
  [EVENT_TYPES.OWNER_MEMBER_REMOVED]: NONE,
  [EVENT_TYPES.OWNER_MEMBER_JOINED]: NONE,
  // The owner's contact email or phone: who they are, not what they're paid.
  [EVENT_TYPES.OWNER_CONTACT_CHANGED]: NONE,
  // A broker reads their own (ownBrokerId).
  [EVENT_TYPES.COMMISSION_COMPUTED]: COMMISSIONS,
  [EVENT_TYPES.COMMISSION_PAID]: COMMISSIONS,
  [EVENT_TYPES.INQUIRY_RECEIVED]: NONE,
  [EVENT_TYPES.INQUIRY_CLAIMED]: NONE,
  [EVENT_TYPES.INQUIRY_ASSIGNED]: NONE,
  [EVENT_TYPES.INQUIRY_REPLIED]: NONE,
  [EVENT_TYPES.INQUIRY_CLOSED]: NONE,
  [EVENT_TYPES.INQUIRY_REOPENED]: NONE,
  [EVENT_TYPES.INQUIRY_CONVERTED]: NONE,
  [EVENT_TYPES.CUSTOMER_LINKED]: NONE,
  [EVENT_TYPES.CUSTOMER_UPDATED]: NONE,
  [EVENT_TYPES.CUSTOMER_LIST_RECORD_JOINED]: NONE,
  [EVENT_TYPES.CUSTOMER_BROKER_SET]: NONE,
  [EVENT_TYPES.CUSTOMER_EMAIL_CLASH]: NONE,
  [EVENT_TYPES.CONSENT_CHANGED]: NONE,
  // Guest prices with the markup, and owner nets.
  [EVENT_TYPES.BOAT_RATES_CHANGED]: ECONOMICS,
  [EVENT_TYPES.BOAT_OWNER_RATES_CHANGED]: ECONOMICS,
  [EVENT_TYPES.BOAT_OWNER_LISTING_CHANGED]: NONE,
  [EVENT_TYPES.BOAT_SETTINGS_CHANGED]: markupChange,
  [EVENT_TYPES.BOAT_BLOCKED]: NONE,
  [EVENT_TYPES.BOAT_UNBLOCKED]: NONE,
  [EVENT_TYPES.BOAT_OWNER_MOVED]: NONE,
  [EVENT_TYPES.ROLES_CHANGED]: NONE,
  [EVENT_TYPES.USER_DEACTIVATED]: NONE,
  [EVENT_TYPES.USER_REACTIVATED]: NONE,
  [EVENT_TYPES.LOGIN_DETAILS_CHANGED]: NONE,
  // A broker's rate and Zelle are in its line.
  [EVENT_TYPES.BROKER_CHANGED]: COMMISSIONS,
  [EVENT_TYPES.PERSON_DELETED]: NONE,
  // The business rules, the default markup among them: an audit view's, not a timeline's.
  [EVENT_TYPES.SETTINGS_CHANGED]: null,
  [EVENT_TYPES.COMPANY_ENTRY_ADDED]: COMPANY,
  [EVENT_TYPES.COMPANY_ENTRY_VOIDED]: COMPANY,
  [EVENT_TYPES.COMPANY_RECURRING_CHANGED]: COMPANY,
  // A campaign's name and audience size: no money. On the staff member, and no timeline lists them.
  [EVENT_TYPES.CAMPAIGN_SENT]: NONE,
  [EVENT_TYPES.CAMPAIGN_SCHEDULED]: NONE,
  [EVENT_TYPES.CAMPAIGN_UNSCHEDULED]: NONE,
  [EVENT_TYPES.CAMPAIGN_FAILED]: NONE,
  [EVENT_TYPES.CAMPAIGN_TEXT_CANCELLED]: NONE,
  [EVENT_TYPES.CAMPAIGN_DELETED]: NONE,
  // An offer's code and what it takes off the guest's price, never what KOS keeps. Also on the staff member.
  [EVENT_TYPES.OFFER_CREATED]: NONE,
  [EVENT_TYPES.OFFER_CHANGED]: NONE,
  // Who's on the mailing list: no money.
  [EVENT_TYPES.LIST_PEOPLE_ADDED]: NONE,
  [EVENT_TYPES.MAILING_LIST_EXPORTED]: NONE,
  [EVENT_TYPES.MARKETING_RESUBSCRIBED]: NONE,
  [EVENT_TYPES.WELCOME_EMAIL_CHANGED]: NONE,
  [EVENT_TYPES.BRAND_VOICE_CHANGED]: NONE,
};

/**
 * The old app's history, brought over by the data migration: it never held
 * owner pay or payouts (GAP-ANALYSIS, "Money log"), but its "Financials
 * captured" rows are KOS's numbers.
 */
function oldAppNeeds(item: TimelineItem): readonly Money[] | null {
  const old =
    item.type.startsWith("booking.") ||
    item.type.startsWith("lead.") ||
    item.type === "legacy.status_changed";
  if (!old) return null;
  return /^financials captured/i.test(item.summary.trim()) ? ECONOMICS : NONE;
}

/** Who brought an older trip in (a broker, or KOS): commission's to know. */
const BROUGHT_BY_SET = "trip.brought_by_set";

type OwnerTemplate = Extract<TemplateName, `owner.${string}`>;

/** What a message to an owner reads as, whatever its subject said (no amounts, no payout details). */
const OWNER_TEMPLATE_LABELS: Record<OwnerTemplate, string> = {
  "owner.paid": "Their pay was sent",
  "owner.invite": "Invite to the owner's account",
  "owner.insurance_expiring": "Insurance expiring",
  "owner.monthly_statement": "Monthly statement",
  "owner.confirm_request": "Can the boat do it?",
  "owner.confirm_reminder": "Reminder: can the boat do it?",
  "owner.new_booking": "Booked",
  "owner.trip_cancelled": "Cancelled",
  "owner.answer_recorded": "Their answer was recorded",
  "owner.date_released": "Not booked",
  "owner.payout_details_changed": "Payout details changed",
};

/** Each template a money-free viewer may read, and what its line needs. null: never. */
const MESSAGE_NEEDS: Record<TemplateName, Needs | null> = {
  "guest.inquiry_received": NONE,
  "guest.request_received": NONE,
  "guest.trip_link": NONE,
  "guest.payment_receipt": NONE,
  "guest.payment_clearing": NONE,
  "guest.payment_failed": NONE,
  "guest.trip_confirmed": NONE,
  "guest.balance_changed": NONE,
  "guest.balance_reminder": NONE,
  "guest.balance_due": NONE,
  "guest.trip_details": NONE,
  "guest.thank_you": NONE,
  "guest.trip_cancelled": NONE,
  "guest.refund_issued": NONE,
  "guest.account_invite": NONE,
  "guest.reply": NONE,
  "guest.new_message": NONE,
  "guest.welcome": NONE,
  "guest.campaign_text": NONE,
  "guest.offer_texts_on": NONE,
  "guest.request_declined": NONE,
  "guest.trip_rescheduled": NONE,
  "auth.sign_in_code": NONE,
  "auth.reset_password": NONE,
  "owner.paid": OWNER_PAY,
  "owner.monthly_statement": OWNER_PAY,
  "owner.payout_details_changed": PAYOUTS,
  "owner.invite": NONE,
  "owner.insurance_expiring": NONE,
  "owner.confirm_request": NONE,
  "owner.confirm_reminder": NONE,
  "owner.new_booking": NONE,
  "owner.trip_cancelled": NONE,
  "owner.answer_recorded": NONE,
  "owner.date_released": NONE,
  "captain.trip_assigned": NONE,
  "captain.trip_tomorrow": NONE,
  "captain.trip_cancelled": NONE,
  // The team's own emails: the team's, as on the trip page before (and older ones had amounts).
  "team.alert": null,
};

function needsOf(item: TimelineItem): readonly Money[] | null {
  if (item.kind === "message") {
    const rule = Object.hasOwn(MESSAGE_NEEDS, item.type)
      ? MESSAGE_NEEDS[item.type as TemplateName]
      : null;
    return typeof rule === "function" ? rule(item) : rule;
  }
  if (item.type === BROUGHT_BY_SET) return COMMISSIONS;
  if (Object.hasOwn(EVENT_NEEDS, item.type)) {
    const rule = EVENT_NEEDS[item.type as EventTypeValue];
    return typeof rule === "function" ? rule(item) : rule;
  }
  return oldAppNeeds(item);
}

/** The viewer holds what an admin holds: the timeline as it is. */
function seesAllMoney(money: MoneyLens): boolean {
  return money.economics && money.payouts && money.commissions;
}

/**
 * "Email to sam@bayview.example: Their pay was sent". Only a listed template
 * gets this far (MESSAGE_NEEDS), and every owner template has a label.
 */
function ownerMessageLine(item: TimelineItem): string {
  const label = OWNER_TEMPLATE_LABELS[item.type as OwnerTemplate];
  const to = /^((?:Email|Text) to [^:]+):/.exec(item.summary)?.[1];
  return to ? `${to}: ${label}` : label;
}

/** What an owner wrote in their own words, on their yes, their no, or a problem they reported. */
const OWNER_WORDS: ReadonlySet<string> = new Set([
  EVENT_TYPES.OWNER_CONFIRMED,
  EVENT_TYPES.OWNER_DECLINED,
  EVENT_TYPES.OWNER_REPORTED_PROBLEM,
]);

/** "Bayview can't do it: Not at this price (by text)" (owner-answer-steps). */
const PRICE_DECLINE = `: ${DECLINE_REASON_STAFF.PRICE}`;

/**
 * An event's note as this viewer reads it: an owner-pay note only with the
 * economics (and none on this path), and an owner's own words as the trip
 * page's owner line reads them (ownerWordsFor): without the economics
 * scrubbed of figures, or gone when they said no for the price.
 */
function contentFor(item: TimelineItem, money: MoneyLens): string | null {
  if (item.content === null || item.kind !== "event") return item.content;
  if (item.type === EVENT_TYPES.OWNER_PAY_SET) return null;
  if (!OWNER_WORDS.has(item.type)) return item.content;
  return ownerWordsFor(item.content, {
    economics: money.economics,
    declinedForPrice:
      item.type === EVENT_TYPES.OWNER_DECLINED && item.summary.includes(PRICE_DECLINE),
  });
}

/** A line as a money-free viewer reads it: no raw data, no owner-pay note, owner mail by its label. */
function shapeLine(item: TimelineItem, money: MoneyLens): TimelineItem {
  return {
    ...item,
    summary:
      item.kind === "message" && item.type.startsWith("owner.")
        ? ownerMessageLine(item)
        : item.summary,
    content: contentFor(item, money),
    data:
      item.kind === "message"
        ? { channel: (item.data as { channel?: string } | null)?.channel ?? null }
        : null,
  };
}

/**
 * The timeline as this viewer may read it. `ownBrokerId`: the viewer's own
 * broker record on a trip they brought in, whose commission lines they read.
 */
export function timelineForViewer(
  items: readonly TimelineItem[],
  money: MoneyLens,
  opts: { ownBrokerId?: string | null } = {}
): TimelineItem[] {
  if (seesAllMoney(money)) {
    return items.filter((i) => money.company || !i.type.startsWith("company."));
  }
  const ownBrokerId = opts.ownBrokerId ?? null;
  return items
    .filter((item) => {
      if (item.kind === "event" && item.type.startsWith("commission.") && ownBrokerId !== null) {
        const brokerId = (item.data as { brokerId?: string } | null)?.brokerId;
        if (brokerId === ownBrokerId) return true;
      }
      const needs = needsOf(item);
      return needs !== null && needs.every((m) => money[m]);
    })
    .map((item) => shapeLine(item, money));
}
