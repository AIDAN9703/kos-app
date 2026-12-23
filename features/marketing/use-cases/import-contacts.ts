import { ADDED_SOURCE } from "@/features/customers/domain/list-only";
import {
  insertNewByEmail,
  lockCustomersByEmail,
  lockEmails,
} from "@/features/customers/queries/mailing-list.writes";
import { recordConsent } from "@/features/customers/use-cases";
import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { AccessDenied, UserFacingError } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import { importedName, importSource } from "../domain/lists";
import { hasUnsubscribed, type WhyNotMailed } from "../domain/mailable";
import type { ImportedContact } from "../lib/contact-import";
import type { ImportMode } from "../lib/import-file";
import type { AddPersonOutcome, ImportOutcome } from "../marketing.types";
import { leftOutByEmail, marketingStanding } from "../queries/contacts.reads";
import { requireMarketing } from "./campaign-drafts";

/** The staff member doing it: only staff add people, whoever else holds marketing:send. */
function staffIdOf(ctx: Ctx): string {
  requireMarketing(ctx);
  if (ctx.actor.kind !== "STAFF") throw new AccessDenied();
  return ctx.actor.userId;
}

/** Holds these addresses, so a booking or a second file can't make the same person meanwhile. */
const holdEmails = (ctx: Ctx, people: ImportedContact[]) =>
  lockEmails(
    ctx.tx,
    people.map((p) => p.email)
  );

/** Adds these people as customers from `source`, and returns the ones KOS didn't have. */
async function addNew(ctx: Ctx, people: ImportedContact[], source: string) {
  if (people.length === 0) return [];
  return insertNewByEmail(
    ctx.tx,
    people.map((p) => ({
      name: importedName(p),
      email: p.email,
      source,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    }))
  );
}

interface ImportContactsInput {
  mode: ImportMode;
  /** The list's name, already checked (checkImportListName). */
  list: string;
  /** Addresses already cleaned (checkImportAddress), each once. */
  people: ImportedContact[];
}

/**
 * One batch of a file of people (rule 14.2). Someone new becomes a customer
 * from `import:<list>`, with no login. Safe to repeat: the same file again
 * changes nothing, so an import that stopped part way is simply run again.
 *
 * - ADD: new people join the mailing list, except the ones the rule would
 *   leave out (a captain's or a staff address, a deactivated login), who are
 *   counted and not added. Everyone already in KOS stays exactly as they
 *   are: their name, their list, and an unsubscribe.
 * - OPT_OUT: everyone in it is unsubscribed, through recordConsent, so each
 *   has it in their history. Someone new goes in too: a later list, a form
 *   or a booking then finds that they asked not to be emailed.
 *
 * History gets one line per batch on the staff member, with how many and
 * which list, never the addresses.
 */
export const importContacts: UseCase<ImportContactsInput, ImportOutcome> = async (ctx, input) => {
  const staffId = staffIdOf(ctx);
  const source = importSource(input.list);
  await holdEmails(ctx, input.people);

  if (input.mode === "ADD") {
    const leftOut = await leftOutByEmail(
      ctx.tx,
      input.people.map((p) => p.email)
    );
    const people = input.people.filter((p) => !leftOut.has(p.email));
    const added = await addNew(ctx, people, source);
    if (added.length > 0) {
      await logEvent(ctx, {
        subjectUserId: staffId,
        type: EVENT_TYPES.LIST_PEOPLE_ADDED,
        summary: `Added ${added.length.toLocaleString("en-US")} to the mailing list from a file: ${input.list}`,
        data: { list: source, added: added.length },
      });
    }
    return {
      changed: added.length,
      unchanged: people.length - added.length,
      leftOut: leftOut.size,
    };
  }

  await addNew(ctx, input.people, source);
  const known = await lockCustomersByEmail(
    ctx.tx,
    input.people.map((p) => p.email)
  );
  const toUnsubscribe = known.filter((c) => !hasUnsubscribed(c));
  for (const { id } of toUnsubscribe) {
    await recordConsent(ctx, {
      customerId: id,
      kind: "MARKETING_EMAIL",
      given: false,
      source,
    });
  }
  return {
    changed: toUnsubscribe.length,
    unchanged: known.length - toUnsubscribe.length,
    leftOut: 0,
  };
};

/** Why someone staff just added would get nothing: they are left out of the list altogether. */
const CANT_ADD: Partial<Record<WhyNotMailed, string>> = {
  WORKS_WITH_KOS:
    "This contact works with KOS and can't be added. News can be turned on in their profile.",
  DEACTIVATED: "This contact's login is deactivated, so it can't be added.",
};

/**
 * Add contacts, a single one (rule 14.2). Someone new joins the list "Added
 * manually". Someone already in KOS is left as they are, and the
 * answer says where they stand: on the list, unsubscribed (which staff can't
 * undo), or left out by the rule. A new address the rule leaves out (a
 * captain's login) isn't added at all.
 */
export const addToMailingList: UseCase<
  { email: string; name: string | null },
  AddPersonOutcome
> = async (ctx, input) => {
  staffIdOf(ctx);
  const person = { email: input.email, firstName: input.name, lastName: null };
  await holdEmails(ctx, [person]);
  const [added] = await addNew(ctx, [person], ADDED_SOURCE);

  if (added) {
    const whyNot = (await marketingStanding(ctx.tx, added.id))?.whyNot ?? null;
    if (whyNot) {
      throw new UserFacingError(
        CANT_ADD[whyNot] ?? "This contact can't be added to the mailing list."
      );
    }
    await logEvent(ctx, {
      customerId: added.id,
      type: EVENT_TYPES.LIST_PEOPLE_ADDED,
      summary: "Added to the mailing list by hand",
      data: { list: ADDED_SOURCE },
    });
    return { result: "ADDED" };
  }

  const [known] = await lockCustomersByEmail(ctx.tx, [input.email]);
  if (!known) throw new UserFacingError("Couldn't add the contact. Try again.");
  if (hasUnsubscribed(known)) {
    return { result: "UNSUBSCRIBED", at: known.marketingUnsubscribedAt };
  }
  const whyNot = (await marketingStanding(ctx.tx, known.id))?.whyNot ?? null;
  return whyNot ? { result: "LEFT_OUT", whyNot } : { result: "ALREADY_ON" };
};
