import { and, eq, gte, inArray, lt, lte, or, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { messages } from "@/database/schema";
import type { MessageChannel, MessageStatus } from "@/shared/domain/values";
import type { OutgoingMessage } from "../send";

/** How long a SENDING row may sit before another sender may take it over. */
export const STALE_SENDING_MINUTES = 10;

/**
 * Claims the message row for one send (section 7):
 * INSERT … ON CONFLICT (dedupe_key) DO UPDATE only for a FAILED row or a
 * SENDING row stale for 10 minutes. Null means it's already sent or in flight
 * (or was skipped), so the caller sends nothing.
 *
 * Taking a row over also refreshes what this try sends (address, subject,
 * payload, links), so the row and a later retry match the latest send, not
 * the first. A retry passes the values it read, so for it nothing changes.
 */
export async function claimMessage(
  tx: Tx,
  m: {
    dedupeKey: string;
    channel: MessageChannel;
    template: string;
    toAddress: string;
    subject: string | null;
    data: unknown;
    links: OutgoingMessage["links"];
  }
): Promise<{ id: string } | null> {
  const [row] = await tx
    .insert(messages)
    .values({
      dedupeKey: m.dedupeKey,
      channel: m.channel,
      template: m.template,
      toAddress: m.toAddress,
      subject: m.subject,
      data: m.data ?? null,
      customerId: m.links.customerId ?? null,
      tripId: m.links.tripId ?? null,
      inquiryId: m.links.inquiryId ?? null,
      ownerAccountId: m.links.ownerAccountId ?? null,
      status: "SENDING",
      attempts: 1,
    })
    .onConflictDoUpdate({
      target: messages.dedupeKey,
      set: {
        attempts: sql`${messages.attempts} + 1`,
        status: "SENDING",
        updatedAt: sql`now()`,
        toAddress: sql`excluded.to_address`,
        subject: sql`excluded.subject`,
        data: sql`excluded.data`,
        customerId: sql`excluded.customer_id`,
        tripId: sql`excluded.trip_id`,
        inquiryId: sql`excluded.inquiry_id`,
        ownerAccountId: sql`excluded.owner_account_id`,
      },
      setWhere: sql`${messages.status} = 'FAILED' OR (${messages.status} = 'SENDING' AND ${messages.updatedAt} < now() - make_interval(mins => ${STALE_SENDING_MINUTES}))`,
    })
    .returning({ id: messages.id });
  return row ?? null;
}

/** Marks a claimed row SENT (with the provider's id), SKIPPED or FAILED (with the error). */
export async function finishMessage(
  tx: Tx,
  id: string,
  r: {
    status: MessageStatus;
    providerMessageId?: string | null;
    error?: string | null;
    skippedReason?: string | null;
    redirectedTo?: string | null;
    at: Date;
  }
): Promise<void> {
  await tx
    .update(messages)
    .set({
      status: r.status,
      providerMessageId: r.providerMessageId ?? null,
      error: r.error ?? null,
      skippedReason: r.skippedReason ?? null,
      redirectedTo: r.redirectedTo ?? null,
      ...(r.status === "SENT" ? { sentAt: r.at } : {}),
      updatedAt: r.at,
    })
    .where(eq(messages.id, id));
}

/**
 * Gives up on a row the retry job can't send: FAILED with the reason, and
 * attempts raised to the limit so it isn't picked again.
 */
export async function abandonMessage(
  tx: Tx,
  id: string,
  r: { error: string; attemptLimit: number; at: Date }
): Promise<void> {
  await tx
    .update(messages)
    .set({
      status: "FAILED",
      error: r.error,
      attempts: sql`greatest(${messages.attempts}, ${r.attemptLimit})`,
      updatedAt: r.at,
    })
    .where(eq(messages.id, id));
}

/**
 * SENDING rows gone stale (a sender died mid-send) that the retry job won't
 * take up become FAILED, so they don't read "sending" forever: rows on their
 * last allowed attempt, `sendNow` rows, rows older than the lookback, rows of
 * `skipTemplates`, and texts (listRetryableMessages has why). A text may have
 * gone out, so its row says to check, and its attempts go up to the limit so
 * the retry job never sends it again. Returns how many.
 */
export async function failStuckMessages(
  tx: Tx,
  r: {
    staleBefore: Date;
    createdAfter: Date;
    attemptLimit: number;
    skipTemplates: readonly string[];
    at: Date;
  }
): Promise<number> {
  const atLimit = gte(messages.attempts, r.attemptLimit);
  const isText = eq(messages.channel, "SMS");
  const rows = await tx
    .update(messages)
    .set({
      status: "FAILED",
      error: sql`CASE
        WHEN ${atLimit} THEN ${`No result after ${r.attemptLimit} attempts`}
        WHEN ${isText} THEN ${"No result: the text may have gone out, so it isn't sent again"}
        ELSE ${"No result (not retried)"}
      END`,
      attempts: sql`CASE WHEN ${isText} THEN greatest(${messages.attempts}, ${r.attemptLimit}) ELSE ${messages.attempts} END`,
      updatedAt: r.at,
    })
    .where(
      and(
        eq(messages.status, "SENDING"),
        lt(messages.updatedAt, r.staleBefore),
        or(
          atLimit,
          isText,
          sql`starts_with(${messages.dedupeKey}, 'now:')`,
          lte(messages.createdAt, r.createdAfter),
          r.skipTemplates.length > 0 ? inArray(messages.template, [...r.skipTemplates]) : undefined
        )
      )
    )
    .returning({ id: messages.id });
  return rows.length;
}
