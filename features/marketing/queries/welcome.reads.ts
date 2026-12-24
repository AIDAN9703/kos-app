import { and, asc, count, countDistinct, eq, gt, gte, inArray, lte, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { appSettings, customers, messages, trips, users } from "@/database/schema";
import { dedupeKeys } from "@/features/jobs/jobs/dedupe-keys";
import type { TemplateName } from "@/features/messaging/templates";
import { RULES } from "@/shared/domain/policy";
import { BOOKED_STAGES } from "@/shared/domain/values";
import { WELCOME_AFTER_HOURS, WELCOME_WITHIN_HOURS, WELCOME_WORDS } from "../domain/welcome-email";
import type { EmailWords } from "../marketing.types";
import { mailableSql } from "./mailable-sql";

/** The welcome email's reads (rule 14.6): its settings, who gets it now, and what came of it. */

const TEMPLATE: TemplateName = "guest.welcome";

export interface WelcomeSettings {
  /** When it was switched on; null while it's off. */
  onAt: Date | null;
  offerId: string | null;
  /** The team's, or the ones it starts with. */
  words: EmailWords;
  mailingAddress: string | null;
}

export const welcomeColumns = {
  onAt: appSettings.welcomeEmailOnAt,
  offerId: appSettings.welcomeOfferId,
  words: appSettings.welcomeEmailWords,
  mailingAddress: appSettings.mailingAddress,
};

export const toWelcomeSettings = (
  row: Omit<WelcomeSettings, "words"> & { words: EmailWords | null }
): WelcomeSettings => ({ ...row, words: row.words ?? WELCOME_WORDS });

export async function getWelcomeSettings(q: Queryable): Promise<WelcomeSettings> {
  const [row] = await q.select(welcomeColumns).from(appSettings).where(eq(appSettings.id, 1));
  return toWelcomeSettings(row ?? { onAt: null, offerId: null, words: null, mailingAddress: null });
}

const hoursBefore = (now: Date, hours: number) => new Date(now.getTime() - hours * 3_600_000);

/**
 * They made the account themselves: every way of signing up signs the person in there and then
 * (markFirstSignInHook, shared/lib/auth/auth.ts). A login staff made has no sign-in until its
 * person uses it.
 */
const signedUpThemselves = sql`${users.firstSignedInAt} <= ${users.createdAt} + interval '1 minute'`;

/**
 * Nothing of theirs is booked, asked for or in checkout: a trip in any stage counts, the hidden
 * ones an Instant Book makes too, so nobody gets "pick a boat" in the middle of booking one.
 */
const noTrip = sql`NOT EXISTS (SELECT 1 FROM trip wl_t WHERE wl_t.customer_id = ${customers.id})`;

/**
 * They've had it, or it was held back, or it failed for good. By the address as well as the record:
 * someone deleted who signs up again, or whose two records became one, has a new customer id. A
 * failed one with tries left is still due.
 */
const alreadyDone = sql`EXISTS (SELECT 1 FROM message wl_m
  WHERE wl_m.template = ${TEMPLATE}
    AND (wl_m.customer_id = ${customers.id} OR wl_m.to_address = ${customers.email})
    AND (wl_m.status IN ('SENT', 'SKIPPED') OR wl_m.attempts >= ${RULES.messageRetryLimit}))`;

interface PersonToWelcome {
  customerId: string;
  email: string;
  name: string;
}

/**
 * Who gets the welcome email now, the longest waiting first: accounts made after it was switched
 * on, between an hour and 3 days ago, by the person themselves, with their email confirmed, whom
 * the mailing-list rule allows (mailable.ts) and who have no trip. Nobody while it's off.
 * `customerId` asks about one person.
 */
export async function peopleToWelcome(
  q: Queryable,
  f: { now: Date; testAddressesOnly: boolean; limit: number; customerId?: string }
): Promise<PersonToWelcome[]> {
  return q
    .select({
      customerId: customers.id,
      email: sql<string>`${customers.email}`,
      name: customers.name,
    })
    .from(users)
    .innerJoin(customers, eq(customers.userId, users.id))
    .innerJoin(appSettings, eq(appSettings.id, 1))
    .where(
      and(
        f.customerId === undefined ? undefined : eq(customers.id, f.customerId),
        gt(users.createdAt, appSettings.welcomeEmailOnAt),
        lte(users.createdAt, hoursBefore(f.now, WELCOME_AFTER_HOURS)),
        gte(users.createdAt, hoursBefore(f.now, WELCOME_WITHIN_HOURS)),
        signedUpThemselves,
        // The address it goes to is the one they confirmed.
        eq(users.emailVerified, true),
        sql`lower(${users.email}) = ${customers.email}`,
        mailableSql({ testAddressesOnly: f.testAddressesOnly }),
        noTrip,
        sql`NOT ${alreadyDone}`
      )
    )
    .orderBy(asc(users.createdAt), asc(customers.id))
    .limit(f.limit);
}

/**
 * The guest who has the address this guest's welcome email went to, when its own guest record is
 * gone: they signed up again, or were added again. The message row outlives the record.
 */
export async function nowAtWelcomedAddress(
  q: Queryable,
  customerId: string
): Promise<string | null> {
  const [row] = await q
    .select({ id: customers.id })
    .from(messages)
    .innerJoin(customers, eq(customers.email, messages.toAddress))
    .where(eq(messages.dedupeKey, dedupeKeys.welcome(customerId)));
  return row?.id ?? null;
}

/** How many people got it, and how many of them have booked with the offer (null with none). */
export async function welcomeResults(
  q: Queryable,
  offerId: string | null
): Promise<{ sent: number; booked: number | null }> {
  const got = and(eq(messages.template, TEMPLATE), eq(messages.status, "SENT"));
  const [{ sent }] = await q.select({ sent: count() }).from(messages).where(got);
  if (offerId === null) return { sent, booked: null };
  const [{ booked }] = await q
    .select({ booked: countDistinct(messages.customerId) })
    .from(messages)
    .innerJoin(trips, eq(trips.customerId, messages.customerId))
    .where(and(got, eq(trips.offerId, offerId), inArray(trips.stage, [...BOOKED_STAGES])));
  return { sent, booked };
}
