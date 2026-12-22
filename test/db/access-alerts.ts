import { and, asc, inArray, like } from "drizzle-orm";
import { db } from "@/database/client";
import { messages } from "@/database/schema";
import { ACCESS_ALERT_KEY } from "@/features/messaging/access-change";
import { outside } from "./setup";

/**
 * The super admins' emails about a change to a staff or broker login's
 * access (features/messaging/access-alerts.ts), for the DB tests. Every one
 * is a message row keyed `team:access_changed:<login id>:…`, which is how
 * they're found here: off production the outbox has them all going to the
 * test inbox, and the super admins on the branch aren't only the file's own.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Takes the access alerts out of the outbox (outside.emails), in place, so a
 * file that reads its account emails sees only those. An outbox entry's
 * idempotency key is its message row's id.
 */
export async function dropAccessAlerts(): Promise<void> {
  const ids = outside.emails.map((e) => e.idempotencyKey).filter((id) => UUID.test(id));
  if (ids.length === 0) return;
  const rows = await db
    .select({ id: messages.id })
    .from(messages)
    .where(and(inArray(messages.id, ids), like(messages.dedupeKey, `${ACCESS_ALERT_KEY}:%`)));
  const alerts = new Set(rows.map((r) => r.id));
  const kept = outside.emails.filter((e) => !alerts.has(e.idempotencyKey));
  outside.emails.splice(0, outside.emails.length, ...kept);
}

/** The access alerts written about this login, oldest first: who each went to, and its subject. */
export async function accessAlertsAbout(
  userId: string
): Promise<{ to: string; subject: string | null; status: string }[]> {
  return db
    .select({ to: messages.toAddress, subject: messages.subject, status: messages.status })
    .from(messages)
    .where(like(messages.dedupeKey, `${ACCESS_ALERT_KEY}:${userId}:%`))
    .orderBy(asc(messages.createdAt), asc(messages.toAddress));
}

/** The subjects of the access alerts about this login that went to this address, oldest first. */
export async function alertsTo(address: string, userId: string): Promise<(string | null)[]> {
  const to = address.trim().toLowerCase();
  return (await accessAlertsAbout(userId)).filter((r) => r.to === to).map((r) => r.subject);
}
