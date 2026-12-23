import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { AccessDenied, UserFacingError } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { maskEmail } from "../domain/lists";
import * as contactReads from "../queries/contacts.reads";
import type { ContactRow, ContactsFilter } from "../queries/contacts.reads";
import { requireMarketing } from "./campaign-drafts";

/**
 * The most contacts one CSV holds: about 4 MB at the longest lines, under what
 * one response can carry. A bigger mailing list is exported a list at a time.
 */
export const EXPORT_MAX = 15_000;

/** "1 person", "1,204 people". */
const peopleWord = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "person" : "people"}`;

/**
 * The filter as history keeps it: which list (customer.source, since a list's
 * name on screen can change) and view, and the search, with any address in it
 * masked ("ro…@example.com"), so the log holds none.
 */
function filterRecord(f: ContactsFilter): Record<string, string | null> {
  const search = f.text?.trim() || null;
  return {
    search: search && search.includes("@") ? maskEmail(search) : search,
    list: f.source || null,
    show: f.filter ?? null,
  };
}

/**
 * Mailing list > Export contacts (marketing:send): everyone the screen's
 * filter shows, in its order, and a history line on the staff member who
 * downloaded it (the list has no event column) with how many and which
 * filter, never the addresses. More than EXPORT_MAX is refused, in words
 * that say to narrow it.
 */
export const exportMailingList: UseCase<ContactsFilter, ContactRow[]> = async (ctx, input) => {
  requireMarketing(ctx);
  if (ctx.actor.kind !== "STAFF") throw new AccessDenied();
  const rows = await contactReads.contactsForExport(ctx.tx, { ...input, max: EXPORT_MAX });
  if (rows.length > EXPORT_MAX) {
    throw new UserFacingError(
      `Exports are limited to ${EXPORT_MAX.toLocaleString("en-US")} contacts. Filter by list, then export each one.`
    );
  }
  await logEvent(ctx, {
    subjectUserId: ctx.actor.userId,
    type: EVENT_TYPES.MAILING_LIST_EXPORTED,
    summary: `Downloaded the mailing list: ${peopleWord(rows.length)}`,
    data: { rows: rows.length, filter: filterRecord(input) },
  });
  return rows;
};
