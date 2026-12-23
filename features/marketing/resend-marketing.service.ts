import "server-only";

import type { ErrorResponse } from "resend";
import { z } from "zod";
import { getResend } from "@/shared/lib/services/resend.client";
import { AUDIENCE_ALL, isOurSegment, resendNameParts, segmentName } from "./domain/lists";
import { TEST_ADDRESS_DOMAIN } from "./domain/mailable";
import { MARKETING_FROM, MARKETING_REPLY_TO, marketingIsProduction } from "./marketing.config";
import type { CampaignResults } from "./marketing.types";

/**
 * Resend's side of marketing: contacts, segments (one per list, plus
 * everyone), broadcasts and their results, test sends. Resend sends the broadcasts and runs the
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

  /**
   * The account has more contacts than its plan allows. Resend keeps taking contacts then, and
   * refuses every campaign with a 403 that has no name of its own: only the message says so.
   */
  get planFull(): boolean {
    return this.statusCode === 403 && /\bplan\b|\bquota\b/i.test(this.message);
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
 * The contact id KOS keeps for someone, or null when this deployment mustn't
 * act on it. Everything that names a contact by the id KOS keeps asks here
 * first. On the live site it's the id as it is. Anywhere else the database
 * may be a copy of the live one, whose ids are real people's contacts in the
 * same Resend account, whatever address the guest was given since: so the
 * contact is read, and unless its own address is one of Resend's test
 * addresses, KOS carries on as if it kept none.
 */
export async function usableContactId(id: string | null): Promise<string | null> {
  if (id === null || marketingIsProduction()) return id;
  const contact = await findContact({ id });
  return contact?.email.trim().toLowerCase().endsWith(TEST_ADDRESS_DOMAIN) ? id : null;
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
 *   change a contact's address, so the new address is found or created as
 *   above, and then the old contact is deleted. An unsubscribe on the old
 *   contact still counts, unless they agreed again since.
 * - When the contact KOS keeps says unsubscribed (or was deleted there), the
 *   address they have now can have another one, still on the lists: the
 *   mailing list's record of them, joined to theirs, had it. That one is
 *   unsubscribed too, before they count as done.
 */
export async function pushContact(c: PushContact): Promise<PushOutcome> {
  // Off the live site the id KOS keeps may be a real person's.
  const id = await usableContactId(c.resendContactId);
  const kept = id ? await findContact({ id }) : null;
  // Their email changed in KOS (a typo fixed, say): the contact is the old address's.
  const moved = kept !== null && !sameAddress(kept.email, c.email);
  // An unsubscribe under the old address still stands. So does a contact that was ours once and is
  // gone from Resend: the webhook counts that as an unsubscribe too.
  const saidNo = moved ? kept.unsubscribed : id !== null && kept === null;
  if (saidNo && !c.reconsented) {
    const current = await unsubscribeContact({ resendContactId: null, email: c.email });
    return { resendContactId: current ?? kept?.id ?? null, unsubscribedInResend: true };
  }

  const existing = kept && !moved ? kept : await findContact({ email: c.email });
  const outcome = existing ? await resubscribeExisting(c, existing) : await createContact(c);
  // Last: when a call above fails, the next push still finds the old contact and starts again. Gone
  // already, it would read as the person's own unsubscribe.
  if (moved) await retireContact(kept.id);
  return outcome;
}

/** A subscribed customer Resend doesn't have yet, on their lists from the start. */
async function createContact(c: PushContact): Promise<PushOutcome> {
  const names = resendNameParts(c.name, c.email);
  const segments = [{ id: await segmentFor(AUDIENCE_ALL) }, { id: await segmentFor(c.source) }];
  await pace();
  const { data, error } = await getResend().contacts.create({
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
    if (now) return resubscribeExisting(c, now);
  }
  fail("creating a contact", error);
}

/** A subscribed customer Resend already has: never over an unsubscribe KOS didn't see. */
async function resubscribeExisting(c: PushContact, existing: FoundContact): Promise<PushOutcome> {
  if (existing.unsubscribed && !c.reconsented) {
    return { resendContactId: existing.id, unsubscribedInResend: true };
  }
  const names = resendNameParts(c.name, c.email);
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
  const id = await usableContactId(c.resendContactId);
  let kept: string | null = null;
  if (id) {
    await pace();
    const { data, error } = await contacts.update({ id, unsubscribed: true });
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
  const contactId = await usableContactId(c.resendContactId);
  const theirs = [...(contactId ? [{ contactId }] : []), ...(c.email ? [{ email: c.email }] : [])];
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
 * "queued", "sent", "canceled", "failed") and when it went, or null when Resend has no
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

const people = z.number().int().nonnegative();
/** What became of a campaign's emails, each number in people. */
const resultRow = z.object({
  broadcast_id: z.string(),
  delivered: people,
  unique_opened: people,
  unique_clicked: people,
  bounced: people,
  complained: people,
  unsubscribed: people,
});
/** Every way an email can have left Resend, on its way or there. */
const reachedRow = z.object({
  broadcast_id: z.string(),
  sent: people,
  delivered: people,
  delivery_delayed: people,
  bounced: people,
});

/**
 * GET /emails/metrics, a row per broadcast with the numbers `row` names. An answer that doesn't
 * fit is a ResendCallError: it may not pass for zeros. The installed SDK has no method for it.
 */
async function readMetrics<Row extends z.ZodObject>(
  row: Row,
  broadcastIds: readonly string[],
  since: Date
): Promise<z.output<Row>[]> {
  await pace();
  const query = new URLSearchParams({
    broadcast_id: broadcastIds.join(","),
    dimensions: "broadcast",
    metrics: Object.keys(row.shape)
      .filter((key) => key !== "broadcast_id")
      .join(","),
    start_date: since.toISOString(),
  });
  const { data, error } = await getResend().get<unknown>(`/emails/metrics?${query}`);
  if (!data) fail("reading results", error);
  const answer = z.object({ data: z.array(row) }).safeParse(data);
  if (!answer.success) {
    const issue = answer.error.issues[0];
    throw new ResendCallError(
      "reading results",
      200,
      `the answer isn't what KOS expects (${issue.path.join(".")}: ${issue.message})`
    );
  }
  return answer.data.data;
}

/** The broadcasts one call can ask about. */
export const METRICS_MAX_IDS = 100;

/**
 * What became of these broadcasts, by id (up to METRICS_MAX_IDS). One Resend says nothing of isn't
 * in the answer, and may not pass for zeros either. `since` is the earliest send: without it
 * Resend counts the last 6 days only. Its answers can be 15 minutes old.
 */
export async function getBroadcastResults(
  broadcastIds: readonly string[],
  since: Date
): Promise<Map<string, Omit<CampaignResults, "at">>> {
  const rows = await readMetrics(resultRow, broadcastIds, since);
  return new Map(
    rows.map((r) => [
      r.broadcast_id,
      {
        delivered: r.delivered,
        opened: r.unique_opened,
        clicked: r.unique_clicked,
        bounced: r.bounced,
        complained: r.complained,
        unsubscribed: r.unsubscribed,
      },
    ])
  );
}

/**
 * Whether any email of this broadcast has left Resend, there or not. Asked of one that failed or
 * was cancelled, an hour after its time (OUTCOME_GRACE_MS): one with no row sent none.
 */
export async function reachedAnyone(broadcastId: string, since: Date): Promise<boolean> {
  const rows = await readMetrics(reachedRow, [broadcastId], since);
  return rows.some((r) => r.sent + r.delivered + r.delivery_delayed + r.bounced > 0);
}

/**
 * What cancelling a schedule did: cancelled, or too late because Resend has sent or is sending it,
 * or nothing, because it isn't this deployment's (isOurBroadcast).
 */
export type CancelOutcome = "cancelled" | "sent" | "queued" | "not_ours";

/**
 * Whether this deployment may cancel a broadcast by the id a campaign keeps. On the live site,
 * always. Anywhere else the database may be a copy of the live one, whose scheduled campaigns are
 * real ones in the same Resend account: so it has to go to one of the "[test]" segments, and one
 * whose segment Resend doesn't give is left alone. One that's gone can't go out: nothing to spare.
 */
async function isOurBroadcast(id: string): Promise<boolean> {
  if (marketingIsProduction()) return true;
  await pace();
  const broadcast = await getResend().broadcasts.get(id);
  if (!broadcast.data) {
    if (isNotFound(broadcast.error)) return true;
    fail("reading a campaign", broadcast.error);
  }
  if (!broadcast.data.segment_id) return false;
  await pace();
  const segment = await getResend().segments.get(broadcast.data.segment_id);
  if (!segment.data) {
    if (isNotFound(segment.error)) return false;
    fail("reading a campaign's list", segment.error);
  }
  return isOurSegment(segment.data.name, false);
}

/**
 * Cancels a scheduled broadcast by deleting it (DELETE /broadcasts/{id}):
 * Resend cancels a scheduled broadcast's delivery when it is deleted, and
 * only drafts and schedules can be. A broadcast Resend no longer has can't go
 * out either, so that counts as cancelled. If Resend refuses, it is asked
 * what the broadcast is now: "sent" or "queued" means it is too late, which
 * the flow tells the team; any other refusal is a ResendCallError. Off the
 * live site a broadcast that isn't a test one is never deleted ("not_ours").
 */
export async function cancelBroadcast(id: string): Promise<CancelOutcome> {
  if (!(await isOurBroadcast(id))) return "not_ours";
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
