import {
  CONTACT_LINE,
  KOS_CONTACT_EMAIL,
  KOS_CONTACT_PHONE,
  type DraftBlock,
  type DraftRow,
  type EmailDraft,
  type Inline,
} from "./draft";

/**
 * The HTML of every email, from its draft. Two layouts, both kept from the
 * emails sent before the rebuild:
 * - "brand": guest, owner and account mail. A white, logo-first header over a
 *   gold rule, the photo backdrop with a white fallback, a warm card and the
 *   contact footer. No headline, ever.
 * - "team": staff mail. Dense and unbranded: an eyebrow, the heading,
 *   label/value lines, a note and "Open in admin".
 *
 * Every style is inline, because Gmail and Outlook drop or ignore most of a
 * <style> block; the one kept here only tightens padding on phones. Colors are
 * solid: Gmail's dark mode flips solid backgrounds with the text but leaves
 * gradients light. Every value is escaped, and only http(s) and mailto links
 * become links. Pure: no server code, no clock, no env (a retry renders the
 * stored payload to the same HTML).
 */

/**
 * Where email images load from: the public site. A mail client can't reach
 * localhost or a protected preview build, so this is fixed, not the app's URL.
 */
const EMAIL_ASSET_BASE = "https://www.kosyachts.com";
const LOGO_URL = `${EMAIL_ASSET_BASE}/icons/transparent-logo.png`;
const BACKDROP_URL = `${EMAIL_ASSET_BASE}/images/koshero.jpg`;

// The brand colors.
export const NAVY = "#27445c";
export const GOLD = "#b2a37a";
const TEXT = "#1f2937";
const MUTED = "#6b7280";
const LABEL = "#6b7b8b";
const BORDER = "#e5e7eb";
const BG_LIGHT = "#f9fafb";
const BG_WARM = "#fdfcfa";
const CARD_BORDER = "#e8dfd0";
const HAIRLINE = "#f1ece3";
const NEXT_BG = "#f6f3ee";
const NEXT_BORDER = "#e5e0d6";
const FOOTER_BG = "#f4f1eb";
const FOOTER_BORDER = "#e8e4dc";
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";
const MONO = "'SFMono-Regular',Menlo,Consolas,'Liberation Mono',monospace";

/** Escapes text for an HTML body or attribute. */
export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Only web and mail links become links; anything else is shown as text. */
function safeHref(url: string): string | null {
  return /^(https?:|mailto:)/i.test(url.trim()) ? escapeHtml(url.trim()) : null;
}

const TEL_HREF = `tel:+1${KOS_CONTACT_PHONE.replace(/\D/g, "")}`;
const CONTACT_PATTERN = new RegExp(
  [KOS_CONTACT_PHONE, KOS_CONTACT_EMAIL]
    .map((s) => escapeHtml(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|"),
  "g"
);
const LINK_STYLE = `color:${NAVY};font-weight:600;text-decoration:none;`;

/** KOS Yachts' own phone number and inbox, as links, in already escaped HTML. */
function linkContacts(escaped: string): string {
  return escaped.replace(CONTACT_PATTERN, (match) =>
    match === escapeHtml(KOS_CONTACT_EMAIL)
      ? `<a href="mailto:${KOS_CONTACT_EMAIL}" style="${LINK_STYLE}">${match}</a>`
      : `<a href="${TEL_HREF}" style="${LINK_STYLE}white-space:nowrap;">${match}</a>`
  );
}

/** Text as HTML: escaped, line breaks as <br>, and the KOS contacts linked. */
function html(text: string): string {
  return linkContacts(escapeHtml(text)).replaceAll("\n", "<br>");
}

/** An inline run as HTML: its strong parts bold, in navy. */
function inlineHtml(text: Inline): string {
  if (typeof text === "string") return html(text);
  return text
    .map((part) =>
      typeof part === "string"
        ? html(part)
        : `<strong style="font-weight:600;color:${NAVY};">${html(part.strong)}</strong>`
    )
    .join("");
}

/** A full-width layout table (role="presentation", no spacing), with its own style. */
const box = (style: string, inner: string) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;${style}"><tr>${inner}</tr></table>`;

/** The hidden preview line, padded so the body text doesn't run on after it in the inbox. */
function preheader(previewText: string): string {
  return (
    `<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">` +
    `${escapeHtml(previewText)}${"&#847;&zwnj;&nbsp;".repeat(60)}</div>`
  );
}

function head(subject: string, extraStyle = ""): string {
  return (
    `<!DOCTYPE html><html lang="en" xmlns="http://www.w3.org/1999/xhtml"><head>` +
    `<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">` +
    `<meta http-equiv="X-UA-Compatible" content="IE=edge"><meta name="x-apple-disable-message-reformatting">` +
    `<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light">` +
    `<title>${escapeHtml(subject)}</title>` +
    `<style>:root{color-scheme:light only;supported-color-schemes:light;}` +
    `body{margin:0;padding:0;width:100%;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;}` +
    `${extraStyle}</style></head>`
  );
}

// ---------------------------------------------------------------------------
// The brand layout
// ---------------------------------------------------------------------------

/**
 * One label/value row of a box. The strong row reads as the box's total. In an
 * amounts box the amount never wraps and the label takes the rest of the row;
 * otherwise the label gets 40% and a long value ("Sat, Nov 7 · 10:00 AM –
 * 2:00 PM EST") wraps on the right.
 */
function brandRow(row: DraftRow, index: number, amounts: boolean): string {
  const first = index === 0;
  const total = Boolean(row.strong) && !first;
  const divider = first
    ? ""
    : total || row.startsGroup
      ? `border-top:1px solid ${CARD_BORDER};`
      : `border-top:1px solid ${HAIRLINE};`;
  const pad = first ? "0 0 8px" : total || row.startsGroup ? "12px 0 8px" : "8px 0";
  const labelStyle = row.strong ? `color:${TEXT};font-weight:600;` : `color:${LABEL};`;
  const valueStyle = row.strong
    ? `font-size:16px;font-weight:700;color:${NAVY};`
    : `font-size:14px;font-weight:600;color:${NAVY};`;
  const labelWidth = amounts ? "100%" : "40%";
  const nowrap = amounts ? "white-space:nowrap;" : "";
  return (
    `<tr>` +
    `<td width="${labelWidth}" valign="top" style="padding:${pad};padding-right:12px;${divider}font-size:14px;line-height:1.5;${labelStyle}">${html(row.label)}</td>` +
    `<td valign="top" align="right" style="padding:${pad};${divider}line-height:1.5;text-align:right;${nowrap}${valueStyle}">${html(row.value)}</td>` +
    `</tr>`
  );
}

/** "Your trip", "Your payment": the white card of label/value rows. */
function brandRows(title: string | null, rows: DraftRow[], amounts: boolean): string {
  const label = title
    ? `<p style="margin:0 0 10px;font-size:11px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;color:${MUTED};">${html(title)}</p>`
    : "";
  const table = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">${rows.map((row, i) => brandRow(row, i, amounts)).join("")}</table>`;
  return box(
    `margin:0 0 24px;background-color:#ffffff;border:1px solid ${CARD_BORDER};border-radius:10px;`,
    `<td style="padding:18px 22px;">${label}${table}</td>`
  );
}

/** "What happens next": the soft box. One untitled line reads as a quiet aside. */
function brandList(title: string | null, items: string[]): string {
  const heading = title
    ? `<p style="margin:0 0 12px;font-size:13px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:${NAVY};">${html(title)}</p>`
    : "";
  const body =
    !title && items.length === 1
      ? `<p style="margin:0;font-size:14px;line-height:1.65;color:${MUTED};">${html(items[0] ?? "")}</p>`
      : `<ul style="margin:0;padding:0 0 0 18px;font-size:14px;line-height:1.65;color:${MUTED};">` +
        items
          .map(
            (item, i) =>
              `<li style="margin:0 0 ${i === items.length - 1 ? 0 : 6}px;">${html(item)}</li>`
          )
          .join("") +
        `</ul>`;
  return box(
    `margin:0 0 24px;background-color:${NEXT_BG};border:1px solid ${NEXT_BORDER};border-radius:10px;`,
    `<td style="padding:20px 22px;">${heading}${body}</td>`
  );
}

/** The one button: navy, centered, a table so Outlook draws it too. */
function brandButton(label: string, url: string): string {
  const href = safeHref(url);
  if (!href) {
    return `<p style="margin:0 0 18px;font-size:15px;line-height:1.75;color:${MUTED};">${html(`${label}: ${url}`)}</p>`;
  }
  return (
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:8px auto 28px;">` +
    `<tr><td align="center" bgcolor="${NAVY}" style="border-radius:10px;background-color:${NAVY};box-shadow:0 4px 16px rgba(39,68,92,0.28);">` +
    `<a href="${href}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:16px 36px;font-family:${FONT};font-size:15px;font-weight:600;line-height:1.2;color:#ffffff;text-decoration:none;border-radius:10px;">${html(label)}</a>` +
    `</td></tr></table>`
  );
}

/** The smaller link under the button: centered navy text, underlined so it reads as a link. */
function brandLink(label: string, url: string): string {
  const href = safeHref(url);
  if (!href) {
    return `<p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:${MUTED};text-align:center;">${html(`${label}: ${url}`)}</p>`;
  }
  return (
    `<p style="margin:0 0 24px;font-size:14px;line-height:1.6;text-align:center;">` +
    `<a href="${href}" target="_blank" rel="noopener noreferrer" style="color:${NAVY};font-weight:600;text-decoration:underline;">${html(label)}</a></p>`
  );
}

/** A line the guest mustn't miss, with the gold rule on its left. */
function brandCallout(title: string | null, text: string): string {
  const heading = title
    ? `<p style="margin:0 0 6px;font-size:14px;font-weight:600;color:${TEXT};">${html(title)}</p>`
    : "";
  return box(
    `margin:0 0 24px;background-color:#ffffff;border:1px solid ${CARD_BORDER};border-left:4px solid ${GOLD};border-radius:4px;`,
    `<td style="padding:16px 20px;">${heading}<p style="margin:0;font-size:14px;line-height:1.6;color:${MUTED};">${html(text)}</p></td>`
  );
}

function brandCode(code: string): string {
  return (
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:4px auto 24px;">` +
    `<tr><td align="center" style="padding:16px 24px 16px 32px;background-color:#ffffff;border:1px solid ${CARD_BORDER};border-radius:10px;font-family:${MONO};font-size:30px;font-weight:700;letter-spacing:0.3em;line-height:1.2;color:${NAVY};text-align:center;">${escapeHtml(code)}</td></tr>` +
    `</table>`
  );
}

function brandBlock(block: DraftBlock): string {
  switch (block.kind) {
    case "paragraph":
      return `<p style="margin:0 0 18px;font-size:15px;line-height:1.75;color:${MUTED};">${inlineHtml(block.text)}</p>`;
    case "rows":
      return brandRows(block.title, block.rows, block.amounts === true);
    case "list":
      return brandList(block.title, block.items);
    case "action":
      return brandButton(block.label, block.url);
    case "link":
      return brandLink(block.label, block.url);
    case "note":
      return `<p style="margin:24px 0 0;font-size:13px;line-height:1.6;color:${MUTED};">${html(block.text)}</p>`;
    case "callout":
      return brandCallout(block.title, block.text);
    case "code":
      return brandCode(block.code);
  }
}

function brandHtml(d: EmailDraft): string {
  const greeting = d.greeting
    ? `<p style="margin:0 0 18px;font-size:17px;font-weight:600;line-height:1.5;color:${TEXT};">${html(d.greeting)}</p>`
    : "";
  const signOff = d.signOff
    ? `<p style="margin:32px 0 0;font-size:15px;line-height:1.65;color:${TEXT};">${html(d.signOff)}<br>` +
      `<span style="display:inline-block;margin-top:8px;font-size:15px;font-weight:600;color:${NAVY};">KOS Yachts</span></p>`
    : "";
  const contact =
    d.footer === "contact"
      ? `<p style="margin:0 0 6px;font-size:13px;line-height:1.55;color:${MUTED};">${html(CONTACT_LINE)}</p>`
      : "";
  const footer =
    `<tr><td align="center" style="background-color:${FOOTER_BG};padding:22px 28px;text-align:center;border-top:1px solid ${FOOTER_BORDER};border-radius:0 0 12px 12px;font-family:${FONT};">` +
    `${contact}<p style="margin:8px 0 0;font-size:14px;font-weight:600;letter-spacing:0.02em;color:${NAVY};">KOS Yachts</p></td></tr>`;
  const phone =
    `@media only screen and (max-width:600px){` +
    `.kos-backdrop{padding:24px 12px 40px !important;}` +
    `.kos-content{padding:28px 22px 32px !important;}}`;

  return [
    head(d.subject, phone),
    `<body style="margin:0;padding:0;background-color:#ffffff;">`,
    preheader(d.previewText),
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" background="${BACKDROP_URL}" bgcolor="#ffffff" style="background-color:#ffffff;background-image:url('${BACKDROP_URL}');background-size:cover;background-position:center;">`,
    `<tr><td class="kos-backdrop" align="center" style="padding:40px 16px 56px;">`,
    `<!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td><![endif]-->`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;margin:0 auto;border-collapse:separate;background-color:${BG_WARM};border:1px solid rgba(178,163,122,0.25);border-radius:12px;box-shadow:0 4px 24px rgba(39,68,92,0.08),0 1px 2px rgba(0,0,0,0.04);">`,
    `<tr><td align="center" style="background-color:#ffffff;padding:30px 28px 22px;text-align:center;border-bottom:3px solid ${GOLD};border-radius:12px 12px 0 0;">`,
    `<img src="${LOGO_URL}" alt="KOS Yachts" width="72" height="72" style="display:inline-block;width:72px;height:72px;border:0;border-radius:50%;outline:none;text-decoration:none;">`,
    `</td></tr>`,
    `<tr><td class="kos-content" style="padding:36px 32px 40px;font-family:${FONT};color:${TEXT};text-align:left;">`,
    greeting,
    ...d.blocks.map(brandBlock),
    signOff,
    `</td></tr>`,
    footer,
    `</table>`,
    `<!--[if mso]></td></tr></table><![endif]-->`,
    `</td></tr></table>`,
    `</body></html>`,
  ].join("");
}

// ---------------------------------------------------------------------------
// The team layout
// ---------------------------------------------------------------------------

function teamRows(rows: DraftRow[]): string {
  const body = rows
    .map(
      (r) =>
        `<tr><td valign="top" style="padding:6px 14px 6px 0;font-size:13px;line-height:1.45;color:${MUTED};white-space:nowrap;vertical-align:top;">${html(r.label)}</td>` +
        `<td valign="top" style="padding:6px 0;font-size:14px;line-height:1.45;color:${TEXT};font-weight:${r.strong ? 700 : 500};">${html(r.value)}</td></tr>`
    )
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">${body}</table>`;
}

function teamBlock(block: DraftBlock): string {
  switch (block.kind) {
    case "paragraph":
      return `<p style="margin:0 0 12px;font-size:14px;line-height:1.55;color:${TEXT};">${inlineHtml(block.text)}</p>`;
    case "rows": {
      const title = block.title
        ? `<p style="margin:16px 0 4px;font-size:11px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:${MUTED};">${html(block.title)}</p>`
        : "";
      return `${title}${teamRows(block.rows)}`;
    }
    case "list":
      return (
        (block.title
          ? `<p style="margin:16px 0 4px;font-size:14px;font-weight:600;color:${TEXT};">${html(block.title)}</p>`
          : "") +
        `<ul style="margin:0 0 12px;padding:0 0 0 18px;font-size:14px;line-height:1.55;color:${TEXT};">` +
        block.items.map((item) => `<li>${html(item)}</li>`).join("") +
        `</ul>`
      );
    case "note":
    case "callout":
      return (
        `<p style="margin:16px 0 0;padding:12px 14px;background-color:${BG_WARM};border-left:3px solid ${GOLD};font-size:13px;line-height:1.5;color:${TEXT};">` +
        `${block.kind === "callout" && block.title ? `<strong>${html(block.title)}</strong><br>` : ""}${html(block.text)}</p>`
      );
    case "code":
      return `<p style="margin:12px 0;font-family:${MONO};font-size:20px;font-weight:700;letter-spacing:0.2em;color:${NAVY};">${escapeHtml(block.code)}</p>`;
    case "action": {
      const href = safeHref(block.url);
      if (!href) {
        return `<p style="margin:24px 0 0;font-size:14px;color:${TEXT};">${html(`${block.label}: ${block.url}`)}</p>`;
      }
      return (
        `<p style="margin:24px 0 0;"><a href="${href}" target="_blank" rel="noopener noreferrer" ` +
        `style="display:inline-block;background-color:${NAVY};color:#ffffff;text-decoration:none;font-family:${FONT};font-weight:600;font-size:14px;line-height:1.2;padding:10px 18px;border-radius:999px;">${html(block.label)}</a></p>`
      );
    }
    case "link": {
      const href = safeHref(block.url);
      const label = href
        ? `<a href="${href}" target="_blank" rel="noopener noreferrer" style="color:${NAVY};font-weight:600;">${html(block.label)}</a>`
        : html(`${block.label}: ${block.url}`);
      return `<p style="margin:12px 0 0;font-size:13px;line-height:1.5;color:${TEXT};">${label}</p>`;
    }
  }
}

function teamHtml(d: EmailDraft): string {
  const heading = d.heading
    ? `<h1 style="margin:0 0 16px;font-size:20px;line-height:1.35;font-weight:700;color:${NAVY};">${html(d.heading)}</h1>`
    : "";
  const greeting = d.greeting
    ? `<p style="margin:0 0 12px;font-size:14px;color:${TEXT};">${html(d.greeting)}</p>`
    : "";
  return [
    head(d.subject),
    `<body style="margin:0;padding:0;background-color:${BG_LIGHT};">`,
    preheader(d.previewText),
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${BG_LIGHT}" style="background-color:${BG_LIGHT};">`,
    `<tr><td align="center" style="padding:24px 16px;">`,
    `<!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td><![endif]-->`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;margin:0 auto;border-collapse:separate;background-color:#ffffff;border:1px solid ${BORDER};border-radius:12px;">`,
    `<tr><td style="padding:28px 28px 24px;font-family:${FONT};color:${TEXT};text-align:left;">`,
    `<p style="margin:0 0 4px;font-size:11px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:${GOLD};">${html(d.eyebrow || "KOS admin")}</p>`,
    heading,
    greeting,
    ...d.blocks.map(teamBlock),
    `</td></tr></table>`,
    `<!--[if mso]></td></tr></table><![endif]-->`,
    `</td></tr></table>`,
    `</body></html>`,
  ].join("");
}

/** The email's HTML in its layout: escaped, inline-styled, ready to send. */
export function draftToHtml(d: EmailDraft): string {
  return d.layout === "team" ? teamHtml(d) : brandHtml(d);
}
