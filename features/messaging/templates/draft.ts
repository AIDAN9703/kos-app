/**
 * The plain shape every email template builds: a subject, a preview line, a
 * greeting and a list of blocks. The text email and the stand-in HTML below
 * are both read from it, so they always say the same thing. W3-8 lays out the
 * branded HTML from the same drafts. Pure: no server code, no clock.
 */

/** The public inbox and phone number every guest email ends with. */
export const KOS_CONTACT_EMAIL = "contact@kosyachts.com";
export const KOS_CONTACT_PHONE = "(305) 521-8877";

export interface DraftRow {
  label: string;
  value: string;
  /** The row that matters most in its box ("Paid today", "Total"). */
  strong?: boolean;
}

export type DraftBlock =
  | { kind: "paragraph"; text: string }
  /** A titled box of label/value rows: "Your trip", "Your payment". */
  | { kind: "rows"; title: string | null; rows: DraftRow[] }
  /** A titled list: "What happens next", "What to bring". */
  | { kind: "list"; title: string | null; items: string[] }
  /** The one button. */
  | { kind: "action"; label: string; url: string }
  /** A callout: why the team needs to look, or a fine-print line. */
  | { kind: "note"; text: string };

export interface EmailDraft {
  subject: string;
  previewText: string;
  /** "Hi Maria," — null for team mail, which opens with its heading. */
  greeting: string | null;
  /** Team mail's title line. */
  heading?: string | null;
  blocks: DraftBlock[];
  /** "Warm regards," — null for team and account mail. */
  signOff: string | null;
  /** Guest and owner mail end with how to reach KOS; team mail doesn't. */
  footer: "contact" | "none";
}

/** The draft as a plain-text email body. */
export function draftToText(d: EmailDraft): string {
  const parts: string[] = [];
  if (d.heading) parts.push(d.heading);
  if (d.greeting) parts.push(d.greeting);
  for (const block of d.blocks) {
    switch (block.kind) {
      case "paragraph":
      case "note":
        parts.push(block.text);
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
        parts.push(`${block.label}: ${block.url}`);
        break;
    }
  }
  if (d.signOff) parts.push(`${d.signOff}\nKOS Yachts`);
  if (d.footer === "contact") {
    parts.push(
      `Questions? Reply to this email, write to ${KOS_CONTACT_EMAIL}, or call or text ${KOS_CONTACT_PHONE}.`
    );
  }
  return `${parts.join("\n\n")}\n`;
}

/** Escapes text for an HTML body or attribute. */
export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Only web and mail links become buttons; anything else is shown as text. */
function safeHref(url: string): string | null {
  return /^(https?:|mailto:)/i.test(url.trim()) ? escapeHtml(url.trim()) : null;
}

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const TEXT = "#1f2937";
const MUTED = "#6b7280";
const NAVY = "#27445c";
const LINE = "#e5e7eb";

/** Line breaks in a value become <br>. */
const html = (text: string) => escapeHtml(text).replaceAll("\n", "<br>");

function blockToHtml(block: DraftBlock): string {
  switch (block.kind) {
    case "paragraph":
      return `<p style="margin:0 0 16px;">${html(block.text)}</p>`;
    case "note":
      return `<p style="margin:0 0 16px;padding:12px 14px;border-left:3px solid #b2a37a;background:#fdfcfa;font-size:13px;">${html(block.text)}</p>`;
    case "rows": {
      const title = block.title
        ? `<p style="margin:0 0 6px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:${MUTED};">${html(block.title)}</p>`
        : "";
      const rows = block.rows
        .map(
          (r) =>
            `<tr><td style="padding:4px 16px 4px 0;color:${MUTED};vertical-align:top;white-space:nowrap;">${html(r.label)}</td>` +
            `<td style="padding:4px 0;${r.strong ? "font-weight:700;" : ""}">${html(r.value)}</td></tr>`
        )
        .join("");
      return `<div style="margin:0 0 16px;padding:14px 16px;border:1px solid ${LINE};border-radius:8px;">${title}<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px;">${rows}</table></div>`;
    }
    case "list": {
      const title = block.title
        ? `<p style="margin:0 0 6px;font-weight:600;">${html(block.title)}</p>`
        : "";
      const items = block.items.map((item) => `<li>${html(item)}</li>`).join("");
      return `<div style="margin:0 0 16px;">${title}<ul style="margin:0;padding-left:20px;">${items}</ul></div>`;
    }
    case "action": {
      const href = safeHref(block.url);
      if (!href) return `<p style="margin:0 0 16px;">${html(`${block.label}: ${block.url}`)}</p>`;
      return `<p style="margin:8px 0 24px;"><a href="${href}" style="display:inline-block;background:${NAVY};color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:999px;">${html(block.label)}</a></p>`;
    }
  }
}

/**
 * A plain, safe HTML version of the draft. It's the stand-in until W3-8's
 * branded layout: every value is escaped, and only http(s) and mailto links
 * are clickable.
 */
export function draftToHtml(d: EmailDraft): string {
  const heading = d.heading
    ? `<h1 style="margin:0 0 16px;font-size:20px;color:${NAVY};">${html(d.heading)}</h1>`
    : "";
  const greeting = d.greeting ? `<p style="margin:0 0 16px;">${html(d.greeting)}</p>` : "";
  const signOff = d.signOff
    ? `<p style="margin:24px 0 0;">${html(d.signOff)}<br><strong>KOS Yachts</strong></p>`
    : "";
  const footer =
    d.footer === "contact"
      ? `<p style="margin:32px 0 0;padding-top:16px;border-top:1px solid ${LINE};font-size:13px;color:${MUTED};">Questions? Reply to this email, write to <a href="mailto:${KOS_CONTACT_EMAIL}" style="color:${NAVY};">${KOS_CONTACT_EMAIL}</a>, or call or text ${KOS_CONTACT_PHONE}.</p>`
      : "";
  return [
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>${html(d.subject)}</title></head>`,
    `<body style="margin:0;padding:24px 16px;background:#ffffff;font-family:${FONT};color:${TEXT};font-size:15px;line-height:1.6;">`,
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${html(d.previewText)}</div>`,
    `<div style="max-width:560px;margin:0 auto;">`,
    heading,
    greeting,
    ...d.blocks.map(blockToHtml),
    signOff,
    footer,
    `</div></body></html>`,
  ].join("");
}
