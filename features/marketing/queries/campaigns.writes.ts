import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { marketingCampaigns } from "@/database/schema";
import type { LocalDate } from "@/shared/domain/local-time";
import type { CampaignFields, CampaignResults } from "../marketing.types";

/**
 * Campaign writes. Only marketing writes `marketing_campaign`. Each change
 * names the status it expects, so a campaign that was sent meanwhile is never
 * edited, deleted or sent twice: the caller gets false.
 */

/** A new draft: blank, or with `content` (a starter's, or a copy of another campaign's). */
export async function insertCampaign(
  tx: Tx,
  row: {
    name: string;
    createdBy: string | null;
    now: Date;
    content?: Partial<Omit<CampaignFields, "name">>;
    plannedFor?: LocalDate | null;
  }
): Promise<string> {
  const [created] = await tx
    .insert(marketingCampaigns)
    .values({
      ...row.content,
      name: row.name,
      plannedFor: row.plannedFor,
      createdBy: row.createdBy,
      createdAt: row.now,
      updatedAt: row.now,
    })
    .returning({ id: marketingCampaigns.id });
  return created.id;
}

/** A draft's content. False when it isn't a draft (any more). */
export async function updateDraft(
  tx: Tx,
  id: string,
  fields: CampaignFields,
  now: Date
): Promise<boolean> {
  const rows = await tx
    .update(marketingCampaigns)
    .set({ ...fields, updatedAt: now })
    .where(and(eq(marketingCampaigns.id, id), eq(marketingCampaigns.status, "DRAFT")))
    .returning({ id: marketingCampaigns.id });
  return rows.length > 0;
}

/** The day a draft is planned for, or none. False when it isn't a draft (any more). */
export async function planDraft(
  tx: Tx,
  id: string,
  plannedFor: LocalDate | null,
  now: Date
): Promise<boolean> {
  const rows = await tx
    .update(marketingCampaigns)
    .set({ plannedFor, updatedAt: now })
    .where(and(eq(marketingCampaigns.id, id), eq(marketingCampaigns.status, "DRAFT")))
    .returning({ id: marketingCampaigns.id });
  return rows.length > 0;
}

export async function deleteDraft(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx
    .delete(marketingCampaigns)
    .where(and(eq(marketingCampaigns.id, id), eq(marketingCampaigns.status, "DRAFT")))
    .returning({ id: marketingCampaigns.id });
  return rows.length > 0;
}

/**
 * Claims a draft for sending, before Resend is called: SENT now, or
 * SCHEDULED. Only one request wins, so two clicks never make two broadcasts.
 */
export async function claimSend(
  tx: Tx,
  id: string,
  s: {
    recipientCount: number;
    /** Who its text reaches; null when it has none. */
    textRecipientCount: number | null;
    scheduledAt: Date | null;
    now: Date;
  }
): Promise<boolean> {
  const rows = await tx
    .update(marketingCampaigns)
    .set({
      status: s.scheduledAt ? "SCHEDULED" : "SENT",
      recipientCount: s.recipientCount,
      textRecipientCount: s.textRecipientCount,
      scheduledAt: s.scheduledAt,
      sentAt: s.scheduledAt ? null : s.now,
      resendBroadcastId: null,
      updatedAt: s.now,
    })
    .where(and(eq(marketingCampaigns.id, id), eq(marketingCampaigns.status, "DRAFT")))
    .returning({ id: marketingCampaigns.id });
  return rows.length > 0;
}

/** The broadcast Resend made for a claimed send, and when its texts may follow (null: it has none). */
export async function setBroadcastId(
  tx: Tx,
  id: string,
  resendBroadcastId: string,
  textDueAt: Date | null,
  now: Date
): Promise<void> {
  await tx
    .update(marketingCampaigns)
    .set({ resendBroadcastId, textDueAt, updatedAt: now })
    .where(
      and(eq(marketingCampaigns.id, id), inArray(marketingCampaigns.status, ["SENT", "SCHEDULED"]))
    );
}

/** No more of a campaign's texts go. False when they were done already, or never due. */
export async function finishTexts(tx: Tx, id: string, now: Date): Promise<boolean> {
  const rows = await tx
    .update(marketingCampaigns)
    .set({ textFinishedAt: now })
    .where(
      and(
        eq(marketingCampaigns.id, id),
        isNotNull(marketingCampaigns.textDueAt),
        isNull(marketingCampaigns.textFinishedAt)
      )
    )
    .returning({ id: marketingCampaigns.id });
  return rows.length > 0;
}

const DRAFT_AGAIN = {
  status: "DRAFT" as const,
  resendBroadcastId: null,
  scheduledAt: null,
  sentAt: null,
  recipientCount: null,
  textRecipientCount: null,
  textDueAt: null,
  textFinishedAt: null,
};

/** A claimed send that Resend refused goes back to a draft. False when it has a broadcast. */
export async function releaseClaim(tx: Tx, id: string, now: Date): Promise<boolean> {
  const rows = await tx
    .update(marketingCampaigns)
    .set({ ...DRAFT_AGAIN, updatedAt: now })
    .where(
      and(
        eq(marketingCampaigns.id, id),
        inArray(marketingCampaigns.status, ["SENT", "SCHEDULED"]),
        isNull(marketingCampaigns.resendBroadcastId)
      )
    )
    .returning({ id: marketingCampaigns.id });
  return rows.length > 0;
}

/** A schedule cancelled in Resend goes back to an editable draft. False when it wasn't that schedule. */
export async function unschedule(
  tx: Tx,
  id: string,
  broadcastId: string,
  now: Date
): Promise<boolean> {
  const rows = await tx
    .update(marketingCampaigns)
    .set({ ...DRAFT_AGAIN, updatedAt: now })
    .where(
      and(
        eq(marketingCampaigns.id, id),
        eq(marketingCampaigns.status, "SCHEDULED"),
        eq(marketingCampaigns.resendBroadcastId, broadcastId)
      )
    )
    .returning({ id: marketingCampaigns.id });
  return rows.length > 0;
}

/** A campaign Resend sent to nobody goes back to a draft. False once anyone is known to have it. */
export async function undoFailedSend(
  tx: Tx,
  id: string,
  broadcastId: string,
  now: Date
): Promise<boolean> {
  const rows = await tx
    .update(marketingCampaigns)
    .set({ ...DRAFT_AGAIN, updatedAt: now })
    .where(
      and(
        eq(marketingCampaigns.id, id),
        inArray(marketingCampaigns.status, ["SENT", "SCHEDULED"]),
        eq(marketingCampaigns.resendBroadcastId, broadcastId),
        isNull(marketingCampaigns.deliveredCount)
      )
    )
    .returning({ id: marketingCampaigns.id });
  return rows.length > 0;
}

/**
 * What Resend says a campaign's broadcast has done, all of it at once. It isn't an edit, so
 * updated_at stays. False when that broadcast isn't its any more.
 */
export async function saveResults(
  tx: Tx,
  id: string,
  broadcastId: string,
  r: CampaignResults
): Promise<boolean> {
  const rows = await tx
    .update(marketingCampaigns)
    .set({
      deliveredCount: r.delivered,
      openedCount: r.opened,
      clickedCount: r.clicked,
      bouncedCount: r.bounced,
      complainedCount: r.complained,
      unsubscribedCount: r.unsubscribed,
      resultsAt: r.at,
    })
    .where(
      and(
        eq(marketingCampaigns.id, id),
        eq(marketingCampaigns.status, "SENT"),
        eq(marketingCampaigns.resendBroadcastId, broadcastId)
      )
    )
    .returning({ id: marketingCampaigns.id });
  return rows.length > 0;
}

/**
 * Resend sent a scheduled campaign: SENT, at Resend's time. False when it
 * isn't that schedule (any more).
 */
export async function markScheduledSent(
  tx: Tx,
  id: string,
  broadcastId: string,
  sentAt: Date,
  now: Date
): Promise<boolean> {
  const rows = await tx
    .update(marketingCampaigns)
    .set({ status: "SENT", sentAt, updatedAt: now })
    .where(
      and(
        eq(marketingCampaigns.id, id),
        eq(marketingCampaigns.status, "SCHEDULED"),
        eq(marketingCampaigns.resendBroadcastId, broadcastId)
      )
    )
    .returning({ id: marketingCampaigns.id });
  return rows.length > 0;
}
