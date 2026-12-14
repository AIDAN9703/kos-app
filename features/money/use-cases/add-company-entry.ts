import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { monthOf, teamToday, type LocalDate } from "@/shared/domain/local-time";
import type { CompanyCategory, CompanyEntryKind } from "@/shared/domain/values";
import { localDayWords, monthWords } from "@/shared/domain/when-words";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, RuleError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { formatCents } from "@/shared/money";
import { COMPANY_KIND_WORDS } from "../domain/company-words";
import { insertCompanyEntry, insertCompanyRecurring } from "../queries/company-entries.writes";

export interface AddCompanyEntryInput {
  kind: CompanyEntryKind;
  category: CompanyCategory;
  label: string;
  amountCents: number;
  /** Off: once, on `on`. On: every month from `on`'s month. */
  everyMonth: boolean;
  on: LocalDate;
}

/**
 * Other income or overhead, entered by a super admin (company:manage): once on a day, or
 * every month from a month. Never a day or month still to come on the team's calendar, so
 * nothing counts ahead of time.
 */
export const addCompanyEntry: UseCase<AddCompanyEntryInput, { id: string }> = async (
  ctx,
  input
) => {
  requireActorCan(ctx.actor, { company: ["manage"] });
  const { actorUserId } = actorFields(ctx.actor);
  if (!actorUserId) throw new AccessDenied("Income and overhead are entered by a signed-in admin.");
  if (input.on > teamToday(ctx.now)) {
    throw new RuleError([{ code: "ON", message: "That day hasn't happened yet.", hard: true }]);
  }

  const amount = {
    kind: input.kind,
    category: input.category,
    label: input.label,
    createdByUserId: actorUserId,
  };
  const said = `${COMPANY_KIND_WORDS[input.kind]} added: ${input.label}, ${formatCents(input.amountCents)}`;
  if (input.everyMonth) {
    const month = monthOf(input.on);
    const { id } = await insertCompanyRecurring(ctx.tx, {
      ...amount,
      monthlyCents: input.amountCents,
      startsOn: `${month}-01`,
    });
    await logEvent(ctx, {
      subjectUserId: actorUserId,
      type: EVENT_TYPES.COMPANY_ENTRY_ADDED,
      summary: `${said} every month from ${monthWords(month)}`,
      data: { companyRecurringId: id },
    });
    return { id };
  }

  const { id } = await insertCompanyEntry(ctx.tx, {
    ...amount,
    amountCents: input.amountCents,
    occurredOn: input.on,
  });
  await logEvent(ctx, {
    subjectUserId: actorUserId,
    type: EVENT_TYPES.COMPANY_ENTRY_ADDED,
    summary: `${said} on ${localDayWords(input.on, ctx.now)}`,
    data: { companyEntryId: id },
  });
  return { id };
};
