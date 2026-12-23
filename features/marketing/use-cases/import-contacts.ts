import { recordConsent } from "@/features/customers/use-cases";
import * as customerReads from "@/features/customers/queries/customers.reads";
import * as customerWrites from "@/features/customers/queries/customers.writes";
import { logEvent } from "@/features/history/log";
import { isRelayAddress, normalizeEmail } from "@/shared/domain/contact";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { UseCase } from "@/shared/lib/use-case";
import { importConsentSource, importedName, importSource, marketingStatus } from "../domain/lists";
import type { ImportOutcome } from "../marketing.types";
import { requireMarketing } from "./campaign-drafts";

interface ImportContactsInput {
  /** The list's name, already checked (checkImportListName). */
  list: string;
  /** How these people agreed to marketing email, in the team's words. */
  how: string;
  /** When they agreed, in the team's words ("Mar 2026", "2023 to 2025"). */
  when: string;
  contacts: { email: string; firstName: string | null; lastName: string | null }[];
}

/**
 * One batch of an imported list (rule 14.2). Imports are the only way people
 * join the list in bulk; nothing is added automatically.
 * - A new address becomes a customer from `import:<list>`, subscribed, with
 *   the consent's how and when in the team's words (the source). Its time is
 *   the import's, so an unsubscribe recorded before it stays older.
 * - A customer with no marketing record (a past guest, a lead) gets that
 *   marketing-email consent recorded, and nothing else about them changes.
 *   marketing:send is enough for it (recordConsent), so the Marketing level's
 *   batch doesn't stop at someone KOS already knows.
 * - A customer who unsubscribed stays unsubscribed: an import never signs
 *   anyone up again. One already subscribed is left as they are.
 * People already in KOS keep their list (customer.source): only new ones join
 * this one. Safe to repeat: a second run finds everyone subscribed.
 */
export const importContacts: UseCase<ImportContactsInput, ImportOutcome> = async (ctx, input) => {
  requireMarketing(ctx);
  const source = importSource(input.list);
  const consentSource = importConsentSource(input.list, input.how, input.when);
  const outcome: ImportOutcome = {
    added: 0,
    subscribed: 0,
    alreadySubscribed: 0,
    keptUnsubscribed: 0,
    skipped: 0,
  };
  const seen = new Set<string>();

  for (const contact of input.contacts) {
    const email = normalizeEmail(contact.email);
    if (!email || isRelayAddress(email)) {
      outcome.skipped += 1;
      continue;
    }
    if (seen.has(email)) continue;
    seen.add(email);

    // The same lock findOrCreateCustomer takes, so a booking at the same moment can't create them twice.
    await customerWrites.lockContactKey(ctx.tx, `email:${email}`);
    const found = await customerReads.findCustomerByEmail(ctx.tx, email);
    if (!found) {
      const created = await customerWrites.insertCustomer(ctx.tx, {
        name: importedName({ email, firstName: contact.firstName, lastName: contact.lastName }),
        email,
        source,
        marketingConsentAt: ctx.now,
        marketingConsentSource: consentSource,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      });
      await logEvent(ctx, {
        customerId: created.id,
        type: EVENT_TYPES.CONSENT_CHANGED,
        summary: "Marketing email: consent given",
        after: { marketingConsentAt: ctx.now, marketingConsentSource: consentSource },
        data: { kind: "MARKETING_EMAIL", given: true, source: consentSource, list: source },
      });
      outcome.added += 1;
      continue;
    }

    const customer = await customerWrites.lockCustomer(ctx.tx, found.id);
    switch (marketingStatus(customer)) {
      case "SUBSCRIBED":
        outcome.alreadySubscribed += 1;
        break;
      case "UNSUBSCRIBED":
        outcome.keptUnsubscribed += 1;
        break;
      case "NONE":
        await recordConsent(ctx, {
          customerId: customer.id,
          kind: "MARKETING_EMAIL",
          given: true,
          source: consentSource,
        });
        outcome.subscribed += 1;
        break;
    }
  }
  return outcome;
};
