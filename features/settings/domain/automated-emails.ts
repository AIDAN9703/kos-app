import type { TemplateName } from "@/features/messaging/templates";
import { RULES } from "@/shared/domain/policy";
import { plural } from "@/shared/lib/utils/plural";

/**
 * Settings > Automated emails: the emails the app sends by itself, who gets each
 * and when. Client-safe and pure. A new email template goes here or on
 * NOT_LISTED (automated-emails.test.ts checks).
 */

export interface AutomatedEmail {
  template: TemplateName;
  title: string;
  /** When it goes out, as a phrase: "After each payment". */
  sent: string;
}

export interface AutomatedEmailGroup {
  /** Who gets them. */
  to: string;
  emails: readonly AutomatedEmail[];
}

/** The settings a time in the list comes from (Settings > Business rules). */
export interface EmailTimes {
  balanceReminderDays: number;
}

export function automatedEmails({ balanceReminderDays }: EmailTimes): AutomatedEmailGroup[] {
  return [
    {
      to: "Guests",
      emails: [
        {
          template: "guest.inquiry_received",
          title: "Inquiry received",
          sent: "After a question from the website",
        },
        {
          template: "guest.request_received",
          title: "Request received",
          sent: "After a booking request",
        },
        {
          template: "guest.request_declined",
          title: "Request declined",
          sent: "When the owner declines a booking request",
        },
        { template: "guest.trip_link", title: "Quote", sent: "When staff send a quote" },
        { template: "guest.payment_receipt", title: "Payment receipt", sent: "After each payment" },
        {
          template: "guest.payment_clearing",
          title: "Bank payment started",
          sent: "When a bank payment starts to clear (bank payments are off)",
        },
        {
          template: "guest.payment_failed",
          title: "Payment failed",
          sent: "When a bank payment doesn't clear (bank payments are off)",
        },
        {
          template: "guest.trip_confirmed",
          title: "Trip confirmed",
          sent: "When the owner and captain are set",
        },
        {
          template: "guest.trip_rescheduled",
          title: "Trip rescheduled",
          sent: "When a booked trip's date or time changes",
        },
        {
          template: "guest.balance_changed",
          title: "Price increase",
          sent: "When a booked trip's price goes up",
        },
        {
          template: "guest.balance_reminder",
          title: "Balance reminder",
          sent: `${plural(balanceReminderDays, "day")} before the balance is due`,
        },
        {
          template: "guest.balance_due",
          title: "Balance due",
          sent: "On the day the balance is due",
        },
        {
          template: "guest.trip_details",
          title: "Trip details",
          sent: `${RULES.tripDetailsHoursBefore} hours before the trip`,
        },
        { template: "guest.thank_you", title: "Thank you", sent: "The day after the trip" },
        {
          template: "guest.trip_cancelled",
          title: "Trip cancelled",
          sent: "When a trip is cancelled",
        },
        { template: "guest.refund_issued", title: "Refund", sent: "When a refund is issued" },
        {
          template: "guest.account_invite",
          title: "Account invitation",
          sent: "After a first payment without an account",
        },
        {
          template: "guest.new_message",
          title: "New message",
          sent: "When a trip message is unread for 10 minutes",
        },
      ],
    },
    {
      to: "Boat owners",
      emails: [
        {
          template: "owner.confirm_request",
          title: "Charter approval",
          sent: "When a charter needs the owner's approval",
        },
        {
          template: "owner.confirm_reminder",
          title: "Approval reminder",
          sent: "Before the time to answer runs out",
        },
        { template: "owner.new_booking", title: "New booking", sent: "When a guest pays" },
        {
          template: "owner.answer_recorded",
          title: "Answer recorded",
          sent: "When staff record an owner's answer",
        },
        {
          template: "owner.trip_cancelled",
          title: "Charter cancelled",
          sent: "When a charter is cancelled",
        },
        {
          template: "owner.date_released",
          title: "Date released",
          sent: "When an approved quote expires",
        },
        { template: "owner.paid", title: "Payout sent", sent: "When KOS pays an owner" },
        {
          template: "owner.monthly_statement",
          title: "Monthly statement",
          sent: "In the first days of each month",
        },
        {
          template: "owner.insurance_expiring",
          title: "Insurance expiring",
          sent: "Before a boat's insurance expires",
        },
        {
          template: "owner.payout_details_changed",
          title: "Payout details changed",
          sent: "When an owner's Zelle or bank details change",
        },
        {
          template: "owner.invite",
          title: "Owner invitation",
          sent: "When someone is invited to an owner account",
        },
      ],
    },
    {
      to: "Captains",
      emails: [
        {
          template: "captain.trip_assigned",
          title: "Trip assigned",
          sent: "When a captain is assigned",
        },
        { template: "captain.trip_tomorrow", title: "Trip tomorrow", sent: "The day before" },
        {
          template: "captain.trip_cancelled",
          title: "Trip cancelled",
          sent: "When their trip is cancelled or reassigned",
        },
      ],
    },
  ];
}

/** Sent by a person, edited in Marketing, a text only, or carrying a sign-in secret. */
export const NOT_LISTED: readonly TemplateName[] = [
  "guest.reply",
  "guest.welcome",
  "guest.campaign_text",
  "guest.offer_texts_on",
  "auth.sign_in_code",
  "auth.reset_password",
  "team.alert",
];

/** The address of one email's page: "guest-trip-details". */
export const emailSlug = (template: TemplateName): string => template.replace(/[._]/g, "-");

/** The email at an address, or null. */
export function emailBySlug(
  slug: string,
  times: EmailTimes
): (AutomatedEmail & { to: string }) | null {
  for (const group of automatedEmails(times)) {
    const found = group.emails.find((e) => emailSlug(e.template) === slug);
    if (found) return { ...found, to: group.to };
  }
  return null;
}
