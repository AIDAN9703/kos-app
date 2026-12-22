/**
 * The plain shape every email template builds: a subject, a preview line, a
 * greeting and a list of blocks. The text email (below) and the branded HTML
 * (./layout.ts) are both read from it, so they always say the same thing.
 * Pure: no server code, no clock.
 */

/** The public inbox and phone number every guest email ends with. */
export const KOS_CONTACT_EMAIL = "contact@kosyachts.com";
export const KOS_CONTACT_PHONE = "(305) 521-8877";

/** A run of text. A `{ strong }` part is bold in the HTML and plain in the text body. */
export type InlinePart = string | { strong: string };
export type Inline = string | readonly InlinePart[];

/** Bold in the HTML: an amount, a boat, a date. */
export const strong = (text: string): InlinePart => ({ strong: text });

/** The inline run as plain text. */
function plain(text: Inline): string {
  if (typeof text === "string") return text;
  return text.map((part) => (typeof part === "string" ? part : part.strong)).join("");
}

export interface DraftRow {
  label: string;
  value: string;
  /** The row that matters most in its box ("Paid today", "Total"). */
  strong?: boolean;
  /** Starts a new group inside the box: the next boat of a party. */
  startsGroup?: boolean;
}

export type DraftBlock =
  | { kind: "paragraph"; text: Inline }
  /**
   * A titled box of label/value rows: "Your trip", "Your payment". With `amounts`, every
   * value is an amount: it stays on one line and the label takes the rest of the width.
   */
  | { kind: "rows"; title: string | null; rows: DraftRow[]; amounts?: boolean }
  /** A titled list: "What happens next", "What to bring". */
  | { kind: "list"; title: string | null; items: string[] }
  /** The one button. */
  | { kind: "action"; label: string; url: string }
  /** A smaller link under the button: another way, for those who want it. */
  | { kind: "link"; label: string; url: string }
  /** Fine print in a guest email; the "why it needs a look" callout in team mail. */
  | { kind: "note"; text: string }
  /** A line the guest mustn't miss: gratuity isn't included. */
  | { kind: "callout"; title: string | null; text: string }
  /** A one-time code, shown large. */
  | { kind: "code"; code: string };

export interface EmailDraft {
  subject: string;
  previewText: string;
  /**
   * "brand": the guest, owner and account layout (logo header, no headline).
   * "team": the dense staff layout (eyebrow, heading, lines, note, link).
   */
  layout: "brand" | "team";
  /** "Hi Maria," — null for team mail, which opens with its heading. */
  greeting: string | null;
  /** Team mail's title line. The brand layout never shows a headline. */
  heading?: string | null;
  /** Team mail's small line over its heading: "KOS admin" unless set. */
  eyebrow?: string | null;
  blocks: DraftBlock[];
  /** "Warm regards," — null for team and account mail. */
  signOff: string | null;
  /** Guest and owner mail end with how to reach KOS Yachts; team mail doesn't. */
  footer: "contact" | "none";
  /** Files sent with it (a calendar invite). The bodies don't mention them unless a block does. */
  attachments?: EmailAttachment[];
}

/** A file sent with an email: its text, which the transport encodes. */
export interface EmailAttachment {
  filename: string;
  /** "text/calendar; charset=utf-8; method=PUBLISH". */
  contentType: string;
  /** The file's text (UTF-8). */
  content: string;
}

/** The closing line of every guest, owner and account email. */
export const CONTACT_LINE = `Questions? Reply to this email, write to ${KOS_CONTACT_EMAIL}, or call or text ${KOS_CONTACT_PHONE}.`;

/** The draft as a plain-text email body. */
export function draftToText(d: EmailDraft): string {
  const parts: string[] = [];
  if (d.heading) parts.push(d.heading);
  if (d.greeting) parts.push(d.greeting);
  for (const block of d.blocks) {
    switch (block.kind) {
      case "paragraph":
        parts.push(plain(block.text));
        break;
      case "note":
        parts.push(block.text);
        break;
      case "callout":
        parts.push([block.title, block.text].filter(Boolean).join("\n"));
        break;
      case "code":
        parts.push(block.code);
        break;
      case "rows": {
        const rows = block.rows.map((r) => `${r.label}: ${r.value}`);
        parts.push([block.title, ...rows].filter(Boolean).join("\n"));
        break;
      }
      case "list": {
        const items = block.items.map((item) => `- ${item}`);
        parts.push([block.title, ...items].filter(Boolean).join("\n"));
        break;
      }
      case "action":
      case "link":
        parts.push(`${block.label}: ${block.url}`);
        break;
    }
  }
  if (d.signOff) parts.push(`${d.signOff}\nKOS Yachts`);
  if (d.footer === "contact") parts.push(CONTACT_LINE);
  return `${parts.join("\n\n")}\n`;
}
