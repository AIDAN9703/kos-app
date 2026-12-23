/**
 * Who gets marketing email (rule 14.2), written once. Marketing email is on
 * for everyone who gives KOS Yachts their email, so no yes needs to be on
 * record; what's here is who is left out, and why. The list, the counts, the
 * sync and the sender ask the same rule in SQL: whyNotMailedSql
 * (queries/mailable-sql.ts). Change both together: mailable-sql.test.ts and
 * test/db/marketing-rule.test.ts run the same cases through each. Texts have
 * their own agreement (rule 14.1) and aren't covered. Pure.
 */

import { isRelayAddress, normalizeEmail } from "@/shared/domain/contact";
import { PORTAL_ROLES, type Role } from "@/shared/lib/auth/permissions";
import { isPlaceholderEmail } from "@/shared/lib/utils/people-display";

/* ── The address ────────────────────────────────────────────────────── */

/** The only addresses marketing reaches off the live site. */
export const TEST_ADDRESS_DOMAIN = "@resend.dev";

/** A stand-in login address, for someone with none of their own (isPlaceholderEmail). Never written to. */
export const STAND_IN_ADDRESS_DOMAIN = "@kos.placeholder";

/** Something@somewhere.tld. Plain enough that Postgres reads it the same way. */
export const EMAIL_SHAPE_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * The addresses Airbnb, Vrbo, Booking.com and sites like them give a guest in
 * place of their own (x@guest.airbnb.com): always on a subdomain, and gone
 * when the stay is over. The Boatsetter and GetMyBoat ones are
 * isRelayAddress's. The sites' own staff (x@airbnb.com) are people like any
 * other. Tested against the lowercased address, by Postgres too.
 */
export const BOOKING_SITE_ADDRESS_PATTERN =
  /@([a-z0-9-]+\.)+(airbnb|vrbo|homeaway|abritel|booking|expediapartnercentral|tripadvisor|viator)(\.[a-z]{2,}){1,2}$/;

/** An address a booking site made up to relay messages: it doesn't reach the person once the site is done. */
export function isBookingSiteAddress(email: string): boolean {
  return isRelayAddress(email) || BOOKING_SITE_ADDRESS_PATTERN.test(email.trim().toLowerCase());
}

/** An address a person could have: the right shape, and not a stand-in. */
function isUsableEmail(email: string | null): email is string {
  return email !== null && EMAIL_SHAPE_PATTERN.test(email) && !isPlaceholderEmail(email);
}

/** A person's own address, which marketing may write to: usable, and not a booking site's. */
export function isRealEmail(raw: string | null | undefined): boolean {
  const email = normalizeEmail(raw);
  return isUsableEmail(email) && !isBookingSiteAddress(email);
}

/* ── What they said ─────────────────────────────────────────────────── */

export interface MarketingAnswer {
  /** The last yes on record, if any. Nobody needs one: it only counts against an older unsubscribe. */
  marketingConsentAt: Date | null;
  marketingUnsubscribedAt: Date | null;
}

/** They unsubscribed, and haven't said yes again since. */
export function hasUnsubscribed(c: MarketingAnswer): boolean {
  return (
    c.marketingUnsubscribedAt !== null &&
    !(c.marketingConsentAt !== null && c.marketingUnsubscribedAt < c.marketingConsentAt)
  );
}

/** customer.marketing_consent_source when they switched News on in their profile, signed in. */
export const PROFILE_CONSENT_SOURCE = "profile settings";

/** customer.marketing_consent_source when their address was typed into the news page's form. */
export const NEWS_FORM_CONSENT_SOURCE = "news form";

/**
 * A yes that is surely the person's own act: the News switch, which they turn
 * on signed in. Only that lifts an unsubscribe (recordConsent). The news form
 * takes any address from anyone, so it never does; nor do an import, a
 * booking, a lead form, staff, or what the old site wrote ("legacy:…").
 */
export function isOwnYes(source: string | null): boolean {
  return source === PROFILE_CONSENT_SOURCE;
}

/* ── People who work with KOS ───────────────────────────────────────── */

/** The roles of people who work with KOS: every staff level, brokers, captains and crew. Owners are members of an owner account, not a role. */
export const WORKING_ROLES: readonly Role[] = [...PORTAL_ROLES, "broker", "captain", "crew"];

/**
 * Staff, captain, crew, owner or broker, from their login's roles and whether
 * they belong to an owner. worksWithKosSql asks the same, and also knows an
 * owner or a broker KOS has on record who has no login.
 */
export function worksWithKos(login: { roles: readonly Role[]; isOwner: boolean }): boolean {
  return login.isOwner || login.roles.some((role) => WORKING_ROLES.includes(role));
}

/* ── The rule ───────────────────────────────────────────────────────── */

export interface MailableFacts extends MarketingAnswer {
  /** As customer.email keeps it: lowercased. */
  email: string | null;
  marketingConsentSource: string | null;
  /** The outside broker whose client this is (customer.broker_id); null for KOS's own. */
  brokerId: string | null;
  /** Their login, or the login with their address, is deactivated. */
  deactivated: boolean;
  /** Staff, captain, crew, an owner or a broker (worksWithKos). */
  worksWithKos: boolean;
}

/** Why someone gets no marketing email, first reason first. The SQL returns the same words. */
export const WHY_NOT_MAILED = [
  /** No address, or a stand-in for one. */
  "NO_EMAIL",
  /** Off the live site only test addresses get marketing. */
  "NOT_A_TEST_ADDRESS",
  /** They asked to stop. */
  "UNSUBSCRIBED",
  /** An address Boatsetter, GetMyBoat, Airbnb or the like gave them. */
  "BOOKING_SITE_ADDRESS",
  /** An outside broker's own client: KOS doesn't market to them. */
  "BROKERS_CLIENT",
  /** Their login is turned off. */
  "DEACTIVATED",
  /** Staff, captain, crew, an owner or a broker who hasn't switched News on in their profile. */
  "WORKS_WITH_KOS",
] as const;
export type WhyNotMailed = (typeof WHY_NOT_MAILED)[number];

/**
 * Why this person gets no marketing email, or null when they do.
 * `testAddressesOnly`: this isn't the live site (marketingIsProduction).
 */
export function whyNotMailed(
  p: MailableFacts,
  o: { testAddressesOnly?: boolean } = {}
): WhyNotMailed | null {
  if (!isUsableEmail(p.email)) return "NO_EMAIL";
  if (o.testAddressesOnly && !p.email.endsWith(TEST_ADDRESS_DOMAIN)) return "NOT_A_TEST_ADDRESS";
  if (hasUnsubscribed(p)) return "UNSUBSCRIBED";
  if (isBookingSiteAddress(p.email)) return "BOOKING_SITE_ADDRESS";
  if (p.brokerId !== null) return "BROKERS_CLIENT";
  if (p.deactivated) return "DEACTIVATED";
  // Not unsubscribed, so a yes from their profile still stands.
  if (p.worksWithKos && p.marketingConsentSource !== PROFILE_CONSENT_SOURCE) {
    return "WORKS_WITH_KOS";
  }
  return null;
}

export function isMailable(p: MailableFacts, o: { testAddressesOnly?: boolean } = {}): boolean {
  return whyNotMailed(p, o) === null;
}

/* ── What Resend still has to hear ──────────────────────────────────── */

/**
 * What the sync does in Resend about someone:
 * - SUBSCRIBE: they get marketing email. Resend has them, on their lists.
 * - UNSUBSCRIBE: they asked to stop. Resend marks them unsubscribed.
 * - TAKE_OUT: Resend has them, but the rule now leaves them out. They come
 *   off its lists, since a campaign goes to a whole list; they are never
 *   marked unsubscribed, because they didn't ask.
 */
export type ResendAction = "SUBSCRIBE" | "UNSUBSCRIBE" | "TAKE_OUT";

export interface ResendFacts extends MailableFacts {
  resendContactId: string | null;
  /** Null: a change to them waits for the sync. */
  resendSyncedAt: Date | null;
}

/**
 * What Resend still has to be told about someone, or null for nothing. In
 * SQL: resendActionSql. A login's roles aren't on the customer row, so
 * someone Resend has whom the rule leaves out always waits, whenever they
 * were last synced: taking them out clears their contact id, and with it the
 * wait. Someone whose email was cleared is still in Resend under the old
 * one: unsubscribed there if they had asked to stop, else taken out. Off the
 * live site an id with no address may be a real person's, so it's left alone.
 */
export function resendAction(
  p: ResendFacts,
  o: { testAddressesOnly?: boolean } = {}
): ResendAction | null {
  const why = whyNotMailed(p, o);
  const waits = p.resendSyncedAt === null;
  if (why === null) return waits ? "SUBSCRIBE" : null;
  if (why === "UNSUBSCRIBED") return waits ? "UNSUBSCRIBE" : null;
  if (p.resendContactId === null || why === "NOT_A_TEST_ADDRESS") return null;
  if (o.testAddressesOnly && why === "NO_EMAIL") return null;
  if (!hasUnsubscribed(p)) return "TAKE_OUT";
  return waits ? "UNSUBSCRIBE" : null;
}

/* ── The profile's News switch ──────────────────────────────────────── */

/**
 * Whether the profile's News switch shows on. For a guest it is on until they
 * turn it off, as the rule has it. Someone who works with KOS sees it off
 * until they switched it on themselves. A broker's client has no switch.
 */
export function newsSwitchIsOn(
  p: MarketingAnswer & { marketingConsentSource: string | null; worksWithKos: boolean }
): boolean {
  if (hasUnsubscribed(p)) return false;
  return !p.worksWithKos || p.marketingConsentSource === PROFILE_CONSENT_SOURCE;
}
