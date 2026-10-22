import { randomUUID } from "node:crypto";
import { db } from "@/database/client";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import { teamRecipients } from "./recipients";
import { sendMessage } from "./send";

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
 * One email to the trip's or inquiry's staff owner plus ADMIN_ALERT_EMAIL
 * (rule 14.5). Each recipient gets their own message row, keyed
 * `<dedupeKey>:to:<address>`, so with a dedupeKey every recipient is alerted
 * once, even when the recipients change between runs. Without one, every call
 * sends. Never throws: an alert must never break the flow that fired it.
 */
export async function alertTeam(a: TeamAlert): Promise<void> {
  try {
    const recipients = await teamRecipients(db, { tripId: a.tripId, inquiryId: a.inquiryId });
    if (recipients.length === 0) {
      console.warn(
        `[alert] Nobody to alert (no staff owner, ADMIN_ALERT_EMAIL unset): ${a.subject}`
      );
      return;
    }
    const data: TeamAlert = { ...a, link: alertLink(a) };
    const key = a.dedupeKey ?? `team:${a.kind}:${randomUUID()}`;
    for (const address of recipients) {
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
      });
    }
  } catch (error) {
    console.error(`[alert] Couldn't alert the team: ${a.subject}`, error);
  }
}
