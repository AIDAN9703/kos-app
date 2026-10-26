/**
 * A calendar invite (RFC 5545) for one event, as a file to attach. Pure: the
 * stamp and version come from the message's payload, so a retry builds the
 * same file. METHOD:PUBLISH: "add this to your calendar", with no RSVP. The
 * same UID again, with a higher SEQUENCE, updates the event it added.
 */

export interface CalendarEvent {
  /** Stable per thing scheduled ("<trip boat id>@kosyachts.com"). */
  uid: string;
  /** ISO times. */
  startsAt: string;
  endsAt: string;
  /** When this version was made (ISO): DTSTAMP, and the SEQUENCE that orders versions. */
  issuedAt: string;
  summary: string;
  location: string | null;
  description: string;
  /** Not settled yet: shown as tentative. */
  tentative: boolean;
}

/** SEQUENCE counts minutes from here, so a later version is always higher and stays small. */
const SEQUENCE_EPOCH_MS = Date.UTC(2026, 0, 1);

/** "2026-11-08T18:00:00.000Z" → "20261108T180000Z". */
function utcStamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) throw new RangeError(`Not a time: ${iso}`);
  return d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

/** TEXT values: backslash, semicolon and comma escaped; a line break is "\n". */
export function icsText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/** UTF-8 octets of one code point. */
function octets(codePoint: number): number {
  if (codePoint < 0x80) return 1;
  if (codePoint < 0x800) return 2;
  return codePoint < 0x10000 ? 3 : 4;
}

/**
 * A content line folded at 75 octets: each further piece on its own line,
 * starting with a space (which counts toward its 75). Never splits a character.
 */
export function foldLine(line: string): string {
  const pieces: string[] = [];
  let piece = "";
  let size = 0;
  for (const ch of line) {
    const n = octets(ch.codePointAt(0)!);
    const limit = pieces.length === 0 ? 75 : 74;
    if (size + n > limit) {
      pieces.push(piece);
      piece = "";
      size = 0;
    }
    piece += ch;
    size += n;
  }
  pieces.push(piece);
  return pieces.join("\r\n ");
}

/** The .ics file's text, CRLF line endings. */
export function calendarFile(e: CalendarEvent): string {
  const issued = new Date(e.issuedAt).getTime();
  const sequence = Math.max(0, Math.floor((issued - SEQUENCE_EPOCH_MS) / 60_000));
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//KOS Yachts//Trips//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${icsText(e.uid)}`,
    `DTSTAMP:${utcStamp(e.issuedAt)}`,
    `SEQUENCE:${sequence}`,
    `DTSTART:${utcStamp(e.startsAt)}`,
    `DTEND:${utcStamp(e.endsAt)}`,
    `SUMMARY:${icsText(e.summary)}`,
    ...(e.location ? [`LOCATION:${icsText(e.location)}`] : []),
    `DESCRIPTION:${icsText(e.description)}`,
    `STATUS:${e.tentative ? "TENTATIVE" : "CONFIRMED"}`,
    "TRANSP:OPAQUE",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.map(foldLine).join("\r\n")}\r\n`;
}
