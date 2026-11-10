import type { OwnerRecipients } from "@/features/owner-accounts/domain/ask-recipients";
import type { OutgoingMessage } from "@/features/messaging/send";
import type { TemplateData } from "@/features/messaging/templates";
import type { OwnerCharterNote, OwnerCharterTemplate } from "@/features/messaging/templates/owner";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import { textWhen } from "./domain/owner-ask";
import type { OwnerAskFacts } from "./queries/owner-asks.reads";
import { formatBoatWhen } from "./trip-presentation";

/**
 * An owner's messages about one charter, built once for the use case that
 * queues them and the job that sends them later (a text held to 8 AM, the
 * reminder): one email per recipient, and the text to the contact phone when
 * it may go. Keys follow section 7: `<key>:to:<address>`.
 */

/**
 * The charter as this recipient reads it: the guest and their price for
 * everyone the owner's mail goes to (A2), the pay only where seesPay (4.3).
 */
export function ownerCharterNote(
  f: OwnerAskFacts,
  o: { name: string | null; seesPay: boolean; url: string }
): OwnerCharterNote {
  return {
    ownerName: o.name,
    tripRef: formatTripRef(f.tripNumber),
    boatName: f.boatName,
    localWhen: formatBoatWhen(f.startsAt, f.endsAt, f.timezone, { zone: true }),
    shortWhen: textWhen(f.startsAt, f.endsAt, f.timezone),
    guestCount: f.guestCount,
    occasion: f.occasion?.trim() || null,
    place: f.pickupLocation?.trim() || f.dockInfo?.trim() || null,
    guest: {
      name: f.guestName,
      email: f.guestEmail,
      phone: f.guestPhone ? formatPhoneNumberForDisplay(f.guestPhone) : null,
    },
    guestPriceCents: f.guestPriceCents,
    payCents: o.seesPay ? f.ownerPayCents : null,
    url: o.url,
  };
}

export function ownerMessages<T extends OwnerCharterTemplate>(i: {
  facts: OwnerAskFacts;
  recipients: OwnerRecipients;
  template: T;
  dedupeKey: string;
  url: string;
  data: (charter: OwnerCharterNote) => TemplateData[T];
  email?: boolean;
  text: boolean;
}): OutgoingMessage<T>[] {
  const links = { tripId: i.facts.tripId, ownerAccountId: i.facts.ownerAccountId };
  const out: OutgoingMessage<T>[] = [];
  if (i.email ?? true) {
    for (const r of i.recipients.emails) {
      out.push({
        dedupeKey: `${i.dedupeKey}:to:${r.address}`,
        channel: "EMAIL",
        template: i.template,
        data: i.data(ownerCharterNote(i.facts, { name: r.name, seesPay: r.seesPay, url: i.url })),
        to: { address: r.address, name: r.name },
        audience: "owner",
        links,
      });
    }
  }
  const phone = i.recipients.textTo;
  if (i.text && phone) {
    out.push({
      dedupeKey: `${i.dedupeKey}:to:${phone}`,
      channel: "SMS",
      template: i.template,
      data: i.data(
        ownerCharterNote(i.facts, { name: null, seesPay: i.recipients.textSeesPay, url: i.url })
      ),
      to: { address: phone, name: null },
      audience: "owner",
      links,
      requireConsent: "sms",
    });
  }
  return out;
}

/** The dedupe keys of owner confirmation's messages: each ask sends its own (owner_asked_at). */
export const ownerKeys = {
  ask: (tripBoatId: string, askedAt: Date) => `owner_ask:${tripBoatId}:${askedAt.toISOString()}`,
  reminder: (tripBoatId: string, askedAt: Date) =>
    `owner_reminder:${tripBoatId}:${askedAt.toISOString()}`,
  /** Told when a guest pays; once per booking (a reschedule tells with trip_changed). */
  newBooking: (tripBoatId: string, ownerAccountId: string) =>
    `owner_new_booking:${tripBoatId}:${ownerAccountId}`,
  changed: (tripBoatId: string, at: Date) => `owner_trip_changed:${tripBoatId}:${at.toISOString()}`,
  cancelled: (tripBoatId: string, ownerAccountId: string) =>
    `owner_trip_cancelled:${tripBoatId}:${ownerAccountId}`,
  recorded: (tripBoatId: string, at: Date) => `owner_answer_recorded:${tripBoatId}:${at.toISOString()}`,
  released: (tripBoatId: string, askedAt: Date) =>
    `owner_date_released:${tripBoatId}:${askedAt.toISOString()}`,
  /** The team's rows: once per ask. */
  noAnswer: (tripBoatId: string, askedAt: Date) =>
    `team:owner_no_answer:${tripBoatId}:${askedAt.toISOString()}`,
  shortNotice: (tripBoatId: string, askedAt: Date) =>
    `team:owner_short_notice:${tripBoatId}:${askedAt.toISOString()}`,
  call: (tripBoatId: string, startsAt: Date) => `team:owner_call:${tripBoatId}:${startsAt.toISOString()}`,
  declined: (tripBoatId: string, at: Date) => `team:owner_declined:${tripBoatId}:${at.toISOString()}`,
  dateTaken: (tripBoatId: string, at: Date) => `team:owner_date_taken:${tripBoatId}:${at.toISOString()}`,
  yesNoQuote: (tripBoatId: string, at: Date) => `team:owner_yes_no_quote:${tripBoatId}:${at.toISOString()}`,
} as const;
