/** What every text has in common. Pure, and safe in the browser: the previews use it too. */

/** Every text ends with this. Twilio itself handles STOP and HELP replies. */
export const STOP_LINE = "Reply STOP to opt out.";

/** The text as it goes out: with the STOP line, once. */
export function withStopLine(body: string): string {
  const text = body.trimEnd();
  return text.endsWith(STOP_LINE) ? text : `${text}\n${STOP_LINE}`;
}

/** The characters phones send 160 to a message (GSM 03.38); the ones in GSM_DOUBLE count as two. */
const GSM_SINGLE = new Set(
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà"
);
const GSM_DOUBLE = new Set("\f^{}\\[~]|€");

/**
 * How long a text is, and how many messages carriers bill it as: 160 characters fit in one, 153 in
 * each of several. One character outside that alphabet (an emoji) makes it 70 and 67.
 */
export function smsLength(text: string): { characters: number; messages: number } {
  let units = 0;
  for (const char of text) {
    if (GSM_SINGLE.has(char)) units += 1;
    else if (GSM_DOUBLE.has(char)) units += 2;
    else {
      const wide = text.length;
      return { characters: wide, messages: wide <= 70 ? 1 : Math.ceil(wide / 67) };
    }
  }
  return { characters: units, messages: units <= 160 ? 1 : Math.ceil(units / 153) };
}

/**
 * A text message in the GSM 7-bit alphabet where the copy allows: a single
 * curly quote, dash or middle dot makes the carrier send the whole message in
 * 70-character parts instead of 160. " · " reads as ", ", dashes as "-", and
 * the narrow spaces Intl puts before AM/PM as plain ones.
 */
export function gsmSafe(text: string): string {
  return text
    .replace(/\s+·\s+/g, ", ")
    .replace(/·/g, "-")
    .replace(/[–—−]/g, "-")
    .replace(/[‘’‛′]/g, "'")
    .replace(/[“”″]/g, '"')
    .replace(/…/g, "...")
    .replace(/[   ]/g, " ");
}
