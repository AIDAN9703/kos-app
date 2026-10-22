import type { Queryable } from "@/database/client";
import { alertAddresses } from "./deliver";
import { messagingEnv } from "./env";
import { staffOwnerEmails } from "./queries/messages.reads";
import { KOS_CONTACT_EMAIL } from "./templates/draft";

/**
 * Who a team alert goes to: the staff owner of the trip or inquiry, plus
 * every ADMIN_ALERT_EMAIL address when that is set. Lowercased, each once.
 *
 * In production, an alert with neither (an unassigned inquiry while
 * ADMIN_ALERT_EMAIL is unset) goes to the company inbox, as today's alerts
 * do, so a new lead is never dropped. Outside production it never falls back:
 * nobody is alerted, and alertTeam logs it.
 */
export async function teamRecipients(
  q: Queryable,
  f: { tripId?: string; inquiryId?: string }
): Promise<string[]> {
  const env = messagingEnv();
  const staff = await staffOwnerEmails(q, f);
  const all = [
    ...staff.map((a) => a.trim().toLowerCase()),
    ...alertAddresses(env.adminAlertEmail),
  ].filter(Boolean);
  if (all.length === 0 && env.production) return [KOS_CONTACT_EMAIL];
  return [...new Set(all)];
}
