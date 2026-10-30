import { format, parseISO } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import { TEAM_TIMEZONE } from "@/features/inquiries/components/inquiry-presentation";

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
