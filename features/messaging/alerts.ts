import { randomUUID } from "node:crypto";
import { db } from "@/database/client";
import { leadsListTarget } from "@/features/pipeline/domain/legacy-params";
import { SEE_ECONOMICS, SEE_PAYOUTS } from "@/shared/lib/auth/money-access";
import type { PermissionRequest } from "@/shared/lib/auth/permissions";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import { withoutAmounts, type FiguresPlace } from "./alert-figures";
import { brokerOnlyAddresses } from "./queries/messages.reads";
import { teamRecipients } from "./recipients";
import { sendMessage, type SendResult } from "./send";

/**
 * A team email: one layout of subject, heading, label/value lines, a note and a link. It
 * carries no amounts (alert-figures.ts): an alert about money says `figures` instead.
 */
export interface TeamAlert {
  kind: string;
  /**
   * The small line over the heading: "KOS admin" unless set. A copy that may
   * reach someone who isn't on the team (a login's old address) says "KOS Yachts".
   */
  eyebrow?: string;
  subject: string;
  heading: string;
  lines: { label: string; value: string | null }[];
  note?: string;
  /** The alert is about money: its email ends "Open the trip to see the figures." (that place). */
  figures?: FiguresPlace;
  link?: string;
  tripId?: string;
  inquiryId?: string;
  /** With a key, the alert is sent once. */
  dedupeKey?: string;
  /** Who made the trip or lead it's about (a user id): never alerted about their own action. */
  madeBy?: string | null;
}

/**
 * The alerts a broker who isn't an admin gets about their own trip or lead:
 * a job they can do themselves (a lead or a request to answer, a balance
 * that's late), as Needs you's BROKER_TYPES. Owners, captains, payments,
 * refunds, disputes and payouts are the team's (BUSINESS-RULES 13.4), and so
 * is broker_trip, the team's word that a broker added a trip.
 */
const BROKER_ALERTS: ReadonlySet<string> = new Set([
  "new_inquiry",
  "reply_due",
  "request_to_book",
  "guest_text",
  "overdue",
]);

/**
 * What a trip's or lead's staff owner must hold to hear an alert of this
 * kind (teamRecipients' `needs`); a kind not listed needs nothing more. An
 * owner's payouts (held, pulled back, overpaid, split, released, failed, how
 * they're paid) need payout:view, and an owner's net rates KOS's economics:
 * an Operations login a trip is assigned to sees neither (staff roles spec),
 * so ADMIN_ALERT_EMAIL hears those instead. Admins and super admins hold
 * both.
 */
const ALERT_NEEDS: Readonly<Record<string, PermissionRequest>> = {
  payout_reverse: SEE_PAYOUTS,
  payout_overpaid: SEE_PAYOUTS,
  payout_split: SEE_PAYOUTS,
  payout_reclaim: SEE_PAYOUTS,
  payout_release_gap: SEE_PAYOUTS,
  payout_details_changed: SEE_PAYOUTS,
  bank_payout_failed: SEE_PAYOUTS,
  owner_payouts: SEE_PAYOUTS,
  owner_rates_changed: SEE_ECONOMICS,
};

/** What the staff owner must hold to hear this kind of alert (ALERT_NEEDS), or null for nothing more. */
export function alertNeeds(kind: string): PermissionRequest | null {
  return Object.hasOwn(ALERT_NEEDS, kind) ? ALERT_NEEDS[kind] : null;
}

/**
 * The alert's link, absolute: the one given (a path gets the site's base URL),
 * else the trip's or inquiry's admin page, else the admin home.
 */
function alertLink(a: TeamAlert): string {
  const link =
    a.link ??
    (a.tripId
      ? `/admin/trips/${a.tripId}`
      : a.inquiryId
        ? `/admin/trips/leads/${a.inquiryId}`
        : "/admin");
  return link.startsWith("/") ? `${getBaseUrl()}${link}` : link;
}

/**
 * The link for a broker who isn't an admin (their own /admin is /403): a
 * team link as the broker portal has it (PORTALS 5.2). Any other link is kept.
 * - a lead, /admin/trips/leads/[id] (or an old /admin/inquiries/[id]) →
 *   /brokers/trips/leads/[id]
 * - the old leads list → the New lane of /brokers (its search and filters
 *   kept), and ?log=true → /brokers/trips/new (leadsListTarget)
 * - Trips, /admin/trips?… → /brokers?…
 * - a trip or the composer, /admin/trips/… → /brokers/trips/…
 */
export function brokerLink(link: string): string {
  const base = getBaseUrl();
  if (!link.startsWith(base)) return link;
  const [, path, query = "", hash = ""] =
    /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(link.slice(base.length)) ?? [];
  if (path === undefined) return link;
  const lead = /^\/admin\/(?:trips\/leads|inquiries)\/([^/]+)\/?$/.exec(path);
  if (lead) return `${base}/brokers/trips/leads/${lead[1]}${query}${hash}`;
  if (/^\/admin\/(?:trips\/leads|inquiries)\/?$/.test(path)) {
    const params = Object.fromEntries(new URLSearchParams(query));
    return `${base}${leadsListTarget(params, "/brokers", "/brokers/trips/new")}${hash}`;
  }
  // Trips, and a bare /admin (an alert with no trip or lead): the broker's home.
  if (/^\/admin(?:\/trips)?\/?$/.test(path)) return `${base}/brokers${query}${hash}`;
  const trip = /^\/admin\/trips\/(.+)$/.exec(path);
  return trip ? `${base}/brokers/trips/${trip[1]}${query}${hash}` : link;
}

/**
 * One email to the trip's or inquiry's staff owner plus ADMIN_ALERT_EMAIL
 * (rule 14.5); a staff owner who is a broker only for BROKER_ALERTS, one
 * whose role may not see what it's about only as ALERT_NEEDS allows, and
 * never the one who made it (`madeBy`). It carries no amounts, whoever gets
 * it: withoutAmounts takes out any the alert still has, before it's stored. Each
 * recipient gets their own message row, keyed `<dedupeKey>:to:<address>`, so
 * with a dedupeKey every recipient is alerted once, even when the recipients
 * change between runs. Without one, every call sends. Never throws: an alert
 * must never break the flow that fired it.
 *
 * Returns what sendMessage did for each recipient, in order, so a job counts
 * what went out (a repeat run is all "duplicate"). Empty when there's nobody
 * to alert; a "failed" closes the list when something threw on the way.
 */
export async function alertTeam(a: TeamAlert): Promise<SendResult[]> {
  const results: SendResult[] = [];
  try {
    const { madeBy, ...rest } = a;
    const alert = withoutAmounts(rest);
    const needs = alertNeeds(a.kind);
    const recipients = await teamRecipients(
      db,
      { tripId: a.tripId, inquiryId: a.inquiryId },
      { brokers: BROKER_ALERTS.has(a.kind), except: madeBy ?? null, ...(needs ? { needs } : {}) }
    );
    if (recipients.length === 0) {
      console.warn(
        `[alert] Nobody to alert (no staff owner, ADMIN_ALERT_EMAIL unset): ${a.subject}`
      );
      return results;
    }
    const link = alertLink(a);
    const brokers = await brokerOnlyAddresses(db, recipients);
    const key = a.dedupeKey ?? `team:${a.kind}:${randomUUID()}`;
    for (const address of recipients) {
      const data: TeamAlert = { ...alert, link: brokers.has(address) ? brokerLink(link) : link };
      results.push(
        await sendMessage({
          dedupeKey: `${key}:to:${address}`,
          channel: "EMAIL",
          template: "team.alert",
          data,
          to: { address },
          audience: "team",
          links: {
            ...(a.tripId ? { tripId: a.tripId } : {}),
            ...(a.inquiryId ? { inquiryId: a.inquiryId } : {}),
          },
        })
      );
    }
    return results;
  } catch (error) {
    console.error(`[alert] Couldn't alert the team: ${a.subject}`, error);
    return [...results, "failed"];
  }
}
