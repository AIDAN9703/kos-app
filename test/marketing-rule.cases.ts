import {
  worksWithKos,
  type MailableFacts,
  type WhyNotMailed,
} from "@/features/marketing/domain/mailable";
import { parseRoles } from "@/shared/lib/auth/permissions";

/**
 * Who gets marketing email, case by case. The same people go through the
 * function (whyNotMailed) and the SQL (whyNotMailedSql), which must give the
 * same answer: on SQLite in the unit run (features/marketing/queries/
 * mailable-sql.test.ts) and on Postgres in test/db/marketing-rule.test.ts.
 */
export interface RuleCase {
  name: string;
  /** "{tag}" is replaced, so the addresses stay unique on a shared database. */
  email: string | null;
  consent?: { at: string; source: string };
  unsubscribedAt?: string;
  /** customer.broker_id is set. */
  brokersClient?: true;
  /** Their login: linked to the customer, or only sharing the address. */
  login?: {
    by: "link" | "address";
    /** user.role, comma-separated. */
    roles?: string;
    banned?: true;
    /** A member of an owner, or of KOS fleet (the house account). */
    owns?: "OWNER" | "MANAGER" | "HOUSE";
  };
  /** A broker record: on their linked login, or with no login and their address. */
  brokerRecord?: { by: "link" | "address"; retired?: true };
  /** An owner KOS has on record has this address, with no login. */
  ownerContact?: true;
  /** On the live site. */
  whyNot: WhyNotMailed | null;
}

const JAN = "2026-01-10T12:00:00.000Z";
const MAR = "2026-03-10T12:00:00.000Z";
const JUN = "2026-06-10T12:00:00.000Z";
const PROFILE = "profile settings";

export const RULE_CASES: readonly RuleCase[] = [
  // Everyone who gave their email.
  { name: "a guest with nothing on record", email: "robin{tag}@example.com", whyNot: null },
  {
    name: "a guest with an old yes",
    email: "dana{tag}@example.com",
    consent: { at: JAN, source: "legacy:QuickBooks" },
    whyNot: null,
  },
  {
    name: "a guest with a login",
    email: "sam{tag}@example.com",
    login: { by: "link", roles: "customer" },
    whyNot: null,
  },
  { name: "a test address", email: "robin{tag}@resend.dev", whyNot: null },

  // The address.
  { name: "nobody to write to", email: null, whyNot: "NO_EMAIL" },
  {
    name: "unsubscribed, then their address was cleared",
    email: null,
    unsubscribedAt: MAR,
    whyNot: "NO_EMAIL",
  },
  { name: "not an address", email: "robin{tag}", whyNot: "NO_EMAIL" },
  { name: "an address with no ending", email: "robin{tag}@example", whyNot: "NO_EMAIL" },
  { name: "an address with a space", email: "robin {tag}@example.com", whyNot: "NO_EMAIL" },
  { name: "a stand-in address", email: "sam{tag}.captain@kos.placeholder", whyNot: "NO_EMAIL" },
  {
    name: "a Boatsetter address",
    email: "robin{tag}@messages.boatsetter.com",
    whyNot: "BOOKING_SITE_ADDRESS",
  },
  {
    name: "a GetMyBoat address",
    email: "dana{tag}@getmyboat.com",
    whyNot: "BOOKING_SITE_ADDRESS",
  },
  {
    name: "a reply address",
    email: "robin{tag}@reply.example.com",
    whyNot: "BOOKING_SITE_ADDRESS",
  },
  {
    name: "an Airbnb guest address",
    email: "robin-{tag}@guest.airbnb.com",
    whyNot: "BOOKING_SITE_ADDRESS",
  },
  {
    name: "a Vrbo address",
    email: "{tag}dana@messages.vrbo.com",
    whyNot: "BOOKING_SITE_ADDRESS",
  },
  {
    name: "a Booking.com guest address",
    email: "sam.{tag}@guest.booking.com",
    whyNot: "BOOKING_SITE_ADDRESS",
  },
  { name: "someone who works at Airbnb", email: "sam{tag}@airbnb.com", whyNot: null },
  { name: "a name like a booking site's", email: "sam{tag}@shop.mybooking.com", whyNot: null },

  // An unsubscribe.
  {
    name: "unsubscribed, never said yes",
    email: "out1{tag}@example.com",
    unsubscribedAt: MAR,
    whyNot: "UNSUBSCRIBED",
  },
  {
    name: "unsubscribed after saying yes",
    email: "out2{tag}@example.com",
    consent: { at: JAN, source: PROFILE },
    unsubscribedAt: MAR,
    whyNot: "UNSUBSCRIBED",
  },
  {
    name: "unsubscribed at the very moment of the yes",
    email: "out3{tag}@example.com",
    consent: { at: MAR, source: "news form" },
    unsubscribedAt: MAR,
    whyNot: "UNSUBSCRIBED",
  },
  {
    name: "said yes again after unsubscribing",
    email: "back{tag}@example.com",
    consent: { at: JUN, source: "news form" },
    unsubscribedAt: MAR,
    whyNot: null,
  },
  {
    name: "an unsubscribed test address",
    email: "out{tag}@resend.dev",
    unsubscribedAt: MAR,
    whyNot: "UNSUBSCRIBED",
  },
  {
    name: "an unsubscribed captain",
    email: "out4{tag}@example.com",
    login: { by: "link", roles: "captain" },
    consent: { at: JAN, source: PROFILE },
    unsubscribedAt: MAR,
    whyNot: "UNSUBSCRIBED",
  },

  // Brokers' clients and deactivated logins, whatever they said.
  {
    name: "a broker's own client",
    email: "client1{tag}@example.com",
    brokersClient: true,
    whyNot: "BROKERS_CLIENT",
  },
  {
    name: "a broker's own client who switched News on",
    email: "client2{tag}@example.com",
    brokersClient: true,
    login: { by: "link", roles: "customer" },
    consent: { at: JAN, source: PROFILE },
    whyNot: "BROKERS_CLIENT",
  },
  {
    name: "a deactivated login",
    email: "off1{tag}@example.com",
    login: { by: "link", roles: "customer", banned: true },
    whyNot: "DEACTIVATED",
  },
  {
    name: "a deactivated login they were never linked to",
    email: "off2{tag}@example.com",
    login: { by: "address", roles: "customer", banned: true },
    whyNot: "DEACTIVATED",
  },
  {
    name: "a deactivated captain who had News on",
    email: "off3{tag}@example.com",
    login: { by: "link", roles: "captain", banned: true },
    consent: { at: JAN, source: PROFILE },
    whyNot: "DEACTIVATED",
  },

  // People who work with KOS.
  ...["admin", "superadmin", "ops", "finance", "marketing", "captain", "crew", "broker"].map(
    (role): RuleCase => ({
      name: `a login with the ${role} role`,
      email: `${role}{tag}@example.com`,
      login: { by: "link", roles: role },
      whyNot: "WORKS_WITH_KOS",
    })
  ),
  {
    name: "a captain among other roles",
    email: "both{tag}@example.com",
    login: { by: "link", roles: "customer,captain" },
    whyNot: "WORKS_WITH_KOS",
  },
  {
    name: "a captain whose login was never linked",
    email: "imported{tag}@example.com",
    login: { by: "address", roles: "captain" },
    whyNot: "WORKS_WITH_KOS",
  },
  {
    name: "an owner",
    email: "owner1{tag}@example.com",
    login: { by: "link", roles: "customer", owns: "OWNER" },
    whyNot: "WORKS_WITH_KOS",
  },
  {
    name: "an owner's manager",
    email: "owner2{tag}@example.com",
    login: { by: "link", roles: "customer", owns: "MANAGER" },
    whyNot: "WORKS_WITH_KOS",
  },
  {
    name: "someone in KOS fleet only",
    email: "house{tag}@example.com",
    login: { by: "link", roles: "customer", owns: "HOUSE" },
    whyNot: null,
  },
  {
    name: "an owner on record with no login",
    email: "owner3{tag}@example.com",
    ownerContact: true,
    whyNot: "WORKS_WITH_KOS",
  },
  {
    name: "a broker on record with no login",
    email: "broker1{tag}@example.com",
    brokerRecord: { by: "address" },
    whyNot: "WORKS_WITH_KOS",
  },
  {
    name: "a broker on record whose login has no broker role",
    email: "broker2{tag}@example.com",
    login: { by: "link", roles: "customer" },
    brokerRecord: { by: "link" },
    whyNot: "WORKS_WITH_KOS",
  },
  {
    name: "a retired broker",
    email: "broker3{tag}@example.com",
    brokerRecord: { by: "address", retired: true },
    whyNot: null,
  },

  // Unless they switched News on themselves, in their profile.
  {
    name: "a captain who switched News on",
    email: "on1{tag}@example.com",
    login: { by: "link", roles: "captain" },
    consent: { at: JAN, source: PROFILE },
    whyNot: null,
  },
  {
    name: "an owner who switched News on again after unsubscribing",
    email: "on2{tag}@example.com",
    login: { by: "link", roles: "customer", owns: "OWNER" },
    consent: { at: JUN, source: PROFILE },
    unsubscribedAt: MAR,
    whyNot: null,
  },
  {
    name: "a captain the old site had as agreed",
    email: "old1{tag}@example.com",
    login: { by: "link", roles: "captain" },
    consent: { at: JAN, source: "legacy:Crew" },
    whyNot: "WORKS_WITH_KOS",
  },
  {
    name: "an admin whose old record names the profile",
    email: "old2{tag}@example.com",
    login: { by: "link", roles: "admin" },
    consent: { at: JAN, source: "legacy:profile settings" },
    whyNot: "WORKS_WITH_KOS",
  },
  {
    name: "a broker who used the news form",
    email: "old3{tag}@example.com",
    login: { by: "link", roles: "broker" },
    consent: { at: JAN, source: "news form" },
    whyNot: "WORKS_WITH_KOS",
  },
];

/** What Resend may have of someone: a contact or none, and a change that waits or one it has heard of. */
export const RESEND_STATES = [
  { resendContactId: null, waiting: true },
  { resendContactId: null, waiting: false },
  { resendContactId: "rc", waiting: true },
  { resendContactId: "rc", waiting: false },
] as const;

/** The case's address, on this run. */
export function addressOf(c: RuleCase, tag: string): string | null {
  return c.email?.replace("{tag}", tag) ?? null;
}

const at = (iso: string | undefined) => (iso ? new Date(iso) : null);

/** The facts the function is asked with. */
export function factsOf(c: RuleCase, tag = ""): MailableFacts {
  const login = c.login;
  return {
    email: addressOf(c, tag),
    marketingConsentAt: at(c.consent?.at),
    marketingConsentSource: c.consent?.source ?? null,
    marketingUnsubscribedAt: at(c.unsubscribedAt),
    brokerId: c.brokersClient ? "a-broker" : null,
    deactivated: login?.banned ?? false,
    worksWithKos:
      worksWithKos({
        roles: login?.roles ? parseRoles(login.roles) : [],
        isOwner: login?.owns === "OWNER" || login?.owns === "MANAGER",
      }) ||
      (c.brokerRecord !== undefined && !c.brokerRecord.retired) ||
      c.ownerContact === true,
  };
}
