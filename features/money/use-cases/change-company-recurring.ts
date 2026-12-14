import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { monthOf, teamToday, type LocalMonth } from "@/shared/domain/local-time";
import { monthWords } from "@/shared/domain/when-words";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, RuleError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { formatCents } from "@/shared/money";
import { COMPANY_KIND_WORDS } from "../domain/company-words";
import { getCompanyRecurring } from "../queries/company-entries.reads";
import { endCompanyRecurring, insertCompanyRecurring } from "../queries/company-entries.writes";

export interface ChangeCompanyRecurringInput {
  id: string;
  fromMonth: LocalMonth;
  /** The new amount from `fromMonth`; null ends it there. */
  monthlyCents: number | null;
}

/**
 * Changes a monthly amount from a month, or ends it (company:manage). The amount itself is
 * never changed: the row ends at that month and, with a new amount, another starts there
 * with the same kind, category and label, so past months keep what was true then. Ending
 * it from its first month makes it count in no month. The same end asked again is left as
 * it is; a different month for one that already has an end is refused.
 */
export const changeCompanyRecurring: UseCase<ChangeCompanyRecurringInput, void> = async (
  ctx,
  input
) => {
  requireActorCan(ctx.actor, { company: ["manage"] });
  const { actorUserId } = actorFields(ctx.actor);
  if (!actorUserId) throw new AccessDenied("Income and overhead are changed by a signed-in admin.");

  const endsOn = `${input.fromMonth}-01`;
  const ended = await endCompanyRecurring(ctx.tx, input.id, endsOn);
  if (!ended) {
    const row = await getCompanyRecurring(ctx.tx, input.id);
    if (!row) throw new AccessDenied("That monthly amount doesn't exist.", 404);
    // The same end again is a repeat (a double click). Any other month would be lost silently.
    if (row.endsOn === endsOn) return;
    const start = monthOf(row.startsOn);
    const message =
      row.endsOn !== null
        ? `It already has an end, from ${monthWords(monthOf(row.endsOn))}.`
        : `It ${start > monthOf(teamToday(ctx.now)) ? "starts" : "started"} in ${monthWords(start)}: pick that month or later.`;
    throw new RuleError([{ code: "FROM_MONTH", message, hard: true }]);
  }

  const next =
    input.monthlyCents === null
      ? null
      : await insertCompanyRecurring(ctx.tx, {
          kind: ended.kind,
          category: ended.category,
          label: ended.label,
          monthlyCents: input.monthlyCents,
          startsOn: endsOn,
          createdByUserId: actorUserId,
        });
  const from = monthWords(input.fromMonth);
  await logEvent(ctx, {
    subjectUserId: actorUserId,
    type: EVENT_TYPES.COMPANY_RECURRING_CHANGED,
    summary:
      input.monthlyCents === null
        ? `${COMPANY_KIND_WORDS[ended.kind]} ended: ${ended.label}, from ${from}`
        : `${COMPANY_KIND_WORDS[ended.kind]} changed: ${ended.label}, ${formatCents(ended.monthlyCents)} → ${formatCents(input.monthlyCents)} a month from ${from}`,
    before: { monthlyCents: ended.monthlyCents, endsOn: null },
    after: { monthlyCents: input.monthlyCents, endsOn },
    data: { companyRecurringId: ended.id, nextCompanyRecurringId: next?.id ?? null },
  });
};
