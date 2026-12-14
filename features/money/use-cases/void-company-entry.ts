import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { formatCents } from "@/shared/money";
import { COMPANY_KIND_WORDS } from "../domain/company-words";
import { getCompanyEntry } from "../queries/company-entries.reads";
import { insertCompanyEntryVoid } from "../queries/company-entries.writes";

/**
 * Removes a one-off entry entered by mistake (company:manage), with a void row: the entry
 * negated on its day, pointing at it. The entry is never edited or deleted. One already
 * removed is left as it is, so a double click records one void.
 */
export const voidCompanyEntry: UseCase<{ entryId: string; reason: string }, void> = async (
  ctx,
  input
) => {
  requireActorCan(ctx.actor, { company: ["manage"] });
  const { actorUserId } = actorFields(ctx.actor);
  if (!actorUserId) throw new AccessDenied("Income and overhead are removed by a signed-in admin.");
  const entry = await getCompanyEntry(ctx.tx, input.entryId);
  if (!entry) throw new AccessDenied("That entry doesn't exist.", 404);

  const voided = await insertCompanyEntryVoid(ctx.tx, {
    entryId: entry.id,
    reason: input.reason,
    createdByUserId: actorUserId,
  });
  if (!voided) return;
  await logEvent(ctx, {
    subjectUserId: actorUserId,
    type: EVENT_TYPES.COMPANY_ENTRY_VOIDED,
    summary: `${COMPANY_KIND_WORDS[entry.kind]} removed: ${entry.label}, ${formatCents(entry.amountCents)} (${input.reason})`,
    data: { companyEntryId: entry.id, voidEntryId: voided.id },
  });
};
