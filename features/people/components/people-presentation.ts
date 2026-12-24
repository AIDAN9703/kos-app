import type { ListedPerson } from "@/features/customers/domain/same-person";
import type { WhyNotMailed } from "@/features/marketing/domain/mailable";
import type { WhyNotTexted } from "@/features/marketing/domain/textable";
import type { PersonCustomer, PersonPageVM } from "../people.types";
import { TEAM_TIMEZONE } from "@/shared/domain/local-time";
import { dayWords as zoneDayWords } from "@/shared/domain/when-words";

/**
 * "Wed, Oct 28" this year, "Fri, May 15, 2025" otherwise, in the team's zone
 * (the same on the server and in the browser). A calendar day ("2027-03-31")
 * reads the same way with localDayWords.
 */
export function dayWords(at: Date | null, now: Date): string | null {
  return at ? zoneDayWords(at, TEAM_TIMEZONE, now) : null;
}

/** A phone number as a tel: link (digits and a leading +). */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

const CONSENT_PLACES: Record<string, string> = {
  booking_form: "on the booking form",
  contact_form: "on the contact form",
  profile: "in their account",
  "profile settings": "in their profile",
  "news form": "with the news page's form",
  news: "with the news page's form",
  added: "by staff",
  account: "when they signed up",
  resend: "from an email",
  "website:home": "on the home page's form",
  "website:term_charter": "on the term charter form",
  "website:boat_page": "on a boat's page",
  "texted KOS": "by texting KOS",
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

const brokersClientWords = (broker: PersonCustomer["broker"]) =>
  `Not sent: they're ${broker ? `${broker.name}'s` : "a broker's"} client`;

/** Why no marketing email goes to them, for everyone but someone who unsubscribed. */
const NOT_MAILED: Record<Exclude<WhyNotMailed, "UNSUBSCRIBED" | "BROKERS_CLIENT">, string> = {
  NO_EMAIL: "Not sent: no email address on file",
  NOT_A_TEST_ADDRESS: "Not sent: only test addresses get it here",
  BOOKING_SITE_ADDRESS: "Not sent: their address is a booking site's",
  DEACTIVATED: "Not sent: their login is deactivated",
  WORKS_WITH_KOS: "Not sent: they work with KOS. They can switch it on in their profile.",
};

/**
 * The person page's Marketing email row (rule 14.2). It's on for everyone who
 * gave KOS their email, so it says when and where they agreed only if they
 * did; when none goes to them, why.
 */
export function marketingEmailWords(
  c: Pick<
    PersonCustomer,
    | "marketingWhyNot"
    | "marketingConsentAt"
    | "marketingConsentSource"
    | "marketingUnsubscribedAt"
    | "broker"
  >,
  now: Date
): string {
  switch (c.marketingWhyNot) {
    case null: {
      if (!c.marketingConsentAt) return "Subscribed";
      return since(c.marketingConsentAt, c.marketingConsentSource, now);
    }
    case "UNSUBSCRIBED":
      return `Unsubscribed ${dayWords(c.marketingUnsubscribedAt, now) ?? ""}`.trim();
    case "BROKERS_CLIENT":
      return brokersClientWords(c.broker);
    default:
      return NOT_MAILED[c.marketingWhyNot];
  }
}

/** Why no marketing SMS goes to someone who said yes to it, and hasn't replied STOP. */
const NOT_TEXTED: Record<Exclude<WhyNotTexted, "NO_CONSENT" | "BROKERS_CLIENT">, string> = {
  NUMBER_CHANGED: "Not sent: they signed up with a different phone number",
  NOT_A_US_NUMBER: "Not sent: marketing SMS only goes to US numbers",
  OPTED_OUT: "Not sent: this phone number replied STOP",
  DEACTIVATED: "Not sent: their login is deactivated",
};

const since = (at: Date, source: string | null, now: Date) => {
  const place = consentPlace(source);
  return `Subscribed since ${dayWords(at, now)}${place ? `, ${place}` : ""}`;
};

/** The person page's Marketing SMS row (rule 14.9): off until they say yes, and a STOP reply ends it. */
export function marketingSmsWords(
  c: Pick<
    PersonCustomer,
    | "marketingSmsWhyNot"
    | "marketingSmsConsentAt"
    | "marketingSmsConsentSource"
    | "smsOptedOutAt"
    | "broker"
  >,
  now: Date
): string {
  if (c.smsOptedOutAt) return `Replied STOP on ${dayWords(c.smsOptedOutAt, now)}`;
  if (!c.marketingSmsConsentAt || c.marketingSmsWhyNot === "NO_CONSENT") return "Not subscribed";
  if (c.marketingSmsWhyNot === null) {
    return since(c.marketingSmsConsentAt, c.marketingSmsConsentSource, now);
  }
  return c.marketingSmsWhyNot === "BROKERS_CLIENT"
    ? brokersClientWords(c.broker)
    : NOT_TEXTED[c.marketingSmsWhyNot];
}

/** The person page's Trip SMS row (rule 14.1): off until they agree, and a STOP reply ends it. */
export function tripSmsWords(
  c: Pick<PersonCustomer, "smsConsentAt" | "smsConsentSource" | "smsOptedOutAt">,
  now: Date
): string {
  if (c.smsOptedOutAt) return `Replied STOP on ${dayWords(c.smsOptedOutAt, now)}`;
  if (!c.smsConsentAt) return "Not agreed";
  const place = consentPlace(c.smsConsentSource);
  return `Agreed ${dayWords(c.smsConsentAt, now)}${place ? `, ${place}` : ""}`;
}

/**
 * What staff are asked when the email they typed for a guest is someone's on
 * the mailing list: who that is, and what a yes does.
 */
export function samePersonWords(guest: string, listed: ListedPerson): string {
  const out = listed.unsubscribed;
  return `${listed.name}${out ? " (unsubscribed)" : ""} is on the mailing list with ${listed.email}. If that's ${guest}, KOS keeps one record of them${out ? ", still unsubscribed" : ""}. You can't undo this.`;
}

const FIRST_CONTACTS: Record<string, string> = {
  booking: "Booked on the website",
  account: "Signed up on the website",
  inquiry: "Asked about a trip",
  staff: "Added by staff",
  news: "Joined the mailing list on the website",
  added: "Added to the mailing list by staff",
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
