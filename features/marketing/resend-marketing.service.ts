import "server-only";

import type { ErrorResponse } from "resend";
import { getResend } from "@/shared/lib/services/resend.client";
import { AUDIENCE_ALL, isOurSegment, resendNameParts, segmentName } from "./domain/lists";
import { MARKETING_FROM, MARKETING_REPLY_TO, marketingIsProduction } from "./marketing.config";

/**
 * Resend's side of marketing: contacts, segments (one per list, plus
 * everyone), broadcasts, test sends. Resend sends the broadcasts and runs the
 * unsubscribe link and preference page. No database here: the flows record
 * what these calls return.
 */

/** A Resend call that failed. `retryable` (rate limit, outage) means stop and try the next run. */
export class ResendCallError extends Error {
  constructor(
    what: string,
    readonly statusCode: number | null,
    message: string
  ) {
    super(`Resend ${what} failed: ${message}`);
    this.name = "ResendCallError";
  }

  get retryable(): boolean {
    return this.statusCode === null || this.statusCode === 429 || this.statusCode >= 500;
  }
}

/**
 * Resend didn't say whether it took the broadcast (no answer, or a 5xx): it
 * may already be going out, so the campaign must not become a draft again.
 */
export class BroadcastOutcomeUnknownError extends ResendCallError {
  constructor(statusCode: number | null, message: string) {
    super("sending the campaign", statusCode, message);
    this.name = "BroadcastOutcomeUnknownError";
  }
}

function fail(what: string, error: ErrorResponse | null): never {
  throw new ResendCallError(what, error?.statusCode ?? null, error?.message ?? "no response");
}

const isNotFound = (error: ErrorResponse | null) =>
  error?.statusCode === 404 || error?.name === "not_found";
const isAlreadyThere = (error: ErrorResponse | null) =>
  error?.statusCode === 409 || /exist|already/i.test(error?.message ?? "");
/** Resend refused the address itself (malformed, say). 401 and 403 are a setup problem, not this. */
const isRefusedAddress = (error: ErrorResponse | null) =>
  error?.statusCode === 400 ||
  error?.statusCode === 422 ||
  error?.name === "validation_error" ||
  error?.name === "invalid_parameter";

const sameAddress = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Resend allows 10 requests a second for the whole team, booking emails
 * included: marketing calls go at most one per 130 ms.
 */
const MIN_CALL_GAP_MS = 130;
let lastCallAt = 0;
async function pace(): Promise<void> {
  const wait = lastCallAt + MIN_CALL_GAP_MS - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastCallAt = Date.now();
}

const segmentIds = new Map<string, string>();

/** The id of the Resend segment with this name, or null when Resend has none. */
async function findSegment(name: string): Promise<string | null> {
  const known = segmentIds.get(name);
  if (known) return known;
  let after: string | undefined;
  do {
    await pace();
    const { data, error } = await getResend().segments.list(
      after ? { limit: 100, after } : { limit: 100 }
    );
    if (!data) fail("listing segments", error);
    data.data.forEach((s) => segmentIds.set(s.name, s.id));
    after = data.has_more ? data.data[data.data.length - 1]?.id : undefined;
  } while (after && !segmentIds.has(name));
  return segmentIds.get(name) ?? null;
}

/** The Resend segment for an audience (ALL or a source), created the first time it's needed. */
async function segmentFor(audience: string): Promise<string> {
  const name = segmentName(audience, marketingIsProduction());
  const found = await findSegment(name);
  if (found) return found;
  await pace();
  const { data, error } = await getResend().segments.create({ name });
  if (!data) fail("creating a segment", error);
  segmentIds.set(name, data.id);
  return data.id;
}

interface FoundContact {
  id: string;
  email: string;
  unsubscribed: boolean;
}

/** The contact as Resend has it, or null when it has no such contact. */
async function findContact(
  select: { id: string } | { email: string }
): Promise<FoundContact | null> {
  await pace();
  const { data, error } = await getResend().contacts.get(select);
  if (data) return { id: data.id, email: data.email, unsubscribed: data.unsubscribed };
  if (isNotFound(error)) return null;
  fail("reading a contact", error);
}

/**
 * Deletes a contact whose address the customer no longer has (Resend can't
 * change a contact's email). Its webhook echo names an address no customer
 * has, so it changes nothing here; a later customer with that address starts
 * fresh rather than inheriting it.
 */
async function retireContact(id: string): Promise<void> {
  await pace();
  const { error } = await getResend().contacts.remove({ id });
  if (error && !isNotFound(error)) fail("removing an old address", error);
}

interface PushContact {
  email: string;
  name: string;
  /** customer.source: the list whose segment they're in, with everyone. */
  source: string;
  resendContactId: string | null;
  /**
   * Subscribed again after an unsubscribe KOS recorded (consent newer than
   * it). Resend still shows that old unsubscribe, which this push may lift.
   */
  reconsented: boolean;
}

export interface PushOutcome {
  /** Resend's id for the contact, or null when Resend has none. */
  resendContactId: string | null;
  /** Subscribed here, unsubscribed (or deleted) in Resend: nothing was pushed. */
  unsubscribedInResend: boolean;
}

/**
 * Brings Resend's copy of someone who gets marketing email up to date (rule
 * 14.2).
 * - Resend is read first. A contact Resend has unsubscribed (a click in a
 *   dashboard send, a missed webhook), or one deleted there, is never
 *   subscribed again from here, unless KOS recorded that unsubscribe and the
 *   person agreed again since (`reconsented`). Otherwise the outcome says so
 *   and the flow records the unsubscribe. A contact Resend lets us subscribe
 *   is updated, or created, and is in Everyone and its list either way.
 * - The customer's email changed since the contact was made: Resend can't
 *   change a contact's address, so the old contact is deleted and the new
 *   address is found or created as above. An unsubscribe on the old contact
 *   still counts, unless they agreed again since.
 */
export async function pushContact(c: PushContact): Promise<PushOutcome> {
  const names = resendNameParts(c.name, c.email);
  const contacts = getResend().contacts;

  let existing = await findContact(
    c.resendContactId ? { id: c.resendContactId } : { email: c.email }
  );
  if (c.resendContactId && existing && !sameAddress(existing.email, c.email)) {
    // Their email changed in KOS (a typo fixed, say). An unsubscribe under the old one still stands.
    if (existing.unsubscribed && !c.reconsented) {
      return { resendContactId: existing.id, unsubscribedInResend: true };
    }
    await retireContact(existing.id);
    c = { ...c, resendContactId: null };
    existing = await findContact({ email: c.email });
  }
  if (c.resendContactId && !existing) {
    // Ours once, deleted in Resend since: the webhook counts that as an unsubscribe, and so does this.
    if (!c.reconsented) return { resendContactId: null, unsubscribedInResend: true };
    // They agreed again after it: start over from the address.
    c = { ...c, resendContactId: null };
    existing = await findContact({ email: c.email });
  }
  if (existing) return resubscribeExisting(c, existing, names);

  const segments = [{ id: await segmentFor(AUDIENCE_ALL) }, { id: await segmentFor(c.source) }];
  await pace();
  const { data, error } = await contacts.create({
    email: c.email,
    firstName: names.firstName ?? undefined,
    lastName: names.lastName ?? undefined,
    unsubscribed: false,
    segments,
  });
  if (data) return { resendContactId: data.id, unsubscribedInResend: false };
  if (isAlreadyThere(error)) {
    // Created a moment ago somewhere else: read it, then treat it as one Resend already had.
    const now = await findContact({ email: c.email });
    if (now) return resubscribeExisting({ ...c, resendContactId: null }, now, names);
  }
  fail("creating a contact", error);
}

/** A subscribed customer Resend already has: never over an unsubscribe KOS didn't see. */
async function resubscribeExisting(
  c: PushContact,
  existing: FoundContact,
  names: { firstName: string | null; lastName: string | null }
): Promise<PushOutcome> {
  if (existing.unsubscribed && !c.reconsented) {
    return { resendContactId: existing.id, unsubscribedInResend: true };
  }
  const contacts = getResend().contacts;
  await pace();
  const { data, error } = await contacts.update({
    id: existing.id,
    unsubscribed: false,
    firstName: names.firstName,
    lastName: names.lastName,
  });
  if (!data) fail("updating a contact", error);
  // Resend having them doesn't put them on our lists: they may come from its dashboard, or have
  // been taken off before. Adding someone who is there already changes nothing.
  for (const audience of [AUDIENCE_ALL, c.source]) {
    const segmentId = await segmentFor(audience);
    await pace();
    const added = await contacts.segments.add({ contactId: existing.id, segmentId });
    if (added.error && !isAlreadyThere(added.error))
      fail("adding a contact to a list", added.error);
  }
  return { resendContactId: existing.id, unsubscribedInResend: false };
}

/** Someone who isn't to get campaigns: the contact KOS keeps for them, and the address they have now. */
interface LeavingContact {
  resendContactId: string | null;
  email: string | null;
}

/**
 * Tells Resend someone unsubscribed, on every contact it has for them: the
 * one KOS keeps, and the one with their address now. The two differ once
 * their email was changed or cleared, and either could still get a campaign.
 * Returns the contact KOS should keep, or null when Resend has none. Nobody
 * is added to Resend just to say no, and an address Resend refuses to hold
 * (malformed) is done too: nobody there can be mailed.
 */
export async function unsubscribeContact(c: LeavingContact): Promise<string | null> {
  const contacts = getResend().contacts;
  let kept: string | null = null;
  if (c.resendContactId) {
    await pace();
    const { data, error } = await contacts.update({ id: c.resendContactId, unsubscribed: true });
    if (!data && !isNotFound(error)) fail("unsubscribing a contact", error);
    kept = data?.id ?? null;
  }
  if (c.email) {
    await pace();
    const { data, error } = await contacts.update({ email: c.email, unsubscribed: true });
    if (!data && !isNotFound(error) && !isRefusedAddress(error)) {
      fail("unsubscribing a contact", error);
    }
    kept = data?.id ?? kept;
  }
  return kept;
}

/**
 * Takes someone the rule leaves out off this deployment's lists: a campaign
 * goes to everyone in a segment. Their contact stays, and isn't marked
 * unsubscribed, because they didn't ask; if the rule lets them back in, a
 * push puts them on the lists again. Both of their contacts, as in
 * unsubscribeContact. Segments that aren't ours are left alone.
 */
export async function takeOffLists(c: LeavingContact): Promise<void> {
  const production = marketingIsProduction();
  const { segments } = getResend().contacts;
  const theirs = [
    ...(c.resendContactId ? [{ contactId: c.resendContactId }] : []),
    ...(c.email ? [{ email: c.email }] : []),
  ];
  for (const select of theirs) {
    const ours: string[] = [];
    let after: string | undefined;
    do {
      await pace();
      const { data, error } = await segments.list({
        ...select,
        limit: 100,
        ...(after && { after }),
      });
      if (!data) {
        // No such contact (or an address Resend can't hold): on no list.
        if (isNotFound(error) || ("email" in select && isRefusedAddress(error))) break;
        fail("reading a contact's lists", error);
      }
      ours.push(...data.data.filter((s) => isOurSegment(s.name, production)).map((s) => s.id));
      after = data.has_more ? data.data.at(-1)?.id : undefined;
    } while (after);
    for (const segmentId of ours) {
      await pace();
      const { error } = await segments.remove({ ...select, segmentId });
      if (error && !isNotFound(error)) fail("taking a contact off a list", error);
    }
  }
}

/**
 * Send now, or schedule; returns the broadcast id. A refusal (a 4xx, a rate
 * limit) is a ResendCallError: nothing went out. No answer or a 5xx is a
 * BroadcastOutcomeUnknownError: it may be going out.
 */
export async function createBroadcast(campaign: {
  name: string;
  subject: string;
  previewText: string;
  html: string;
  text: string;
  audience: string;
  scheduledAt: Date | null;
}): Promise<string> {
  const segmentId = await segmentFor(campaign.audience);
  await pace();
  const { data, error } = await getResend().broadcasts.create({
    segmentId,
    from: MARKETING_FROM,
    replyTo: MARKETING_REPLY_TO,
    name: campaign.name,
    subject: campaign.subject,
    previewText: campaign.previewText || undefined,
    html: campaign.html,
    text: campaign.text,
    send: true,
    ...(campaign.scheduledAt ? { scheduledAt: campaign.scheduledAt.toISOString() } : {}),
  });
  if (!data) {
    const status = error?.statusCode ?? null;
    if (status === null || status >= 500) {
      throw new BroadcastOutcomeUnknownError(status, error?.message ?? "no response");
    }
    fail("sending the campaign", error);
  }
  return data.id;
}

/**
 * A broadcast as Resend has it now: its status ("draft", "scheduled",
 * "queued", "sent", "canceled") and when it went, or null when Resend has no
 * such broadcast (deleted there: deleting a scheduled broadcast cancels it).
 */
export async function getBroadcastState(
  id: string
): Promise<{ status: string; sentAt: Date | null } | null> {
  await pace();
  const { data, error } = await getResend().broadcasts.get(id);
  if (data) {
    // The SDK's type lists fewer statuses than Resend sends: read it as text.
    const status = String(data.status);
    const sentAt = data.sent_at ? new Date(data.sent_at) : null;
    return { status, sentAt: sentAt && !Number.isNaN(sentAt.getTime()) ? sentAt : null };
  }
  if (isNotFound(error)) return null;
  fail("reading a campaign", error);
}

/** What cancelling a schedule did: cancelled, or too late because Resend has sent or is sending it. */
export type CancelOutcome = "cancelled" | "sent" | "queued";

/**
 * Cancels a scheduled broadcast by deleting it (DELETE /broadcasts/{id}):
 * Resend cancels a scheduled broadcast's delivery when it is deleted, and
 * only drafts and schedules can be. A broadcast Resend no longer has can't go
 * out either, so that counts as cancelled. If Resend refuses, it is asked
 * what the broadcast is now: "sent" or "queued" means it is too late, which
 * the flow tells the team; any other refusal is a ResendCallError.
 */
export async function cancelBroadcast(id: string): Promise<CancelOutcome> {
  await pace();
  const { data, error } = await getResend().broadcasts.remove(id);
  if (data ? data.deleted !== false : isNotFound(error)) return "cancelled";
  const refused = data
    ? new ResendCallError("cancelling the campaign", 409, "Resend kept the broadcast")
    : new ResendCallError(
        "cancelling the campaign",
        error?.statusCode ?? null,
        error?.message ?? "no response"
      );
  if (refused.retryable) throw refused;
  const state = await getBroadcastState(id);
  if (state?.status === "sent" || state?.status === "queued") return state.status;
  throw refused;
}

/** One page of the contacts in a segment, and where the next page starts (null: the last page). */
export interface ContactPage {
  contacts: { id: string; email: string; unsubscribed: boolean }[];
  next: string | null;
}

/**
 * One page (up to 100) of the contacts in this deployment's Everyone segment
 * ("KOS · Everyone"; "[test] KOS · Everyone" outside production), from
 * `after` on. No segment yet means nobody to read: it isn't created here.
 */
export async function listEveryoneContacts(after: string | null): Promise<ContactPage> {
  const segmentId = await findSegment(segmentName(AUDIENCE_ALL, marketingIsProduction()));
  if (!segmentId) return { contacts: [], next: null };
  await pace();
  const { data, error } = await getResend().contacts.list(
    after ? { segmentId, limit: 100, after } : { segmentId, limit: 100 }
  );
  if (!data) fail("listing contacts", error);
  const contacts = data.data.map((c) => ({
    id: c.id,
    email: c.email,
    unsubscribed: c.unsubscribed,
  }));
  return { contacts, next: data.has_more ? (contacts.at(-1)?.id ?? null) : null };
}

/**
 * A one-off copy to one inbox, so the team can check it before it goes out.
 * The flow has already applied messaging's outside-production rule to `to`.
 */
export async function sendTestEmail(
  to: string,
  email: { subject: string; html: string; text: string }
): Promise<void> {
  await pace();
  const { error } = await getResend().emails.send({
    from: MARKETING_FROM,
    to,
    replyTo: MARKETING_REPLY_TO,
    subject: `[Test] ${email.subject}`,
    html: email.html,
    text: email.text,
  });
  if (error) fail("sending the test", error);
}
