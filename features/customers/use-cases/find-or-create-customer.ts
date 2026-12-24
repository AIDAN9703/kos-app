import type { Queryable } from "@/database/client";
import { logEvent } from "@/features/history/log";
import { isSameNumber } from "@/features/marketing/domain/textable";
import {
  normalizeEmail,
  isRelayAddress,
  isStandInName,
  normalizePhone,
  phoneDigits,
} from "@/shared/domain/contact";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { blankToNull } from "@/shared/lib/utils/general-utils";
import type { ContactInput, CustomerRow, NewCustomer } from "../customer.types";
import { isListSource } from "../domain/list-only";
import * as customerReads from "../queries/customers.reads";
import * as customerWrites from "../queries/customers.writes";
import { isListOnlyCustomer } from "../queries/list-only.reads";
import { brokerOf, refuseOthersGuests } from "./broker-clients";
import { joinListRecord } from "./join-list-record";
import { applyConsent, type ConsentKind } from "./record-consent";

export interface FindOrCreateCustomerInput extends ContactInput {
  userId?: string | null;
  smsConsent?: { given: boolean; source: string };
  /** A yes to offers by text, from its own box (rule 14.9). It's for the phone on the form. */
  offerTextsConsent?: { given: boolean; source: string; agreedTo?: string };
  /**
   * A yes to marketing email from the news form (NEWS_FORM_CONSENT_SOURCE),
   * the only one that passes it. It's a note of when and how, and never lifts
   * an unsubscribe: anyone can type an address there. A booking or a lead form
   * passes none, since giving an email there needs no yes.
   */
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
 *
 * Someone found by email who is only an address on the mailing list (`listed`: no login, no trip,
 * no lead) gives way to a guest with this phone and no email yet: an address on the list never
 * stands in for someone who has been here before.
 */
export async function matchCustomer(
  q: Queryable,
  c: Pick<CleanContact, "email" | "digits">
): Promise<{ customer: CustomerRow; matchedBy: "EMAIL" | "PHONE"; listed: boolean } | null> {
  const byEmail = c.email ? await customerReads.findCustomerByEmail(q, c.email) : null;
  const listed =
    byEmail !== null && isListSource(byEmail.source) && (await isListOnlyCustomer(q, byEmail.id));
  if (c.digits && (!byEmail || listed)) {
    const byPhone = await customerReads.findCustomersByPhone(q, c.digits);
    const [only] = byPhone;
    if (
      byPhone.length === 1 &&
      only.id !== byEmail?.id &&
      (c.email === null || only.email === null)
    ) {
      return { customer: only, matchedBy: "PHONE", listed: false };
    }
  }
  return byEmail && { customer: byEmail, matchedBy: "EMAIL", listed };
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

/**
 * What a first form fills on someone who was only an address on the mailing
 * list: its blanks, and a name that only stands in for one (the start of
 * their email), as if the form had made them.
 */
function firstDetails(found: CustomerRow, c: CleanContact): Partial<NewCustomer> {
  const patch = blanksToFill(found, c);
  if (c.name && isStandInName(found.name, found.email)) patch.name = c.name;
  return patch;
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
 * gave: texts when the customer's phone is the one on the form, marketing
 * email when its email is. What they typed stays on the inquiry's event for
 * staff to review.
 *
 * One exception: someone found by email who is only an address on the mailing
 * list (isListOnly: no login, no trip, no lead). Their first form counts as a
 * new guest's would: it fills their blanks, and its phone and text consent are
 * theirs. They stay the same customer, from the same source, and an
 * unsubscribe stands. But when the phone is a guest's who has no email yet,
 * the form is that guest's: an address on the list never stands in for
 * someone who has been here before. Where the form may fill their email, the
 * list's record joins theirs (joinListRecord).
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
  let listed = false;
  if (!found) {
    const match = await matchCustomer(ctx.tx, c);
    if (match) ({ customer: found, matchedBy, listed } = match);
  }

  let customer: CustomerRow;
  let created = false;
  const trusted = ctx.actor.kind === "STAFF" || matchedBy === "USER";
  if (found) {
    // Locked, and the blanks read from the locked row: a concurrent fill can't be overwritten.
    customer = await customerWrites.lockCustomer(ctx.tx, found.id);
    const firstForm =
      matchedBy === "EMAIL" && listed && (await isListOnlyCustomer(ctx.tx, customer.id));
    let patch = firstForm ? firstDetails(customer, c) : trusted ? blanksToFill(customer, c) : {};
    // A filled-in email must still be free: another customer may hold it when we matched by user or phone.
    if (patch.email) {
      const join = await joinListRecord(ctx, customer, patch.email);
      if (join.address === "TAKEN") delete patch.email;
      if (join.address === "JOINED") patch = { ...join.patch, ...patch };
    }
    if (Object.keys(patch).length > 0) {
      await customerWrites.updateCustomer(ctx.tx, customer.id, { ...patch, updatedAt: ctx.now });
      if (firstForm) customer = { ...customer, ...patch };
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

  const consents: { kind: ConsentKind; source: string; phone?: string; agreedTo?: string }[] = [];
  if (input.smsConsent?.given) consents.push({ kind: "SMS", source: input.smsConsent.source });
  if (input.offerTextsConsent?.given && c.phone) {
    const { source, agreedTo } = input.offerTextsConsent;
    consents.push({ kind: "SMS_MARKETING", source, phone: c.phone, agreedTo });
  }
  if (input.marketingConsent?.given) {
    consents.push({ kind: "MARKETING_EMAIL", source: input.marketingConsent.source });
  }
  for (const consent of consents) {
    const forTheirAddress =
      consent.kind === "MARKETING_EMAIL"
        ? c.email !== null && customer.email === c.email
        : isSameNumber(customer.phone, c.phone);
    if (!trusted && !created && !forTheirAddress) continue;
    // Re-read under the lock: the row may have just been filled in, or changed by the consent before.
    const current = await customerWrites.lockCustomer(ctx.tx, customer.id);
    await applyConsent(ctx, current, { ...consent, given: true });
  }
  return { customerId: customer.id, created, matchedBy };
};
