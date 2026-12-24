import { WHY_THIS_EMAIL } from "@/features/marketing/domain/email-words";
import { emailPhoto } from "@/features/marketing/domain/photo-sizes";
import { offerPath } from "@/features/offers/domain/offer-rules";
import { escapeHtml, GOLD, NAVY } from "@/features/messaging/templates/layout";

/**
 * Builds a campaign's email, HTML and plain text, from what the team typed.
 * Pure and browser-safe: the editor's live preview, the test send, the real
 * broadcast and the welcome email all render through here, so they can't
 * drift apart.
 *
 * Body format: blank lines separate paragraphs; **bold**, [text](https://…)
 * links and {{first_name}} are allowed. Everything else is escaped.
 */

export interface CampaignEmailContent {
  previewText: string;
  heading: string;
  body: string;
  imageUrl: string | null;
  buttonLabel: string | null;
  buttonUrl: string | null;
  /** The code shown under the message (offerForEmail). */
  offer: CampaignEmailOffer | null;
}

export interface CampaignEmailOffer {
  code: string;
  /** "10% off the charter" */
  gives: string;
  /** "Mon, Jan 4"; null when the offer has no end. */
  bookBy: string | null;
}

type CampaignEmailMode =
  /** Sent through Resend: per-contact placeholders stay for Resend to fill. */
  | { kind: "broadcast"; mailingAddress: string }
  /** Preview and test sends: placeholders filled in here. */
  | { kind: "sample"; mailingAddress: string; firstName: string }
  /** One person's own email (the welcome email): their name, and KOS's own unsubscribe link. */
  | { kind: "single"; mailingAddress: string; firstName: string; unsubscribeUrl: string };

const INK = "#334155";
const MUTED = "#64748b";
/** Fixed, like the transactional layout's: a mail client can't reach a local or preview site. */
const ASSET_BASE = "https://www.kosyachts.com";
const LOGO_URL = `${ASSET_BASE}/icons/transparent-logo.png`;

/** Resend fills these per contact when the broadcast goes out. */
const RESEND_FIRST_NAME = "{{{contact.first_name|there}}}";
const RESEND_UNSUBSCRIBE = "{{{RESEND_UNSUBSCRIBE_URL}}}";

/** What the team types where the name goes. */
const FIRST_NAME = /\{\{\s*first_name\s*\}\}/gi;

/** Only web, email and phone links make it into an email. */
export function safeUrl(url: string | null | undefined): string | null {
  const trimmed = (url ?? "").trim();
  return /^(https?:\/\/|mailto:|tel:)/i.test(trimmed) ? trimmed : null;
}

/** The name to greet them by, as plain text. */
function firstName(mode: CampaignEmailMode): string {
  return mode.kind === "broadcast" ? RESEND_FIRST_NAME : mode.firstName || "there";
}

function unsubscribeLink(mode: CampaignEmailMode): string {
  if (mode.kind === "broadcast") return RESEND_UNSUBSCRIBE;
  return mode.kind === "single" ? mode.unsubscribeUrl : "#";
}

function inlineHtml(text: string, mode: CampaignEmailMode): string {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label: string, url: string) => {
      const href = safeUrl(url.replace(/&amp;/g, "&"));
      return href
        ? `<a href="${escapeHtml(href)}" style="color:${NAVY};font-weight:600;text-decoration:underline;">${label}</a>`
        : match;
    })
    .replace(FIRST_NAME, () => escapeHtml(firstName(mode)))
    .replace(/\n/g, "<br>");
}

function inlineText(text: string, mode: CampaignEmailMode): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, "$1 ($2)")
    .replace(FIRST_NAME, () => firstName(mode));
}

function paragraphs(body: string): string[] {
  return body
    .replace(/\r\n/g, "\n")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** An offer's own button: it opens the site with the code filled in. */
export const offerButton = (code: string) => ({
  label: `Book with ${code}`,
  url: `${ASSET_BASE}${offerPath(code)}`,
});

/** The button as typed; with an offer and none typed, one that opens the site with the code filled in. */
function buttonOf(content: CampaignEmailContent): { label: string; url: string } | null {
  const label = content.buttonLabel?.trim();
  const url = safeUrl(content.buttonUrl);
  if (label && url) return { label, url };
  const code = content.offer?.code;
  if (!code || label || content.buttonUrl?.trim()) return null;
  return offerButton(code);
}

/** The code, large, over what it gives and its last day. Tables and inline styles, for mail apps. */
function offerHtml(offer: CampaignEmailOffer): string {
  const line = (text: string, weight: number) =>
    `<p style="margin:6px 0 0;font-size:16px;line-height:24px;font-weight:${weight};color:${INK};">${escapeHtml(text)}</p>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 22px;"><tr><td align="center" style="padding:22px 20px;border:2px solid ${GOLD};border-radius:12px;background-color:#faf7f0;">
<p style="margin:0;font-size:30px;line-height:36px;font-weight:800;letter-spacing:3px;color:${NAVY};">${escapeHtml(offer.code)}</p>
${line(offer.gives, 600)}
${offer.bookBy ? line(`Book by ${offer.bookBy}`, 400) : ""}
</td></tr></table>`;
}

export function renderCampaignEmail(
  content: CampaignEmailContent,
  mode: CampaignEmailMode
): { html: string; text: string } {
  const unsubscribe = unsubscribeLink(mode);
  const image = safeUrl(content.imageUrl);
  const { offer } = content;
  const button = buttonOf(content);
  const address = mode.mailingAddress.trim();

  const bodyHtml = paragraphs(content.body)
    .map(
      (p) =>
        `<p style="margin:0 0 18px;font-size:16px;line-height:26px;color:${INK};">${inlineHtml(p, mode)}</p>`
    )
    .join("\n");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="x-apple-disable-message-reformatting">
<title>${escapeHtml(content.heading || "KOS Yachts")}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f1ea;font-family:Montserrat,'Helvetica Neue',Arial,sans-serif;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(content.previewText)}&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f1ea;">
<tr><td align="center" style="padding:32px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#ffffff;border-radius:14px;overflow:hidden;">
<tr><td align="center" style="padding:28px 24px 20px;border-bottom:3px solid ${GOLD};">
<img src="${LOGO_URL}" width="64" height="64" alt="KOS Yachts" style="display:block;width:64px;height:64px;border-radius:50%;">
</td></tr>
${image ? `<tr><td><img src="${escapeHtml(emailPhoto(image))}" width="600" alt="" style="display:block;width:100%;max-width:600px;height:auto;"></td></tr>` : ""}
<tr><td style="padding:32px 32px 14px;">
${content.heading.trim() ? `<h1 style="margin:0 0 18px;font-size:26px;line-height:32px;font-weight:800;color:${NAVY};">${inlineHtml(content.heading.trim(), mode)}</h1>` : ""}
${bodyHtml}
${offer ? offerHtml(offer) : ""}
${
  button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 18px;"><tr><td style="border-radius:999px;background-color:${NAVY};">
<a href="${escapeHtml(button.url)}" style="display:inline-block;padding:14px 30px;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:999px;">${escapeHtml(button.label)}</a>
</td></tr></table>`
    : ""
}
</td></tr>
<tr><td style="padding:22px 32px 30px;border-top:1px solid #e2e8f0;">
<p style="margin:0 0 8px;font-size:12px;line-height:18px;color:${MUTED};">${WHY_THIS_EMAIL}</p>
${address ? `<p style="margin:0 0 8px;font-size:12px;line-height:18px;color:${MUTED};">${escapeHtml(address).replace(/\n/g, "<br>")}</p>` : ""}
<p style="margin:0;font-size:12px;line-height:18px;"><a href="${escapeHtml(unsubscribe)}" style="color:${MUTED};text-decoration:underline;">Unsubscribe</a></p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  const text = [
    content.heading.trim() ? inlineText(content.heading.trim(), mode) : null,
    ...paragraphs(content.body).map((p) => inlineText(p, mode)),
    offer
      ? `${offer.code}: ${offer.gives}.${offer.bookBy ? ` Book by ${offer.bookBy}.` : ""}`
      : null,
    button ? `${button.label}: ${button.url}` : null,
    "—",
    WHY_THIS_EMAIL,
    address || null,
    `Unsubscribe: ${unsubscribe}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  return { html, text };
}
