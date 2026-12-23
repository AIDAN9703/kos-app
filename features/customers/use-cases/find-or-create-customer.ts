import type { Queryable } from "@/database/client";
import { logEvent } from "@/features/history/log";
import {
  normalizeEmail,
  isRelayAddress,
  normalizePhone,
  phoneDigits,
} from "@/shared/domain/contact";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { blankToNull } from "@/shared/lib/utils/general-utils";
import type { ContactInput, CustomerRow, NewCustomer } from "../customer.types";
import * as customerReads from "../queries/customers.reads";
import * as customerWrites from "../queries/customers.writes";
import { brokerOf, refuseOthersGuests } from "./broker-clients";
import { applyConsent } from "./record-consent";

export interface FindOrCreateCustomerInput extends ContactInput {
  userId?: string | null;
  smsConsent?: { given: boolean; source: string };
  marketingConsent?: { given: boolean; source: string };
}

/** How an existing customer was found: by the user's own login, by email, or by phone alone. */
export type CustomerMatch = "USER" | "EMAIL" | "PHONE";

/** The contact as it will be stored: trimmed, the email lowercased, a relay address set apart. */
export interface CleanContact {
  name: string;
  email: string | null;
  relayEmail: string | null;
  phone: string | null;
  digits: string | null;
  socialHandle: string | null;
  company: string | null;
}

/** A relay address given as the email moves to relayEmail: it is never matched on. */
export function cleanContact(input: ContactInput): CleanContact {
  const email = normalizeEmail(input.email);
  const relayGiven = normalizeEmail(input.relayEmail);
  const emailIsRelay = email !== null && isRelayAddress(email);
  const phone = normalizePhone(input.phone);
  return {
    name: input.name.trim(),
    email: emailIsRelay ? null : email,
    relayEmail: relayGiven ?? (emailIsRelay ? email : null),
    phone,
    digits: phoneDigits(phone),
    socialHandle: blankToNull(input.socialHandle),
    company: blankToNull(input.company),
  };
}

/**
 * The customer these cleaned details already are (rule 2.1): the one with the email, else the only
 * one with the phone's digits, and never one that belongs to a different email. Null: a new guest.
 */
export async function matchCustomer(
  q: Queryable,
  c: Pick<CleanContact, "email" | "digits">
): Promise<{ customer: CustomerRow; matchedBy: "EMAIL" | "PHONE" } | null> {
  const byEmail = c.email ? await customerReads.findCustomerByEmail(q, c.email) : null;
  if (byEmail) return { customer: byEmail, matchedBy: "EMAIL" };
  const byPhone = c.digits ? await customerReads.findCustomersByPhone(q, c.digits) : [];
  if (byPhone.length !== 1 || (c.email !== null && byPhone[0].email !== null)) return null;
  return { customer: byPhone[0], matchedBy: "PHONE" };
}

/** The blanks this contact can fill on an existing customer. Nothing set is ever overwritten. */
function blanksToFill(found: CustomerRow, c: CleanContact): Partial<NewCustomer> {
  const patch: Partial<NewCustomer> = {};
  if (!found.name.trim() && c.name) patch.name = c.name;
  if (found.email === null && c.email !== null) patch.email = c.email;
  if (found.phone === null && c.phone !== null) patch.phone = c.phone;
  if (found.relayEmail === null && c.relayEmail !== null) patch.relayEmail = c.relayEmail;
  if (found.socialHandle === null && c.socialHandle !== null) patch.socialHandle = c.socialHandle;
  if (found.company === null && c.company !== null) patch.company = c.company;
  return patch;
}

/** A US number matches with or without its leading 1, as findCustomersByPhone matches. */
function samePhone(stored: string | null, digits: string | null): boolean {
  const s = phoneDigits(stored);
  if (s === null || digits === null) return false;
  const us = (d: string) => (d.length === 11 && d.startsWith("1") ? d.slice(1) : d);
  return us(s) === us(digits);
}

/**
 * The customer for these contact details (rule 2.1): the user's own customer
 * when a userId is given; else the one with this (non-relay) email; else the
 * only one with these phone digits; else a new one.
 *
 * Who may change an existing customer here: staff (a broker only their own
 * clients: anyone else's email or phone is refused, refuseOthersGuests), and
 * the customer's own user (matched by userId). They fill its blanks, never
 * overwrite, and record the consent given. Anyone else, such as a public
 * form (SYSTEM) whose sender proved nothing, only finds the customer: typing
 * someone's email must not set their phone, nor consent to texts on a phone
 * the sender didn't give. Their consent counts only for the address they
 * gave: SMS when the customer's phone is the one on the form, marketing when
 * its email is. What they typed stays on the inquiry's event for staff to
 * review.
 *
 * A user is linked only on a new customer: an existing customer joins a user
 * through a verified email (linkCustomerToUser). Consent not given withdraws
 * nothing. A new customer a broker adds is their client, linked to their
 * broker record. `matchedBy` says how an existing one was found (null: new).
 */
export const findOrCreateCustomer: UseCase<
  FindOrCreateCustomerInput,
  { customerId: string; created: boolean; matchedBy: CustomerMatch | null }
> = async (ctx, input) => {
  if (ctx.actor.kind === "GUEST" && input.userId && input.userId !== ctx.actor.userId) {
    throw new AccessDenied(undefined, 403);
  }
  const c = cleanContact(input);
  if (!c.name && !c.email && !c.relayEmail && !c.phone) {
    throw new InvalidFields({ name: ["Give at least a name, an email or a phone number."] });
  }

  // One request at a time per email and per phone, so the same person isn't
  // created twice. Always email first, then phone, so two requests never wait
  // on each other in opposite order.
  if (c.email) await customerWrites.lockContactKey(ctx.tx, `email:${c.email}`);
  if (c.digits) await customerWrites.lockContactKey(ctx.tx, `phone:${c.digits}`);
  const broker = brokerOf(ctx.actor);
  if (broker) await refuseOthersGuests(ctx.tx, broker, c);

  let found: CustomerRow | null = null;
  let matchedBy: CustomerMatch | null = null;
  if (input.userId) {
    found = await customerReads.findCustomerByUser(ctx.tx, input.userId);
    if (found) matchedBy = "USER";
  }
  if (!found) {
    const match = await matchCustomer(ctx.tx, c);
    if (match) ({ customer: found, matchedBy } = match);
  }

  let customer: CustomerRow;
  let created = false;
  const trusted = ctx.actor.kind === "STAFF" || matchedBy === "USER";
  if (found) {
    // Locked, and the blanks read from the locked row: a concurrent fill can't be overwritten.
    customer = await customerWrites.lockCustomer(ctx.tx, found.id);
    const patch = trusted ? blanksToFill(customer, c) : {};
    // A filled-in email must still be free (another customer may hold it when we matched by user).
    if (patch.email && customer.userId !== null) {
      const holder = await customerReads.findCustomerByEmail(ctx.tx, patch.email);
      if (holder && holder.id !== customer.id) delete patch.email;
    }
    if (Object.keys(patch).length > 0) {
      await customerWrites.updateCustomer(ctx.tx, customer.id, { ...patch, updatedAt: ctx.now });
    }
  } else {
    const record = broker ? await customerReads.getOwnBrokerRecord(ctx.tx, broker) : null;
    customer = await customerWrites.insertCustomer(ctx.tx, {
      name: c.name || c.email?.split("@")[0] || "Guest",
      email: c.email,
      relayEmail: c.relayEmail,
      phone: c.phone,
      socialHandle: c.socialHandle,
      company: c.company,
      userId: input.userId ?? null,
      brokerId: record?.id ?? null,
      source: input.source,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    });
    created = true;
    if (record) {
      await logEvent(ctx, {
        customerId: customer.id,
        type: EVENT_TYPES.CUSTOMER_BROKER_SET,
        summary: `Client of ${record.name}`,
        before: { brokerId: null },
        after: { brokerId: record.id },
      });
    }
  }

  const consents: { kind: "SMS" | "MARKETING_EMAIL"; source: string }[] = [];
  if (input.smsConsent?.given) consents.push({ kind: "SMS", source: input.smsConsent.source });
  if (input.marketingConsent?.given) {
    consents.push({ kind: "MARKETING_EMAIL", source: input.marketingConsent.source });
  }
  for (const consent of consents) {
    const forTheirAddress =
      consent.kind === "SMS"
        ? samePhone(customer.phone, c.digits)
        : c.email !== null && customer.email === c.email;
    if (!trusted && !created && !forTheirAddress) continue;
    // Re-read under the lock: the row may have just been filled in, or changed by the consent before.
    const current = await customerWrites.lockCustomer(ctx.tx, customer.id);
    await applyConsent(ctx, current, { ...consent, given: true });
  }
  return { customerId: customer.id, created, matchedBy };
};
