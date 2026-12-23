/**
 * Marketing lists (rule 14.2). The mailing list is the customer table: who is
 * on it is the rule in mailable.ts, and a list is the customers who came from
 * one place (customer.source). A campaign goes to everyone the rule allows,
 * or to one list. Pure.
 */

import {
  ADDED_SOURCE,
  IMPORT_SOURCE_PREFIX,
  NEWS_SOURCE,
} from "@/features/customers/domain/list-only";
import { isStandInName } from "@/shared/domain/contact";

/** A campaign's audience meaning every subscribed customer. */
export const AUDIENCE_ALL = "ALL";

/**
 * The lists customers join without an import, as their Resend segments are
 * named ("KOS · Inquiries"). The old sync created the first four: kept as
 * they are, so the segments that already exist keep matching.
 */
const BUILT_IN_SEGMENTS: Readonly<Record<string, string>> = {
  account: "Accounts",
  booking: "Bookings",
  inquiry: "Inquiries",
  staff: "Added by staff",
  [NEWS_SOURCE]: "News page",
  [ADDED_SOURCE]: "Added by hand",
};

/**
 * What the screens call a built-in list, in the PORTALS 2.2 words: a lead,
 * not an inquiry, and customers staff typed in told apart from contacts put
 * straight on the list. The website's forms ("website:home") have a name here only:
 * their segments keep the source, as the sync has been naming them.
 */
const BUILT_IN_LABELS: Readonly<Record<string, string>> = {
  ...BUILT_IN_SEGMENTS,
  inquiry: "Leads",
  staff: "Customers added by staff",
  [ADDED_SOURCE]: "Added manually",
  "website:home": "Home page form",
  "website:contact": "Contact form",
  "website:term_charter": "Term charter form",
  "website:boat_page": "Boat page form",
};

/** What the screens call AUDIENCE_ALL. */
const ALL_LABEL = "All subscribers";

/** An import's own name ("import:QuickBooks" → "QuickBooks"), or null for any other source. */
function importName(source: string): string | null {
  if (!source.startsWith(IMPORT_SOURCE_PREFIX)) return null;
  return source.slice(IMPORT_SOURCE_PREFIX.length).trim() || "Import";
}

/**
 * A customer source (or ALL) as the screens name it: "import:QuickBooks" →
 * "QuickBooks", "account" → "Accounts", "inquiry" → "Leads", ALL → "All
 * subscribers".
 */
export function listLabel(source: string): string {
  if (source === AUDIENCE_ALL) return ALL_LABEL;
  return importName(source) ?? BUILT_IN_LABELS[source] ?? source;
}

/**
 * The Resend segment for an audience: "KOS · QuickBooks", "KOS · Inquiries"
 * (the old sync's names, kept). Contacts are shared across the whole Resend
 * team, so anything but production uses its own "[test]" segments. ("[dev]"
 * segments hold real addresses from an early sync: never reused.)
 */
export function segmentName(audience: string, production: boolean): string {
  const list =
    audience === AUDIENCE_ALL
      ? "Everyone"
      : (importName(audience) ?? BUILT_IN_SEGMENTS[audience] ?? audience);
  const name = `KOS · ${list}`;
  return production ? name : `[test] ${name}`;
}

/**
 * One of this deployment's own segments, whichever list it is: the ones a
 * campaign from here can go to.
 */
export function isOurSegment(name: string, production: boolean): boolean {
  return name.startsWith(production ? "KOS · " : "[test] KOS · ");
}

const MAX_LIST_NAME = 60;

/** Names an import can't take: they would share a built-in list's segment, or its name on screen. */
const RESERVED_LIST_NAMES = new Set(
  [
    "ALL",
    "Everyone",
    ALL_LABEL,
    ...Object.values(BUILT_IN_SEGMENTS),
    ...Object.values(BUILT_IN_LABELS),
  ].map((n) => n.toLowerCase())
);

/** An import's list name, trimmed and checked, or why it can't be used. */
export function checkImportListName(
  raw: string
): { ok: true; name: string } | { ok: false; message: string } {
  const name = raw.replace(/\s+/g, " ").trim();
  if (!name) return { ok: false, message: "Enter a list name." };
  if (name.length > MAX_LIST_NAME) {
    return { ok: false, message: `Use ${MAX_LIST_NAME} characters or fewer for the list name.` };
  }
  if (RESERVED_LIST_NAMES.has(name.toLowerCase())) {
    return { ok: false, message: `"${name}" is a built-in list. Enter a different name.` };
  }
  return { ok: true, name };
}

/** customer.source for a list imported under this (checked) name. */
export function importSource(listName: string): string {
  return `${IMPORT_SOURCE_PREFIX}${listName}`;
}

/** How staff unsubscribed someone who asked them to (rule 14.2's "how"). */
export function staffConsentSource(userId: string): string {
  return `staff:${userId}`;
}

/**
 * The first and last name Resend greets with ({{{contact.first_name|there}}}).
 * None when the customer's name is only a stand-in (the email's local part or
 * "Guest"), so the email says "Hi there" rather than "Hi jsmith88".
 */
export function resendNameParts(
  name: string,
  email: string
): { firstName: string | null; lastName: string | null } {
  const clean = name.replace(/\s+/g, " ").trim();
  if (isStandInName(clean, email)) return { firstName: null, lastName: null };
  const [first, ...rest] = clean.split(" ");
  return { firstName: first.slice(0, 80), lastName: rest.join(" ").slice(0, 80) || null };
}

/** An imported contact's name as the customer keeps it: first and last, else the email's local part. */
export function importedName(c: {
  email: string;
  firstName: string | null;
  lastName: string | null;
}): string {
  const name = [c.firstName, c.lastName]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ");
  return name || c.email.split("@")[0] || "Guest";
}

/** "jo…@gmail.com": enough for the team to find a contact in a log, not the whole address. */
export function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at <= 0) return "…";
  return `${email.slice(0, Math.min(2, at))}…${email.slice(at)}`;
}
