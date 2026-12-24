import { sql, type SQL } from "drizzle-orm";
import { LEFT_OUT_AREA_CODES, US_NUMBER_PATTERN, type WhyNotTexted } from "../domain/textable";
import { deactivatedSql } from "./mailable-sql";

/**
 * Who gets offers by text (rule 14.9): whoever ticked its own box, for the number they still have.
 * Trip texts, a booking and marketing email don't stand in for that yes. Written once, and read by
 * the counts, the list and the sender. `alias` is what the query calls the customer table, as in
 * mailable-sql.ts, and is code, never input.
 */
const DEFAULT_ALIAS = "customer";
const column = (alias: string, name: string) => sql.raw(`"${alias}"."${name}"`);
const why = (reason: WhyNotTexted) => sql.raw(`'${reason}'`);

/** The last ten digits of a phone, with or without a leading 1. */
export const tenDigits = (phone: SQL) =>
  sql`regexp_replace(regexp_replace(${phone}, '[^0-9]', '', 'g'), '^1([0-9]{10})$', '\\1')`;

/** isSameNumber: their yes is for the number on record now. */
export function consentIsForPhoneSql(alias = DEFAULT_ALIAS): SQL<boolean> {
  return sql<boolean>`coalesce(${tenDigits(column(alias, "phone"))} = ${tenDigits(column(alias, "marketing_sms_consent_phone"))}, false)`;
}

/** Their number texted STOP, on any guest's record or an owner's. */
function optedOutSql(alias: string): SQL {
  const theirs = tenDigits(column(alias, "marketing_sms_consent_phone"));
  return sql`(${column(alias, "sms_opted_out_at")} IS NOT NULL
    OR EXISTS (SELECT 1 FROM customer mt_c
      WHERE mt_c.sms_opted_out_at IS NOT NULL AND ${tenDigits(sql`mt_c.phone`)} = ${theirs})
    OR EXISTS (SELECT 1 FROM owner_account mt_o
      WHERE mt_o.sms_opted_out_at IS NOT NULL AND ${tenDigits(sql`mt_o.contact_phone`)} = ${theirs}))`;
}

/** The reason a customer gets no offers by text, or NULL when they do. */
export function whyNotTextedSql(alias = DEFAULT_ALIAS): SQL<WhyNotTexted | null> {
  const phone = column(alias, "marketing_sms_consent_phone");
  const leftOut = sql.join(
    LEFT_OUT_AREA_CODES.map((code) => sql`${code}`),
    sql`, `
  );
  return sql<WhyNotTexted | null>`(CASE
    WHEN ${column(alias, "marketing_sms_consent_at")} IS NULL THEN ${why("NO_CONSENT")}
    WHEN NOT ${consentIsForPhoneSql(alias)} THEN ${why("NUMBER_CHANGED")}
    WHEN NOT (${phone} ~ ${US_NUMBER_PATTERN.source}) OR substr(${phone}, 3, 3) IN (${leftOut})
      THEN ${why("NOT_A_US_NUMBER")}
    WHEN ${optedOutSql(alias)} THEN ${why("OPTED_OUT")}
    WHEN ${column(alias, "broker_id")} IS NOT NULL THEN ${why("BROKERS_CLIENT")}
    WHEN ${deactivatedSql(alias)} THEN ${why("DEACTIVATED")}
  END)`;
}

/** This customer gets offers by text. */
export function textableSql(alias = DEFAULT_ALIAS): SQL<boolean> {
  return sql<boolean>`(${whyNotTextedSql(alias)} IS NULL)`;
}
