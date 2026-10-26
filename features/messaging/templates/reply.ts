import type { DraftBlock } from "./draft";
import type { Built } from "./guest";
import type { TemplateData } from "./index";

/**
 * guest.reply: a staff member's own words to a guest, sent from a lead or a
 * trip (PORTALS 6.1 b, the in-app Reply). The email in the house layout with
 * no greeting of ours (they write their own), the text as written.
 * Outbound only: the guest's answer comes back to the inbox (threading is
 * Later, 10.5). Registered in guestTemplates with the other guest mail.
 */

/** The preview line: the start of the message, cut at a word. */
function preview(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= 110) return flat;
  const cut = flat.slice(0, 110);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 60))}…`;
}

export function guestReply(d: TemplateData["guest.reply"]): Built {
  // Each line they wrote is its own paragraph, so their breaks survive.
  const blocks: DraftBlock[] = d.text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((text) => ({ kind: "paragraph", text }));
  return {
    email: {
      subject: d.tripRef ? `About your trip ${d.tripRef} — KOS Yachts` : "Your charter with KOS Yachts",
      previewText: preview(d.text),
      layout: "brand",
      greeting: null,
      blocks,
      signOff: "Warm regards,",
      footer: "contact",
    },
    sms: `KOS Yachts: ${d.text.replace(/\s+/g, " ").trim()}`,
  };
}
