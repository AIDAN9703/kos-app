import { randomUUID } from "node:crypto";
import { db } from "@/database/client";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import { brokerOnlyAddresses } from "./queries/messages.reads";
import { teamRecipients } from "./recipients";
import { sendMessage, type SendResult } from "./send";

/** A team email: one layout of subject, heading, label/value lines, a note and a link. */
export interface TeamAlert {
  kind: string;
  subject: string;
  heading: string;
  lines: { label: string; value: string | null }[];
  note?: string;
  link?: string;
  tripId?: string;
  inquiryId?: string;
  /** With a key, the alert is sent once. */
  dedupeKey?: string;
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
        ? `/admin/inquiries/${a.inquiryId}`
        : "/admin");
  return link.startsWith("/") ? `${getBaseUrl()}${link}` : link;
}

/**
 * The link for a broker who isn't an admin: a trip's or inquiry's admin page
 * becomes the same page in the broker portal (their own /admin is /403).
 * Any other link is kept.
 */
function brokerLink(link: string): string {
  const base = getBaseUrl();
  const match = link.startsWith(base)
    ? /^\/admin\/(trips|inquiries)(\/.*)?$/.exec(link.slice(base.length))
    : null;
  return match ? `${base}/brokers/${match[1]}${match[2] ?? ""}` : link;
}

/**
 * One email to the trip's or inquiry's staff owner plus ADMIN_ALERT_EMAIL
 * (rule 14.5). Each recipient gets their own message row, keyed
 * `<dedupeKey>:to:<address>`, so with a dedupeKey every recipient is alerted
 * once, even when the recipients change between runs. Without one, every call
 * sends. Never throws: an alert must never break the flow that fired it.
 *
 * Returns what sendMessage did for each recipient, in order, so a job counts
 * what went out (a repeat run is all "duplicate"). Empty when there's nobody
 * to alert; a "failed" closes the list when something threw on the way.
 */
export async function alertTeam(a: TeamAlert): Promise<SendResult[]> {
  const results: SendResult[] = [];
  try {
    const recipients = await teamRecipients(db, { tripId: a.tripId, inquiryId: a.inquiryId });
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
      const data: TeamAlert = { ...a, link: brokers.has(address) ? brokerLink(link) : link };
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
