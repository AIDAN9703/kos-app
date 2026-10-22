import { z } from "zod";
import { isRelayAddress, normalizeEmail } from "@/shared/domain/contact";
import type { LocalDate } from "@/shared/domain/local-time";

/**
 * Reads Boatsetter and GetMyBoat notification emails (moved from
 * features/bookings/services/inbound-lead.service.ts). A template pass with
 * regexes first; when it can't find the guest's name, one cheap LLM call maps
 * the email onto the lead. No database: the ingest flow stores the result.
 */

/** A Boatsetter or GetMyBoat lead, read from its notification email. */
export interface ParsedMarketplaceLead {
  channel: "BOATSETTER" | "GETMYBOAT";
  name: string | null;
  email: string | null;
  phone: string | null;
  relayEmail: string | null;
  preferredDate: LocalDate | null;
  guestCount: number | null;
  boatName: string | null;
  message: string | null;
  threadUrl: string | null;
}

type MarketplaceChannel = ParsedMarketplaceLead["channel"];

/** Sender domains (and their subdomains) whose emails are leads. Anything else is ignored. */
export const MARKETPLACE_SENDER_DOMAINS: Record<string, MarketplaceChannel> = {
  "boatsetter.com": "BOATSETTER",
  "getmyboat.com": "GETMYBOAT",
};

const CHANNEL_DISPLAY: Record<MarketplaceChannel, string> = {
  BOATSETTER: "Boatsetter",
  GETMYBOAT: "GetMyBoat",
};

/** The marketplace that sent this email, from its From address; null for anyone else. */
export function marketplaceChannelOf(from: string): MarketplaceChannel | null {
  const address = from.match(/<([^>]+)>/)?.[1] ?? from;
  const domain = address.trim().toLowerCase().split("@")[1] ?? "";
  for (const [known, channel] of Object.entries(MARKETPLACE_SENDER_DOMAINS)) {
    if (domain === known || domain.endsWith(`.${known}`)) return channel;
  }
  return null;
}

/** Very light HTML → text for emails that arrive without a text part. */
export function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/ ?\n\s*/g, "\n")
    .trim();
}

/** The email's text: its text part, else its HTML as text. */
export function emailBodyText(e: { html: string | null; text: string | null }): string {
  return e.text?.trim() || (e.html ? htmlToText(e.html) : "");
}

/** What either pass found, before it is cleaned into a lead. */
interface Extracted {
  name: string | null;
  email: string | null;
  phone: string | null;
  preferredDate: string | null;
  guests: number | null;
  boatName: string | null;
  message: string | null;
  threadUrl: string | null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * Template pass: cheap regexes against the notification formats both
 * marketplaces use today. Anything it can't fill stays null.
 */
export function templateParse(subject: string, text: string): Extracted {
  const haystack = `${subject}\n${text}`;

  // "New inquiry from Jane Doe" / "Jane Doe wants to book" / "Booking request from Jane"
  const name =
    haystack.match(
      /(?:inquiry|request|message|booking)\s+from\s+([A-Z][\w'’-]+(?:\s+[A-Z][\w'’-]+)?)/i
    )?.[1] ??
    haystack.match(/^([A-Z][\w'’-]+(?:\s+[A-Z][\w'’-]+)?)\s+(?:wants to book|sent you)/im)?.[1] ??
    null;

  // "for 6 guests" / "6 passengers" / "Guests: 6"
  const guestsRaw =
    haystack.match(/(?:for\s+)?(\d{1,3})\s+(?:guests?|passengers?|people)/i)?.[1] ??
    haystack.match(/guests?\s*[:\-]\s*(\d{1,3})/i)?.[1] ??
    null;

  // "2026-08-15", "08/15/2026", "Aug 15, 2026"
  let preferredDate: string | null = haystack.match(/\b(\d{4}-\d{2}-\d{2})\b/)?.[1] ?? null;
  if (!preferredDate) {
    const us = haystack.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
    if (us) preferredDate = `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`;
  }
  if (!preferredDate) {
    const named = haystack.match(
      /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/i
    );
    if (named) {
      const month = MONTHS.indexOf(named[1].slice(0, 3).toLowerCase()) + 1;
      preferredDate = `${named[3]}-${String(month).padStart(2, "0")}-${named[2].padStart(2, "0")}`;
    }
  }

  // A reply/relay address in the body beats the notification sender.
  const email = text.match(/[\w.+-]+@(?:reply|relay|inquiry)[\w.-]*\.[a-z]{2,}/i)?.[0] ?? null;
  const threadUrl =
    text.match(/https?:\/\/(?:www\.)?(?:boatsetter|getmyboat)\.com\/[^\s")>\]]+/i)?.[0] ?? null;

  return {
    name,
    email,
    phone: null,
    preferredDate,
    guests: guestsRaw ? parseInt(guestsRaw, 10) : null,
    boatName: null,
    message: null,
    threadUrl,
  };
}

const LLM_EXTRACTION_SCHEMA = {
  type: "object",
  properties: {
    name: { type: ["string", "null"], description: "Guest/customer full name, or null" },
    email: {
      type: ["string", "null"],
      description: "Guest's contact or relay email address found in the body, or null",
    },
    phone: { type: ["string", "null"], description: "Guest phone number, or null" },
    preferredDate: {
      type: ["string", "null"],
      description: "Requested trip date as yyyy-MM-dd, or null if not stated",
    },
    guests: { type: ["integer", "null"], description: "Party size, or null" },
    boatName: { type: ["string", "null"], description: "Boat/listing name, or null" },
    message: {
      type: ["string", "null"],
      description: "The guest's own message text verbatim, or null",
    },
    threadUrl: {
      type: ["string", "null"],
      description: "Link to view/reply to the inquiry on the marketplace, or null",
    },
  },
  required: [
    "name",
    "email",
    "phone",
    "preferredDate",
    "guests",
    "boatName",
    "message",
    "threadUrl",
  ],
  additionalProperties: false,
} as const;

/** The model's JSON, checked: it is outside input like any other. */
const extractedSchema = z.object({
  name: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  preferredDate: z.string().nullable(),
  guests: z.number().int().nullable(),
  boatName: z.string().nullable(),
  message: z.string().nullable(),
  threadUrl: z.string().nullable(),
});

/**
 * LLM fallback: one Claude Haiku call (structured output) that maps the email
 * onto the lead. Raw fetch, as before the move (the project has no Anthropic
 * SDK dependency). Null on any failure, so the caller degrades to a
 * needs-review lead.
 */
async function llmExtract(
  channel: MarketplaceChannel,
  subject: string,
  text: string
): Promise<Extracted | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: "claude-haiku-4-5",
        max_tokens: 1024,
        output_config: { format: { type: "json_schema", schema: LLM_EXTRACTION_SCHEMA } },
        messages: [
          {
            role: "user",
            content:
              `This is a ${CHANNEL_DISPLAY[channel]} boat-charter inquiry notification email. ` +
              `Extract the lead fields. Use null for anything not present.\n\n` +
              `Subject: ${subject}\n\n${text.slice(0, 8000)}`,
          },
        ],
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      console.error("Marketplace email LLM extraction HTTP error:", res.status, await res.text());
      return null;
    }
    const data = (await res.json()) as {
      stop_reason?: string;
      content?: { type: string; text?: string }[];
    };
    if (data.stop_reason === "refusal" || !Array.isArray(data.content)) return null;
    const textBlock = data.content.find((b) => b.type === "text");
    if (!textBlock?.text) return null;
    const parsed = extractedSchema.safeParse(JSON.parse(textBlock.text));
    return parsed.success ? parsed.data : null;
  } catch (error) {
    console.error("Marketplace email LLM extraction failed:", error);
    return null;
  }
}

/** Worth an inquiry from the parse alone: at least a name. */
function isUsable(e: Extracted): boolean {
  return Boolean(e.name && e.name.trim().length >= 2);
}

function blankToNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** A real calendar date "YYYY-MM-DD", or null. */
function cleanDate(value: string | null): LocalDate | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value ? value : null;
}

/** The extraction as a lead: a relay address is kept apart from a real email (never matched on). */
function toLead(channel: MarketplaceChannel, e: Extracted): ParsedMarketplaceLead {
  const email = normalizeEmail(e.email);
  const relay = email !== null && isRelayAddress(email);
  return {
    channel,
    name: blankToNull(e.name),
    email: relay ? null : email,
    relayEmail: relay ? email : null,
    phone: blankToNull(e.phone),
    preferredDate: cleanDate(e.preferredDate),
    guestCount: e.guests !== null && e.guests > 0 && e.guests < 1000 ? e.guests : null,
    boatName: blankToNull(e.boatName),
    message: blankToNull(e.message),
    threadUrl: blankToNull(e.threadUrl),
  };
}

/**
 * Parses a marketplace notification email. IGNORED (no lead) when the sender
 * isn't a marketplace. FAILED still returns what was found, so the lead is
 * never dropped: staff fix it by hand.
 */
export async function parseMarketplaceEmail(e: {
  from: string;
  subject: string | null;
  html: string | null;
  text: string | null;
}): Promise<{
  lead: ParsedMarketplaceLead | null;
  method: "PARSED" | "FALLBACK_LLM" | "FAILED" | "IGNORED";
}> {
  const channel = marketplaceChannelOf(e.from);
  if (!channel) return { lead: null, method: "IGNORED" };
  const subject = e.subject ?? "";
  const text = emailBodyText(e);

  const parsed = templateParse(subject, text);
  if (isUsable(parsed)) return { lead: toLead(channel, parsed), method: "PARSED" };
  const llm = await llmExtract(channel, subject, text);
  if (llm && isUsable(llm)) return { lead: toLead(channel, llm), method: "FALLBACK_LLM" };
  return { lead: toLead(channel, parsed), method: "FAILED" };
}
