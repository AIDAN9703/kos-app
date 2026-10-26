/**
 * Marketing lists (rule 14.2). The list is the customer table: a customer is
 * on it once they have a marketing record (consent given, or an unsubscribe),
 * and a list is the customers who came from one place (customer.source). A
 * campaign goes to everyone subscribed, or to one list. Pure.
 */

/** A campaign's audience meaning every subscribed customer. */
export const AUDIENCE_ALL = "ALL";

/** customer.source for an imported list: "import:QuickBooks". */
export const IMPORT_PREFIX = "import:";

/**
 * The lists customers join without an import, as the Resend segments the
 * old sync created are named ("KOS · Inquiries"). Kept as they are, so the
 * segments that already exist keep matching.
 */
const BUILT_IN_SEGMENTS: Readonly<Record<string, string>> = {
  account: "Accounts",
  booking: "Bookings",
  inquiry: "Inquiries",
  staff: "Added by staff",
};

/** What the screens call a built-in list, in the PORTALS 2.2 words: a lead, not an inquiry. */
const BUILT_IN_LABELS: Readonly<Record<string, string>> = {
  ...BUILT_IN_SEGMENTS,
  inquiry: "Leads",
};

/** An import's own name ("import:QuickBooks" → "QuickBooks"), or null for any other source. */
function importName(source: string): string | null {
  if (!source.startsWith(IMPORT_PREFIX)) return null;
  return source.slice(IMPORT_PREFIX.length).trim() || "Import";
}

/**
 * A customer source (or ALL) as the screens name it: "import:QuickBooks" →
 * "QuickBooks", "account" → "Accounts", "inquiry" → "Leads", ALL →
 * "Everyone".
 */
export function listLabel(source: string): string {
  if (source === AUDIENCE_ALL) return "Everyone";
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

export const MAX_LIST_NAME = 60;
export const MAX_CONSENT_HOW = 200;
export const MAX_CONSENT_WHEN = 60;

/** Names an import can't take: they would share a built-in list's segment, or its name on screen. */
const RESERVED_LIST_NAMES = new Set(
  ["ALL", "Everyone", ...Object.values(BUILT_IN_SEGMENTS), ...Object.values(BUILT_IN_LABELS)].map((n) =>
    n.toLowerCase()
  )
);

/** An import's list name, trimmed and checked, or why it can't be used. */
export function checkImportListName(
  raw: string
): { ok: true; name: string } | { ok: false; message: string } {
  const name = raw.replace(/\s+/g, " ").trim();
  if (!name) return { ok: false, message: "Give the list a name." };
  if (name.length > MAX_LIST_NAME) {
    return { ok: false, message: `List names can be at most ${MAX_LIST_NAME} characters.` };
  }
  if (RESERVED_LIST_NAMES.has(name.toLowerCase())) {
    return { ok: false, message: `"${name}" is already a list KOS keeps. Pick another name.` };
  }
  return { ok: true, name };
}

/** customer.source for a list imported under this (checked) name. */
export function importSource(listName: string): string {
  return `${IMPORT_PREFIX}${listName}`;
}

/**
 * How and when an imported contact agreed, as the consent record keeps it
 * (rule 14.2): the list it came in on, then what the team said.
 * "import:Boat show: Signed up at our booth (agreed Mar 2026)". The record's
 * time stays the import's, so an unsubscribe before the import still counts
 * as older; the stated time lives here.
 */
export function importConsentSource(listName: string, how: string, when: string): string {
  const clean = (v: string) => v.replace(/\s+/g, " ").trim();
  return `${importSource(listName)}: ${clean(how)} (agreed ${clean(when)})`.slice(0, 400);
}

/** How staff unsubscribed someone who asked them to (rule 14.2's "how"). */
export function staffConsentSource(userId: string): string {
  return `staff:${userId}`;
}

export type MarketingStatus = "SUBSCRIBED" | "UNSUBSCRIBED" | "NONE";

/**
 * Subscribed when consent is newer than any unsubscribe: the same rule as
 * hasMarketingConsent in features/customers, and SUBSCRIBED in the reads.
 */
export function marketingStatus(c: {
  marketingConsentAt: Date | null;
  marketingUnsubscribedAt: Date | null;
}): MarketingStatus {
  if (
    c.marketingConsentAt !== null &&
    (c.marketingUnsubscribedAt === null || c.marketingUnsubscribedAt < c.marketingConsentAt)
  ) {
    return "SUBSCRIBED";
  }
  return c.marketingUnsubscribedAt !== null ? "UNSUBSCRIBED" : "NONE";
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
  const local = email.split("@")[0]?.toLowerCase() ?? "";
  if (!clean || clean.toLowerCase() === local || clean.toLowerCase() === "guest") {
    return { firstName: null, lastName: null };
  }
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
