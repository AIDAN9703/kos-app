import type { Queryable } from "@/database/client";
import type { PermissionRequest } from "@/shared/lib/auth/permissions";
import { alertAddresses } from "./deliver";
import { messagingEnv } from "./env";
import { addressesLacking, brokerOnlyAddresses, staffOwnerEmails } from "./queries/messages.reads";
import { KOS_CONTACT_EMAIL } from "./templates/draft";

/**
 * Who a team alert goes to: the staff owner of the trip or inquiry, plus
 * every ADMIN_ALERT_EMAIL address when that is set. Lowercased, each once.
 * A staff owner who is a broker and not an admin is left out unless
 * `brokers` is set: a broker hears only about a job they can do
 * (BUSINESS-RULES 13.4). A staff owner whose roles don't hold `needs` is
 * left out too: an alert about owner payouts never goes to an Operations
 * login the trip is assigned to (alertTeam's ALERT_NEEDS). The staff owner
 * who made it (`except`, a user id) isn't told about their own action.
 *
 * In production, an alert with nobody else (an unassigned inquiry while
 * ADMIN_ALERT_EMAIL is unset) goes to the company inbox, as today's alerts
 * do, so a new lead is never dropped. Outside production it never falls back:
 * nobody is alerted, and alertTeam logs it.
 */
export async function teamRecipients(
  q: Queryable,
  f: { tripId?: string; inquiryId?: string },
  o: { brokers?: boolean; except?: string | null; needs?: PermissionRequest } = {}
): Promise<string[]> {
  const env = messagingEnv();
  const staff = (await staffOwnerEmails(q, f, o.except ?? null)).map((a) => a.trim().toLowerCase());
  const brokers = o.brokers ? new Set<string>() : await brokerOnlyAddresses(q, staff);
  const lacking = o.needs ? await addressesLacking(q, staff, o.needs) : new Set<string>();
  const kept = staff.filter((a) => !brokers.has(a) && !lacking.has(a));
  const all = [...kept, ...alertAddresses(env.adminAlertEmail)].filter(Boolean);
  if (all.length === 0 && env.production) return [KOS_CONTACT_EMAIL];
  return [...new Set(all)];
}

/**
 * Who on the team hears that a guest's message is waiting on a trip (the
 * chat-nudges job): the person the trip is assigned to (an admin, or the
 * guest's broker), else every ADMIN_ALERT_EMAIL address. In production,
 * with neither, the company inbox, as team alerts; outside it, nobody.
 * Lowercased, each once.
 */
export function assigneeOrTeam(assigneeEmail: string | null): string[] {
  const assignee = assigneeEmail?.trim().toLowerCase();
  if (assignee) return [assignee];
  const env = messagingEnv();
  const alerts = [...new Set(alertAddresses(env.adminAlertEmail))];
  if (alerts.length === 0 && env.production) return [KOS_CONTACT_EMAIL];
  return alerts;
}
