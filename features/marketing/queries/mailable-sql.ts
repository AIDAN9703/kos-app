import { sql, type SQL } from "drizzle-orm";
import { RELAY_ADDRESS_PATTERN } from "@/shared/domain/contact";
import { holdsAnyRoleSql } from "@/shared/lib/auth/role-sql";
import {
  BOOKING_SITE_ADDRESS_PATTERN,
  EMAIL_SHAPE_PATTERN,
  PROFILE_CONSENT_SOURCE,
  STAND_IN_ADDRESS_DOMAIN,
  TEST_ADDRESS_DOMAIN,
  WORKING_ROLES,
  type ResendAction,
  type WhyNotMailed,
} from "../domain/mailable";

/**
 * Who gets marketing email (domain/mailable.ts), in SQL: the same questions
 * in the same order, on the same constants. Read by the list, the counts, the
 * sync and the sender. `alias` is what the query calls the customer table:
 * "customer" in a drizzle query, the query's own alias in a raw one. The
 * customer's columns are written in full because drizzle writes a
 * single-table query's own without their table, and inside a subquery they
 * would bind to the subquery's. `alias` is code, never input.
 */
const DEFAULT_ALIAS = "customer";

const column = (alias: string, name: string) => sql.raw(`"${alias}"."${name}"`);

/** A reason as SQL text, checked against the domain's list. */
const why = (reason: WhyNotMailed) => sql.raw(`'${reason}'`);

/** hasUnsubscribed: they unsubscribed, with no newer yes. */
export function hasUnsubscribedSql(alias = DEFAULT_ALIAS): SQL<boolean> {
  const out = column(alias, "marketing_unsubscribed_at");
  const yes = column(alias, "marketing_consent_at");
  return sql<boolean>`(${out} IS NOT NULL AND NOT (${yes} IS NOT NULL AND ${out} < ${yes}))`;
}

/**
 * The customer's login fits `where`: the one they're linked to, or one with
 * their address that hasn't been linked (an imported captain, say). Two
 * lookups rather than an OR, so each stays an index or a hash.
 */
function loginSql(alias: string, where: SQL): SQL {
  return sql`(EXISTS (SELECT 1 FROM "user" mk_u WHERE mk_u.id = ${column(alias, "user_id")} AND ${where})
    OR EXISTS (SELECT 1 FROM "user" mk_u WHERE lower(mk_u.email) = ${column(alias, "email")} AND ${where}))`;
}

/** Their login is deactivated. */
export function deactivatedSql(alias: string): SQL {
  return loginSql(alias, sql`coalesce(mk_u.banned, false)`);
}

/**
 * They work with KOS: a login that is staff, a broker, a captain or crew, or
 * that belongs to an owner (KOS fleet aside, as in the Directory); or, with
 * no login, a working broker's record or an owner's contact with their
 * address.
 */
export function worksWithKosSql(alias = DEFAULT_ALIAS): SQL<boolean> {
  const email = column(alias, "email");
  const working = sql`(${holdsAnyRoleSql(sql`mk_u.role`, WORKING_ROLES)}
      OR EXISTS (SELECT 1 FROM owner_account_member mk_m JOIN owner_account mk_a ON mk_a.id = mk_m.owner_account_id
        WHERE mk_m.user_id = mk_u.id AND NOT mk_a.is_house))`;
  return sql<boolean>`(${loginSql(alias, working)}
    OR EXISTS (SELECT 1 FROM broker mk_b
      WHERE mk_b.is_active AND (mk_b.user_id = ${column(alias, "user_id")} OR lower(btrim(mk_b.email)) = ${email}))
    OR EXISTS (SELECT 1 FROM owner_account mk_o
      WHERE NOT mk_o.is_house AND lower(btrim(mk_o.contact_email)) = ${email}))`;
}

interface MailableSqlOptions {
  alias?: string;
  /** Off the live site: only …@resend.dev addresses get marketing. */
  testAddressesOnly?: boolean;
}

/** whyNotMailed: the reason a customer gets no marketing email, or NULL when they do. */
export function whyNotMailedSql(o: MailableSqlOptions = {}): SQL<WhyNotMailed | null> {
  const alias = o.alias ?? DEFAULT_ALIAS;
  const email = column(alias, "email");
  const testOnly = o.testAddressesOnly
    ? sql`WHEN ${email} NOT LIKE ${`%${TEST_ADDRESS_DOMAIN}`} THEN ${why("NOT_A_TEST_ADDRESS")}`
    : sql``;
  return sql<WhyNotMailed | null>`(CASE
    WHEN ${email} IS NULL OR NOT (${email} ~ ${EMAIL_SHAPE_PATTERN.source})
      OR ${email} LIKE ${`%${STAND_IN_ADDRESS_DOMAIN}`} THEN ${why("NO_EMAIL")}
    ${testOnly}
    WHEN ${hasUnsubscribedSql(alias)} THEN ${why("UNSUBSCRIBED")}
    WHEN ${email} ~ ${RELAY_ADDRESS_PATTERN.source} OR ${email} ~ ${BOOKING_SITE_ADDRESS_PATTERN.source}
      THEN ${why("BOOKING_SITE_ADDRESS")}
    WHEN ${column(alias, "broker_id")} IS NOT NULL THEN ${why("BROKERS_CLIENT")}
    WHEN ${deactivatedSql(alias)} THEN ${why("DEACTIVATED")}
    WHEN ${column(alias, "marketing_consent_source")} IS DISTINCT FROM ${PROFILE_CONSENT_SOURCE}
      AND ${worksWithKosSql(alias)} THEN ${why("WORKS_WITH_KOS")}
  END)`;
}

/** isMailable: this customer gets marketing email. */
export function mailableSql(o: MailableSqlOptions = {}): SQL<boolean> {
  return sql<boolean>`(${whyNotMailedSql(o)} IS NULL)`;
}

/**
 * On the mailing list, as its page shows it: gets marketing email, or did
 * until they unsubscribed. People the rule leaves out aren't on it.
 */
export function onListSql(o: MailableSqlOptions = {}): SQL<boolean> {
  return sql<boolean>`(coalesce(${whyNotMailedSql(o)}, ${why("UNSUBSCRIBED")}) = ${why("UNSUBSCRIBED")})`;
}

/** On the list and unsubscribed: the opted-out half of onListSql. */
export function optedOutSql(o: MailableSqlOptions = {}): SQL<boolean> {
  return sql<boolean>`(coalesce(${whyNotMailedSql(o)}, '') = ${why("UNSUBSCRIBED")})`;
}

/**
 * resendAction: what Resend still has to be told about a customer, or NULL.
 * The first line only spares the rule for rows it can't be about: nothing
 * waits, and Resend has no contact for them.
 */
export function resendActionSql(o: MailableSqlOptions = {}): SQL<ResendAction | null> {
  const alias = o.alias ?? DEFAULT_ALIAS;
  const contact = column(alias, "resend_contact_id");
  const waits = sql`${column(alias, "resend_synced_at")} IS NULL`;
  const act = (action: ResendAction) => sql.raw(`'${action}'`);
  const noEmail = o.testAddressesOnly ? sql`WHEN ${why("NO_EMAIL")} THEN NULL` : sql``;
  return sql<ResendAction | null>`(CASE
    WHEN NOT (${waits}) AND ${contact} IS NULL THEN NULL
    ELSE CASE coalesce(${whyNotMailedSql(o)}, 'MAILED')
      WHEN 'MAILED' THEN CASE WHEN ${waits} THEN ${act("SUBSCRIBE")} END
      WHEN ${why("UNSUBSCRIBED")} THEN CASE WHEN ${waits} THEN ${act("UNSUBSCRIBE")} END
      WHEN ${why("NOT_A_TEST_ADDRESS")} THEN NULL
      ${noEmail}
      ELSE CASE
        WHEN ${contact} IS NULL THEN NULL
        WHEN NOT ${hasUnsubscribedSql(alias)} THEN ${act("TAKE_OUT")}
        WHEN ${waits} THEN ${act("UNSUBSCRIBE")}
      END
    END
  END)`;
}
