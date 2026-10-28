import { logEvent } from "@/features/history/log";
import { assertInquiryMove } from "@/features/inquiries/domain/inquiry-status";
import { LEAD_QUIET_DAYS, STALE_LEAD_WORDS, staleLeadWhy } from "@/features/inquiries/domain/stale-lead";
import { DEFAULT_TIMEZONE } from "@/features/trips/queries/trip-sql";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { localDate } from "@/shared/domain/local-time";
import { AccessDenied } from "@/shared/lib/errors";
import { trySavepoint, type Ctx, type UseCase } from "@/shared/lib/use-case";
import { getLeadActivity, staleLeadCandidates } from "../queries/lead-activity.reads";
import * as inquiryWrites from "../queries/inquiries.writes";

const DAY_MS = 86_400_000;

/** One lead, under its lock: closed when it's still stale (staleLeadWhy), else left alone. */
async function closeIfStale(ctx: Ctx, inquiryId: string): Promise<boolean> {
  const inquiry = await inquiryWrites.lockInquiry(ctx.tx, inquiryId);
  const activity = await getLeadActivity(ctx.tx, inquiryId);
  const why = activity ? staleLeadWhy(activity, ctx.now) : null;
  if (!why) return false;
  assertInquiryMove(inquiry.status, "CLOSED");
  const words = STALE_LEAD_WORDS[why];
  await inquiryWrites.updateInquiry(ctx.tx, inquiry.id, {
    status: "CLOSED",
    closedAt: ctx.now,
    closedByUserId: null,
    closeReason: "NO_ANSWER",
    closeNote: words.note,
    updatedAt: ctx.now,
  });
  await logEvent(ctx, {
    inquiryId: inquiry.id,
    type: EVENT_TYPES.INQUIRY_CLOSED,
    summary: words.summary,
    before: { status: inquiry.status },
    after: { status: "CLOSED", closeReason: "NO_ANSWER", why },
    data: { why, lastActivityAt: activity?.lastActivityAt.toISOString() ?? null },
  });
  return true;
}

/**
 * Job close-stale-leads (daily; PORTALS 10.1 row 5): every New or Replied
 * lead with nothing on it for 21 days, or whose fixed date passed with
 * nothing since, is closed with reason "no answer", and the timeline says
 * why (an Auto line). Each lead is re-checked under its lock in its own
 * savepoint, so staff acting on it meanwhile keeps it open; one that fails
 * is counted in `failed`. Like loseExpiredTrips, the batch is one
 * transaction.
 */
export const closeStaleLeads: UseCase<Record<string, never>, { closed: number; failed: number }> = async (ctx) => {
  if (ctx.actor.kind !== "CRON" && ctx.actor.kind !== "SYSTEM") {
    throw new AccessDenied("Only the scheduled job closes leads in bulk.", 403);
  }
  const candidates = await staleLeadCandidates(ctx.tx, {
    quietSince: new Date(ctx.now.getTime() - LEAD_QUIET_DAYS * DAY_MS),
    today: localDate(ctx.now, DEFAULT_TIMEZONE),
  });
  let closed = 0;
  let failed = 0;
  for (const c of candidates) {
    if (!staleLeadWhy(c, ctx.now)) continue;
    const r = await trySavepoint(ctx, (sp) => closeIfStale(sp, c.inquiryId));
    if (!r.ok) {
      failed += 1;
      console.error("[close-stale-leads]", c.inquiryId, r.error);
    } else if (r.value) closed += 1;
  }
  return { closed, failed };
};
