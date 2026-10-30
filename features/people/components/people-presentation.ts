import { format, parseISO } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import { TEAM_TIMEZONE } from "@/features/inquiries/components/inquiry-presentation";
import type { PersonPageVM } from "../people.types";

/**
 * "Wed, Oct 28" this year, "Fri, May 15, 2025" otherwise, in the team's zone
 * (the same on the server and in the browser).
 */
export function dayWords(at: Date | null, now: Date): string | null {
  if (!at) return null;
  const sameYear =
    formatInTimeZone(at, TEAM_TIMEZONE, "yyyy") === formatInTimeZone(now, TEAM_TIMEZONE, "yyyy");
  return formatInTimeZone(at, TEAM_TIMEZONE, sameYear ? "EEE, MMM d" : "EEE, MMM d, yyyy");
}

/** A calendar day ("2027-03-31") the same way: "Wed, Mar 31, 2027", the year only when it isn't this one. */
export function calendarDayWords(day: string, now: Date): string {
  const sameYear = day.slice(0, 4) === formatInTimeZone(now, TEAM_TIMEZONE, "yyyy");
  return format(parseISO(day), sameYear ? "EEE, MMM d" : "EEE, MMM d, yyyy");
}

/** The year of a moment in the team's zone, to decide whether a date shows its year. */
export function teamYear(at: Date): string {
  return formatInTimeZone(at, TEAM_TIMEZONE, "yyyy");
}

/** A phone number as a tel: link (digits and a leading +). */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

const CONSENT_PLACES: Record<string, string> = {
  booking_form: "on the booking form",
  contact_form: "on the contact form",
  profile: "in their account",
  account: "when they signed up",
  resend: "from an email",
};

/**
 * Where a guest agreed or unsubscribed (the consent record's source), in
 * words: "on the booking form", "by staff", "imported with Boat show",
 * "on the booking form, in the old app".
 */
export function consentPlace(source: string | null): string | null {
  if (!source) return null;
  if (source.startsWith("staff:")) return "by staff";
  if (source.startsWith("import:")) {
    const list = source.slice("import:".length).split(":")[0]?.trim();
    return list ? `imported with ${list}` : "imported";
  }
  if (source.startsWith("legacy:")) {
    const place = consentPlace(source.slice("legacy:".length));
    return place ? `${place}, in the old app` : "in the old app";
  }
  return CONSENT_PLACES[source] ?? source.replace(/_/g, " ");
}

const FIRST_CONTACTS: Record<string, string> = {
  booking: "Booked on the website",
  account: "Signed up on the website",
  inquiry: "Asked about a trip",
  staff: "Added by staff",
};

/**
 * How a guest first reached KOS (their record's source), in words: "Booked
 * on the website", "Imported with QuickBooks", "From the old app".
 */
export function firstContactWords(source: string): string {
  if (source.startsWith("import:")) {
    const list = source.slice("import:".length).trim();
    return list ? `Imported with ${list}` : "Imported";
  }
  if (source === "legacy" || source.startsWith("legacy:")) return "From the old app";
  return (
    FIRST_CONTACTS[source] ?? source.charAt(0).toUpperCase() + source.slice(1).replace(/_/g, " ")
  );
}

/** When they joined: the earliest of their guest record, their login and their broker record. */
export function joinedAt(
  person: Pick<PersonPageVM, "customer" | "account" | "broker">
): Date | null {
  const dates = [person.customer?.createdAt, person.account?.createdAt, person.broker?.createdAt];
  return dates.reduce<Date | null>(
    (first, at) => (at && (!first || at < first) ? at : first),
    null
  );
}
