import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { systemActor } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { recordInboundText } from "@/features/pipeline/use-cases";
import { recordSmsKeyword, recordTextReport } from "./use-cases";

/**
 * app/api/webhook/twilio: texts guests send to the KOS Yachts number
 * (ARCHITECTURE 7, rule 14.1). No session: Twilio proves itself with its
 * X-Twilio-Signature, checked here with node:crypto.
 *
 * Twilio itself blocks the number on STOP, unblocks it on START and answers
 * STOP, START and HELP with its own reply, so for those this door only
 * mirrors the opt-out onto the customer (recordSmsKeyword). Any other text
 * goes to the team (recordInboundText): on the trip, the lead or the owner
 * it's about, or as a new lead. The answer is always an empty TwiML response:
 * people reply, not the app.
 */

const ACTOR = systemActor("twilio-inbound");

/** The TwiML reply: nothing to send back. */
const EMPTY_TWIML = '<?xml version="1.0" encoding="UTF-8"?><Response></Response>';
/** The pause before the one retry of a failed record (Twilio waits 15 seconds). */
const RETRY_DELAY_MS = 500;

/** "+13055551234" → "1234": enough for staff to find the guest, never the whole number. */
function lastFour(phone: string): string {
  return phone.replace(/\D/g, "").slice(-4) || "????";
}

/**
 * Twilio's default opt-out and opt-in keywords (ARCHITECTURE 7), plus REVOKE
 * and OPTOUT, which Twilio added to its defaults in 2025, "OPT OUT", which the
 * FCC's list has and Twilio's doesn't, and YES, which unblocks a long code by
 * default. An opt-out we don't mirror would leave us
 * texting a number Twilio already blocks; an opt-in we don't mirror would
 * leave a guest Twilio resubscribed without texts for good. Clearing the
 * opt-out when Twilio didn't unblock (YES on a toll-free number) costs one
 * send that fails with 21610, which records the opt-out again.
 */
const STOP_KEYWORDS = new Set([
  "STOP",
  "STOPALL",
  "UNSUBSCRIBE",
  "CANCEL",
  "END",
  "QUIT",
  "REVOKE",
  "OPTOUT",
  "OPT OUT",
]);
const START_KEYWORDS = new Set(["START", "YES", "UNSTOP"]);
const HELP_KEYWORDS = new Set(["HELP", "INFO"]);

type Keyword = "STOP" | "START" | "HELP";

/** The fields of Twilio's incoming-message webhook read here. */
const inboundSchema = z.object({
  From: z.string().trim().min(1).max(40),
  Body: z.string().max(5_000).default(""),
  MessageSid: z.string().trim().max(64).default(""),
  NumMedia: z.coerce.number().int().min(0).catch(0),
  // Set when Advanced Opt-Out runs on the Messaging Service: Twilio's own verdict.
  OptOutType: z
    .string()
    .transform((value) => value.trim().toUpperCase())
    .pipe(z.enum(["STOP", "START", "HELP"]))
    .optional()
    .catch(undefined),
});

/**
 * Twilio's signature: HMAC-SHA1, keyed with the auth token, over the full URL
 * it posted to followed by every POST parameter, sorted by name, as
 * name + value. A repeated name contributes each distinct value, sorted.
 */
function expectedSignature(authToken: string, url: string, form: URLSearchParams): string {
  let data = url;
  for (const name of [...new Set(form.keys())].sort()) {
    for (const value of [...new Set(form.getAll(name))].sort()) data += name + value;
  }
  return createHmac("sha1", authToken).update(data, "utf8").digest("base64");
}

/**
 * The URL as Twilio may have signed it: as given, without its port, and with
 * the default port spelled out (Twilio's own helper accepts all three).
 */
function signedUrlCandidates(raw: string): string[] {
  const candidates = new Set([raw]);
  try {
    const url = new URL(raw);
    const rest = `${url.pathname}${url.search}`;
    const defaultPort = url.protocol === "https:" ? "443" : "80";
    candidates.add(`${url.protocol}//${url.hostname}${rest}`);
    candidates.add(`${url.protocol}//${url.hostname}:${url.port || defaultPort}${rest}`);
  } catch {
    // Not a URL: only the string as given can match.
  }
  return [...candidates];
}

function signedByTwilio(
  form: URLSearchParams,
  signature: string,
  url: string,
  authToken: string
): boolean {
  const given = Buffer.from(signature, "utf8");
  return signedUrlCandidates(url).some((candidate) => {
    const expected = Buffer.from(expectedSignature(authToken, candidate, form), "utf8");
    return expected.length === given.length && timingSafeEqual(expected, given);
  });
}

/** Refuses anything Twilio didn't sign, before the form is read. */
function assertFromTwilio(form: URLSearchParams, signature: string | null, url: string): void {
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!authToken) throw new Error("TWILIO_AUTH_TOKEN is not set: refusing Twilio's requests");
  if (!signature || !signedByTwilio(form, signature, url, authToken)) {
    throw new AccessDenied("Invalid signature", 403);
  }
}

/** "these texts", "any more messages" */
const TEXTS =
  "(any |all |more |of |these |those |this |the |your )*(text |sms )?(texts?|messages?|sms|spam)";
/**
 * "Please stop texting me": not a keyword, so Twilio lets texts through, but it's a request to
 * stop, and US law says any reasonable one counts. The team reads it as well. It has to be about
 * the texts: "don't text my wife" and "take me off at the marina" aren't.
 */
const ASKS_TO_STOP = new RegExp(
  [
    "(stop|quit) (texting|messaging|contacting|spamming)",
    `(stop|quit) sending (me|us|${TEXTS})`,
    `(stop|quit|cancel|end|no more|don'?t send( me| us)?) ${TEXTS}`,
    "(don'?t|do not|never) (text|message|contact) (me|us|this (number|phone))",
    "unsubscribe",
    "opt(ing)?[ -]?(me |us )?out",
    "(remove|delete) my (phone |cell )?number",
    `(remove|take) (me|us) (off|from) (your|this|the|all|any)? ?((mailing |marketing |contact |phone |text |texting |sms )?lists?|${TEXTS})`,
  ]
    .map((asked) => `\\b(${asked})\\b`)
    // Nothing after it: "Do not text." "Remove me"
    .concat("\\b((don'?t|do not) (text|contact)|remove me|take me off)\\W*$")
    .join("|"),
  "i"
);

/**
 * The keyword a text is, if it is one. Twilio matches a keyword only when it
 * is the whole message, ignoring case and spaces. An opt-out also counts with
 * punctuation around it ("Stop."): stopping texts Twilio still allows is the
 * safe side.
 */
function keywordOf(body: string, optOutType: Keyword | undefined): Keyword | null {
  if (optOutType) return optOutType;
  const exact = body.trim().toUpperCase();
  if (START_KEYWORDS.has(exact)) return "START";
  if (HELP_KEYWORDS.has(exact)) return "HELP";
  const word = exact.replace(/^[^A-Z]+|[^A-Z]+$/g, "").replace(/[\s-]+/g, " ");
  if (STOP_KEYWORDS.has(word)) return "STOP";
  return null;
}

/**
 * Receives one inbound text:
 * 1. Checks X-Twilio-Signature against TWILIO_AUTH_TOKEN and the URL Twilio
 *    posted to. A missing or bad signature is refused (403) before anything
 *    in the form is read.
 * 2. STOP (and its synonyms) sets the SMS opt-out on every customer with that
 *    number; START (or YES, UNSTOP) clears it. Repeating either changes nothing.
 * 3. Anything else is passed to the team (recordInboundText), and so is a YES
 *    that lifted no opt-out: it's an answer. A bare CANCEL is a STOP to the
 *    carrier, and is also passed on when they have a trip it may be about.
 * 4. Answers with empty TwiML: Twilio sends the keyword replies itself.
 * Twilio doesn't redeliver an inbound text the route failed, so a failed
 * record is tried once more here (recordSmsKeyword is safe to repeat). If that
 * fails too, the keyword and the number's last 4 digits are logged for staff
 * to set by hand, and the error throws, so the route answers 500. A lost STOP
 * heals itself (the next text fails with 21610); a lost START only the log
 * shows.
 */
export async function receiveTwilioInbound(
  form: URLSearchParams,
  signature: string | null,
  url: string
): Promise<string> {
  assertFromTwilio(form, signature, url);

  // Signed by Twilio, so even a shape we don't expect is acknowledged, not refused.
  const parsed = inboundSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return EMPTY_TWIML;

  const { From: phone, Body: body, MessageSid: sid, NumMedia: pictures } = parsed.data;
  const said = body.trim().toUpperCase();
  const exact = keywordOf(body, parsed.data.OptOutType);
  const asksToStop =
    exact === null && ASKS_TO_STOP.test(body.replace(/’/g, "'").replace(/\s+/g, " "));
  const keyword = asksToStop ? "STOP" : exact;
  let changed = 0;
  if (keyword === "STOP" || keyword === "START") {
    const { customers, owners } = await twice(
      () => runUseCase(recordSmsKeyword, { phone, keyword }, ACTOR),
      `${keyword} from the number ending ${lastFour(phone)} was NOT recorded; set the customer's text opt-out by hand`
    );
    changed = customers + owners;
    console.info(`[twilio] ${keyword}: ${customers} customer(s), ${owners} owner(s) updated`);
  }

  const answer = keyword === null || asksToStop || (said === "YES" && changed === 0);
  const tripOnly = keyword === "STOP" && said === "CANCEL";
  if (sid && (answer || tripOnly)) {
    const { landed } = await twice(
      () =>
        runUseCase(recordInboundText, { phone, body, sid, pictures, tripOnly, asksToStop }, ACTOR),
      `A text from the number ending ${lastFour(phone)} was NOT saved; read it in Twilio's message log`
    );
    console.info(`[twilio] A text came in: ${landed}`);
  }
  return EMPTY_TWIML;
}

/** What Twilio posts about a text we sent. */
const statusSchema = z.object({
  MessageStatus: z.string().trim().toLowerCase(),
  ErrorCode: z.string().trim().default(""),
});

/** Twilio's reasons a text didn't arrive, in words the team reads on its row. */
const FAILURE_WORDS: Readonly<Record<string, string>> = {
  "30003": "The phone was off or out of reach",
  "30004": "The number blocks these messages",
  "30005": "The number isn't in service",
  "30006": "The number is a landline or can't get texts",
  "30007": "Blocked by the carrier",
  "30034": "The sending number isn't registered with carriers",
  "30036": "It wasn't delivered in time",
};
/** Twilio's error for a number that replied STOP: with its Advanced Opt-Out, it comes only here. */
const OPTED_OUT = "21610";

/**
 * What became of a text, from Twilio's status callback (send.ts gives it our message's id): it
 * arrived, it failed and why, or the number had texted STOP, which is then recorded. In-between
 * reports ("queued", "sent") say nothing we keep. Same signature check as an inbound text.
 */
export async function receiveTextStatus(
  form: URLSearchParams,
  signature: string | null,
  url: string
): Promise<void> {
  assertFromTwilio(form, signature, url);
  const id = z.guid().safeParse(new URL(url).searchParams.get("m"));
  const parsed = statusSchema.safeParse(Object.fromEntries(form));
  if (!id.success || !parsed.success) return;
  const { MessageStatus: status, ErrorCode: code } = parsed.data;
  if (status !== "delivered" && status !== "failed" && status !== "undelivered") return;
  const words = FAILURE_WORDS[code] ?? "Not delivered";
  const report =
    status === "delivered"
      ? ({ outcome: "DELIVERED" } as const)
      : code === OPTED_OUT
        ? ({ outcome: "OPTED_OUT" } as const)
        : ({ outcome: "FAILED", error: code ? `${words} (Twilio ${code})` : words } as const);
  await runUseCase(recordTextReport, { messageId: id.data, report }, ACTOR);
}

/** Once more after a pause when it fails: Twilio won't deliver the text again. `lost` says what to do by hand. */
async function twice<T>(record: () => Promise<T>, lost: string): Promise<T> {
  try {
    return await record();
  } catch (first) {
    console.warn("[twilio] Recording a text failed; trying once more:", first);
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    try {
      return await record();
    } catch (error) {
      console.error(`[twilio] ${lost}:`, error);
      throw error;
    }
  }
}
