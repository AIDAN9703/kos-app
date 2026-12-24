import { and, asc, eq, gt, inArray, lt, ne, not, notInArray, or, sql, type SQL } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { customers, inquiries, messages, ownerAccounts, trips, users } from "@/database/schema";
import type { MessageChannel } from "@/shared/domain/values";
import {
  holdsAdminPortal,
  parseRoles,
  rolesCan,
  rolesHolding,
  type PermissionRequest,
} from "@/shared/lib/auth/permissions";
import { consentIsForPhoneSql } from "@/features/marketing/queries/textable-sql";
import { holdsAnyRoleSql } from "@/shared/lib/auth/role-sql";
import type { ConsentFacts } from "../deliver";
import type { OutgoingMessage } from "../send";

/** A message row the retry job may send again. */
export interface RetryableMessage {
  id: string;
  dedupeKey: string;
  channel: MessageChannel;
  template: string;
  toAddress: string;
  data: unknown;
  links: OutgoingMessage["links"];
}

/**
 * Job retry-messages: FAILED rows with attempts left, and email rows stuck in
 * SENDING, created inside the lookback window, oldest first. Never retried:
 * - `sendNow` rows (dedupe key `now:…`): sign-in codes and links, only worth
 *   sending on the spot;
 * - a text stuck in SENDING: it may have gone out, and Twilio, unlike Resend,
 *   has no idempotency key to stop a second copy;
 * - `skipTemplates`: the ones their own job sends again while still due.
 */
export async function listRetryableMessages(
  q: Queryable,
  f: {
    staleBefore: Date;
    createdAfter: Date;
    attemptLimit: number;
    skipTemplates: readonly string[];
    limit: number;
  }
): Promise<RetryableMessage[]> {
  const rows = await q
    .select({
      id: messages.id,
      dedupeKey: messages.dedupeKey,
      channel: messages.channel,
      template: messages.template,
      toAddress: messages.toAddress,
      data: messages.data,
      customerId: messages.customerId,
      tripId: messages.tripId,
      inquiryId: messages.inquiryId,
      ownerAccountId: messages.ownerAccountId,
    })
    .from(messages)
    .where(
      and(
        or(
          eq(messages.status, "FAILED"),
          and(
            eq(messages.status, "SENDING"),
            eq(messages.channel, "EMAIL"),
            lt(messages.updatedAt, f.staleBefore)
          )
        ),
        lt(messages.attempts, f.attemptLimit),
        gt(messages.createdAt, f.createdAfter),
        not(sql`starts_with(${messages.dedupeKey}, 'now:')`),
        f.skipTemplates.length > 0 ? notInArray(messages.template, [...f.skipTemplates]) : undefined
      )
    )
    .orderBy(asc(messages.createdAt))
    .limit(f.limit);
  return rows.map(({ customerId, tripId, inquiryId, ownerAccountId, ...row }) => ({
    ...row,
    links: {
      ...(customerId ? { customerId } : {}),
      ...(tripId ? { tripId } : {}),
      ...(inquiryId ? { inquiryId } : {}),
      ...(ownerAccountId ? { ownerAccountId } : {}),
    },
  }));
}

const consentColumns = {
  smsConsentAt: customers.smsConsentAt,
  smsOptedOutAt: customers.smsOptedOutAt,
  marketingConsentAt: customers.marketingConsentAt,
  marketingUnsubscribedAt: customers.marketingUnsubscribedAt,
  offerTextsConsentAt: sql<Date | null>`CASE WHEN ${consentIsForPhoneSql()}
    THEN ${customers.marketingSmsConsentAt} END`.mapWith(customers.marketingSmsConsentAt),
};

/**
 * The consent of whoever a message is for. Owner mail reads its owner
 * account's text consent (PORTALS 7.3: owners agree to texts on their own,
 * and STOP sets sms_opted_out_at); it has no marketing consent. Everyone
 * else: the linked customer, else the trip's, else the inquiry's. Null when
 * the message names neither.
 */
export async function getRecipientConsent(
  q: Queryable,
  links: OutgoingMessage["links"],
  audience: OutgoingMessage["audience"] = "guest"
): Promise<ConsentFacts | null> {
  if (audience === "owner") {
    if (!links.ownerAccountId) return null;
    const [owner] = await q
      .select({
        smsConsentAt: ownerAccounts.smsConsentAt,
        smsOptedOutAt: ownerAccounts.smsOptedOutAt,
      })
      .from(ownerAccounts)
      .where(eq(ownerAccounts.id, links.ownerAccountId))
      .limit(1);
    return (
      owner && {
        ...owner,
        marketingConsentAt: null,
        marketingUnsubscribedAt: null,
        offerTextsConsentAt: null,
      }
    );
  }
  let where: SQL;
  if (links.customerId) where = eq(customers.id, links.customerId);
  else if (links.tripId) {
    where = eq(
      customers.id,
      q.select({ id: trips.customerId }).from(trips).where(eq(trips.id, links.tripId))
    );
  } else if (links.inquiryId) {
    where = eq(
      customers.id,
      q
        .select({ id: inquiries.customerId })
        .from(inquiries)
        .where(eq(inquiries.id, links.inquiryId))
    );
  } else return null;
  const [row] = await q.select(consentColumns).from(customers).where(where).limit(1);
  return row ?? null;
}

/**
 * The email of the staff owner of a trip or an inquiry (both when both are
 * given), if they have one and aren't banned, and aren't `except`.
 */
export async function staffOwnerEmails(
  q: Queryable,
  f: { tripId?: string; inquiryId?: string },
  except: string | null = null
): Promise<string[]> {
  const owners: SQL[] = [];
  if (f.tripId) {
    owners.push(
      inArray(
        users.id,
        q.select({ id: trips.staffUserId }).from(trips).where(eq(trips.id, f.tripId))
      )
    );
  }
  if (f.inquiryId) {
    owners.push(
      inArray(
        users.id,
        q.select({ id: inquiries.staffUserId }).from(inquiries).where(eq(inquiries.id, f.inquiryId))
      )
    );
  }
  if (owners.length === 0) return [];
  const rows = await q
    .select({ email: users.email })
    .from(users)
    .where(
      and(
        or(...owners),
        sql`${users.banned} IS NOT TRUE`,
        except === null ? undefined : ne(users.id, except)
      )
    );
  return rows.map((r) => r.email);
}

/**
 * Of these addresses (lowercased), the ones whose user is a broker and not
 * staff (a role that opens the admin portal). Their alert links go to the
 * broker portal: /admin sends them to /403.
 */
export async function brokerOnlyAddresses(q: Queryable, addresses: string[]): Promise<Set<string>> {
  if (addresses.length === 0) return new Set();
  const rows = await q
    .select({ email: users.email, role: users.role })
    .from(users)
    .where(inArray(sql`lower(${users.email})`, addresses));
  return new Set(
    rows
      .filter((r) => {
        const roles = parseRoles(r.role);
        return roles.includes("broker") && !holdsAdminPortal(roles);
      })
      .map((r) => r.email.trim().toLowerCase())
  );
}

/**
 * Of these addresses (lowercased), the ones whose user's roles don't hold
 * `needs` (rolesCan): a trip's staff owner whose role may not see what an
 * alert is about (an Operations login and an owner's payouts, say).
 */
export async function addressesLacking(
  q: Queryable,
  addresses: string[],
  needs: PermissionRequest
): Promise<Set<string>> {
  if (addresses.length === 0) return new Set();
  const rows = await q
    .select({ email: users.email, role: users.role })
    .from(users)
    .where(inArray(sql`lower(${users.email})`, addresses));
  return new Set(
    rows
      .filter((r) => !rolesCan(parseRoles(r.role), needs))
      .map((r) => r.email.trim().toLowerCase())
  );
}

/** The roles that change the team (team:manage): the super admins, from the role table. */
const TEAM_MANAGERS = rolesHolding({ team: ["manage"] });

/**
 * Every super admin who can sign in (team:manage, not deactivated),
 * lowercased, each once: who hears about a change to a staff or broker
 * login's access (accessAlertRecipients).
 */
export async function superAdminEmails(q: Queryable): Promise<string[]> {
  const rows = await q
    .select({ email: users.email })
    .from(users)
    .where(and(holdsAnyRoleSql(users.role, TEAM_MANAGERS), sql`${users.banned} IS NOT TRUE`))
    .orderBy(asc(users.email));
  return [...new Set(rows.map((r) => r.email.trim().toLowerCase()).filter(Boolean))];
}
