import "server-only";

import { z } from "zod";
import { db } from "@/database/client";
import {
  findCustomerByEmail,
  findCustomerByUser,
} from "@/features/customers/queries/customers.reads";
import { parseOrThrow } from "@/shared/lib/errors";
import { getSession } from "@/shared/lib/utils/auth-utils";
import { countWrongCode, mayTryCode, TRIED_TOO_OFTEN } from "./code-tries";
import { offerSiteWords } from "./domain/offer-rules";
import type { CheckOfferInput, OfferCheck, OfferProblemReason, OfferSiteLine } from "./offer.types";
import { checkOffer, siteOfferFor } from "./queries/offers.reads";
import {
  forgetCode,
  readRememberedCode,
  rememberCode,
  type RememberedCode,
} from "./remembered-code";

/**
 * A guest's own code: whether one works for them, and which offer the website names to them.
 * Anyone may ask, signed in or not, so every code looked up counts against their address's tries.
 * Neither takes a use of a code: booking does (claimOffer).
 */

interface Asking {
  /** Null: nobody we know yet, so a code for picked guests answers SIGN_IN. */
  guest: CheckOfferInput["guest"];
  /** Signed in, but the email isn't confirmed, so it can't say which customer they are. */
  unconfirmed: boolean;
}

/**
 * Who is asking, as the booking will find them (customerForGuest): their account's customer, else
 * the one with their verified email that is on no account yet. An account with neither is nobody
 * we know yet: booking has them confirm their email first, and that can make them a picked guest.
 */
async function whoIsAsking(): Promise<Asking> {
  const session = await getSession();
  if (!session) return { guest: null, unconfirmed: false };
  const { id, email, emailVerified } = session.user;
  const mine = await findCustomerByUser(db, id);
  if (mine) return { guest: { customerId: mine.id }, unconfirmed: false };
  if (!emailVerified) return { guest: null, unconfirmed: true };
  const byEmail = await findCustomerByEmail(db, email);
  const customerId = byEmail && byEmail.userId === null ? byEmail.id : null;
  return { guest: { customerId }, unconfirmed: false };
}

/** SIGN_IN's words for someone who is signed in already. */
const CONFIRM_EMAIL = "Confirm your email to use this code.";

/** Looks a code up once mayTryCode has allowed it. A wrong one costs more tries. */
async function lookUp(
  input: Omit<CheckOfferInput, "trip" | "guest">,
  { guest, unconfirmed }: Asking
): Promise<OfferCheck> {
  const check = await checkOffer(db, { ...input, guest });
  if (check.ok) return check;
  if (check.reason === "NOT_VALID") await countWrongCode(input.code);
  return check.reason === "SIGN_IN" && unconfirmed ? { ...check, message: CONFIRM_EMAIL } : check;
}

const checkMyCodeSchema = z.object({
  code: z.string().max(100, "That code isn't valid."),
  charterCents: z.number().int().min(0).nullable(),
});

/**
 * Whether the code works for whoever is asking, on a charter at this price (null: no price yet, so
 * its minimum isn't checked). For the booking page's price. Its `terms` go to draftLines.
 */
export async function checkMyCode(raw: {
  code: string;
  charterCents: number | null;
}): Promise<OfferCheck> {
  const input = parseOrThrow(checkMyCodeSchema, raw);
  if (!(await mayTryCode())) return { ok: false, ...TRIED_TOO_OFTEN };
  return lookUp({ ...input, now: new Date() }, await whoIsAsking());
}

/** Over for this guest, whatever they do next: said once, or not at all, then forgotten. */
const FOR_GOOD: readonly OfferProblemReason[] = ["ENDED", "ALREADY_USED", "NOT_FIRST_BOOKING"];
/**
 * Doesn't work now, and may later: its last use is on a trip that can still give it back, or it
 * hasn't started or is turned off. Said once and kept, so it fills itself in when it works. A code
 * that doesn't exist is kept too: forgetting only that one would tell someone who is guessing
 * which codes are real.
 */
const MAY_WORK_LATER: readonly OfferProblemReason[] = ["NOT_VALID", "USED_UP"];
/** Nothing to tell: a code they've had, and a broker's client, who sees no offers at all. */
const UNSAID: readonly OfferProblemReason[] = ["ALREADY_USED", "NOT_ON_THIS_TRIP"];

/** The line for this visitor, with the code this browser remembers and what it should remember next. */
async function findMyOfferLine(): Promise<{
  line: OfferSiteLine | null;
  /** The remembered code, used up while nobody is known: the last use may be on their own open request. */
  retryCode: string | null;
  was: RememberedCode | null;
  next: RememberedCode | null;
}> {
  const now = new Date();
  const asking = await whoIsAsking();
  const was = await readRememberedCode();
  let next = was;
  let retryCode: string | null = null;

  if (was !== null && (await mayTryCode())) {
    const { code } = was;
    const check = await lookUp({ code, charterCents: null, now }, asking);
    if (check.ok) {
      const { terms, openTo, endsAt } = check;
      const text = offerSiteWords({ ...terms, openTo, endsAt }, now);
      const line = { code, works: true, text };
      return { line, retryCode, was, next: { code, told: false } };
    }
    if (check.reason === "USED_UP" && asking.guest === null) retryCode = code;
    const later = MAY_WORK_LATER.includes(check.reason);
    if (later) next = { code, told: true };
    else if (FOR_GOOD.includes(check.reason)) next = null;
    if (!UNSAID.includes(check.reason) && !(later && was.told)) {
      return { line: { code, works: false, text: check.message }, retryCode, was, next };
    }
  }

  const shown = await siteOfferFor(db, { guest: asking.guest, now });
  const line = shown && { code: shown.code, works: true, text: offerSiteWords(shown, now) };
  return { line, retryCode, was, next };
}

/**
 * The slim line on the boat search, a boat page, sign-up and the booking page, or null for none.
 * The visitor's own code comes first, with why when it doesn't work; then the newest offer that is
 * shown on the website and works for them.
 *
 * This is the booking page's: it fills in the line's `code` when `works`, and asks about
 * `retryCode` again once they've signed in.
 */
export async function getMyOffer(): Promise<{
  line: OfferSiteLine | null;
  retryCode: string | null;
}> {
  const { line, retryCode } = await findMyOfferLine();
  return { line, retryCode };
}

/**
 * The line alone, for a server action or a route handler: a code that doesn't work is said this
 * once, so it doesn't follow them around the site for 30 days. One that is over for good is
 * forgotten.
 */
export async function takeMyOfferLine(): Promise<OfferSiteLine | null> {
  const { line, was, next } = await findMyOfferLine();
  if (was !== null && next === null) await forgetCode();
  if (next !== null && next.told !== was?.told) await rememberCode(next.code, next.told);
  return line;
}
