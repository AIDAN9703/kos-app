import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { systemActor } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { recordSmsKeyword } from "./use-cases";

/**
 * app/api/webhook/twilio: texts guests send to the KOS Yachts number
 * (ARCHITECTURE 7, rule 14.1). No session: Twilio proves itself with its
 * X-Twilio-Signature, checked here with node:crypto.
 *
 * Only the opt-out keywords matter. Twilio itself blocks the number on STOP,
 * unblocks it on START and answers STOP, START and HELP with its own reply,
 * so this door only mirrors the opt-out onto the customer (recordSmsKeyword)
 * and answers with an empty TwiML response, so the guest never gets a second
 * reply. HELP changes nothing here. Any other text is acknowledged and left
 * alone.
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
 * and OPTOUT, which Twilio added to its defaults in 2025, and YES, which
 * unblocks a long code by default. An opt-out we don't mirror would leave us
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
]);
const START_KEYWORDS = new Set(["START", "YES", "UNSTOP"]);
const HELP_KEYWORDS = new Set(["HELP", "INFO"]);

type Keyword = "STOP" | "START" | "HELP";

/** The fields of Twilio's incoming-message webhook read here. */
const inboundSchema = z.object({
  From: z.string().trim().min(1).max(40),
  Body: z.string().max(5_000).default(""),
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
  const word = exact.replace(/^[^A-Z]+|[^A-Z]+$/g, "");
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
 * 3. Answers with empty TwiML: Twilio sends the keyword replies itself.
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
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!authToken) throw new Error("TWILIO_AUTH_TOKEN is not set: refusing inbound texts");
  if (!signature || !signedByTwilio(form, signature, url, authToken)) {
    throw new AccessDenied("Invalid signature", 403);
  }

  // Signed by Twilio, so even a shape we don't expect is acknowledged, not refused.
  const parsed = inboundSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return EMPTY_TWIML;

  const keyword = keywordOf(parsed.data.Body, parsed.data.OptOutType);
  if (keyword === "STOP" || keyword === "START") {
    const input = { phone: parsed.data.From, keyword } as const;
    let result: { customers: number };
    try {
      result = await runUseCase(recordSmsKeyword, input, ACTOR);
    } catch (first) {
      console.warn(`[twilio] Recording ${keyword} failed; trying once more:`, first);
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      try {
        result = await runUseCase(recordSmsKeyword, input, ACTOR);
      } catch (error) {
        console.error(
          `[twilio] ${keyword} from the number ending ${lastFour(parsed.data.From)} was NOT recorded; set the customer's text opt-out by hand:`,
          error
        );
        throw error;
      }
    }
    console.info(
      `[twilio] ${keyword} from a guest's number: ${result.customers} customer(s) updated`
    );
  }
  return EMPTY_TWIML;
}
