/**
 * What a file itself says about its people: who asked not to be emailed. An
 * old list out of Resend, Mailchimp or GoHighLevel keeps the people who
 * unsubscribed, marked in a column of its own, and adding them with the rest
 * would sign them up again. Pure and browser-safe.
 */

/** "UNSUB_TIME", "emailOptOut", "E-mail Status" and "Subscribed (Yes/No)" as plain lowercase words. */
const headingWords = (heading: string) =>
  heading
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[\s_-]+/g, " ")
    .trim()
    .toLowerCase()
    .replace(/\be mail/g, "email")
    .replace(/\bdon['’]?t\b/g, "do not")
    // The answers it offers aren't part of the question: "no" would turn it round.
    .replace(/\b(yes|y|true) ?(\/|,|or) ?(no|n|false)\b/g, "");

/** A link, or a waiver's photo release: it says nothing about email. */
const SOMETHING_ELSE = /\b(link|url|photos?|media|insurance)\b/;
/** Texts and calls: another agreement, unless the column is about email too ("Email and text opt-in"). */
const TEXTS_OR_CALLS = /\b(sms|texts?|phone|calls?|whatsapp|voicemail)\b/;
const notAboutEmail = (words: string) =>
  SOMETHING_ELSE.test(words) || (TEXTS_OR_CALLS.test(words) && !/\bemails?\b/.test(words));
/** Headed "Unsubscribed", "Opted out", "Do not contact", "DND", "Bounced": a yes, a date or a reason means out. */
const SAYS_OUT =
  /unsub|opt(ed)? ?out|do not (contact|email|mail|disturb|market)|\b(dnd|dnc|bounced?|complained|clean (time|campaign))\b|suppress|spam/;
/** Headed "Subscribed", "Opted in", "Accepts email marketing": a no means out. */
const SAYS_IN =
  /subscribed|opt(ed)? ?in\b|accepts .*marketing|(email|marketing) (consent|permission)|newsletter/;
/**
 * Headed "Email Marketing", "Receive emails?", "OK to email", "Mailing list",
 * "Subscribe": it may ask whether they want email, or be something else
 * ("Email type"). Only its cells tell: every one a yes or a no.
 */
const ABOUT_EMAIL =
  /\b(emails?|marketing|promos?|promotions?|promotional|offers?|mailing list|news|subscribers?|subscribe|subscription)\b/;
/** The same turned round, "No marketing emails" or "Exclude from mailing list": a yes means out. */
const TURNED_ROUND = /\b(no|not|never|stop|exclude[ds]?|removed?|block(ed)?|declined?)\b/;
/** A yes or a no about the address or an email KOS sent, not about what they want. */
const A_FACT =
  /\b(verified|valid|validated|confirmed|sent|opened|clicked|delivered|received|receipts?|reminders?|invoices?|codes?|used|redeemed|applied)\b/;
const SAYS_WHICH = /\bstatus\b/;

const BLANK = new Set(["", "-", "--", "n/a", "na", "null", "none"]);
const NO = new Set(["no", "n", "false", "f", "0", "never", "off", "unchecked"]);
const YES = new Set(["yes", "y", "true", "t", "1", "always", "on", "ok", "x", "checked"]);
/** A word that means out wherever it stands: a status, or a tag among others. */
const OUT_WORD =
  /^(unsubscribed|opted[ -]?out|do not (contact|e-?mail|mail|disturb)|dnd|dnc|no emails?|(not|non|never)[ -]subscribed)$/;
/** The ones only a status column uses: "Cleaned" beside a boat's name is something else. */
const OUT_STATUS = /^(unsubscribe|bounced|hard bounced?|cleaned|complained|suppressed)$/;

const cellWords = (cell: string | undefined) =>
  (cell ?? "")
    .replace(/[\s_]+/g, " ")
    .trim()
    .toLowerCase();

type Kind = "OUT" | "IN" | "STATUS" | null;

/** What a column says about its people, from its heading and, where that isn't enough, its cells (cellWords). */
function kindOf(heading: string, cells: () => string[]): Kind {
  const h = headingWords(heading);
  if (notAboutEmail(h)) return null;
  if (SAYS_OUT.test(h)) return "OUT";
  if (SAYS_IN.test(h)) return TURNED_ROUND.test(h) ? "OUT" : "IN";
  if (ABOUT_EMAIL.test(h) && !A_FACT.test(h)) {
    const filled = cells().filter((cell) => !BLANK.has(cell));
    if (filled.length > 0 && filled.every((cell) => YES.has(cell) || NO.has(cell))) {
      return TURNED_ROUND.test(h) ? "OUT" : "IN";
    }
  }
  return SAYS_WHICH.test(h) ? "STATUS" : null;
}

/** This column's cell says its person is out. */
function saysOut(kind: Kind, cell: string): boolean {
  if (BLANK.has(cell)) return false;
  if (OUT_WORD.test(cell)) return true;
  if (kind === "OUT") return !NO.has(cell) && cell !== "subscribed" && cell !== "inactive";
  if (kind === "IN") return NO.has(cell);
  return kind === "STATUS" && OUT_STATUS.test(cell);
}

export interface FileAnswers {
  /** This row's person is marked as out: unsubscribed, or not to be emailed. */
  isOut(row: string[]): boolean;
  /**
   * The file has a column for it and marks some of its people: the rest
   * didn't ask. False for a plain list of addresses.
   */
  marksWho: boolean;
}

/** Reads a file's own marks: its headings ([] when it has none) and the rows under them. */
export function answersIn(headings: string[], rows: string[][]): FileAnswers {
  const kinds = headings.map((heading, i) =>
    kindOf(heading, () => rows.map((row) => cellWords(row[i])))
  );
  const inColumn = (row: string[]) =>
    kinds.some((kind, i) => kind !== null && saysOut(kind, cellWords(row[i])));
  // A tag anywhere ("boat show, unsubscribed") counts too, whatever its column is called.
  const inTag = (row: string[]) =>
    row.some(
      (cell, i) =>
        !notAboutEmail(headingWords(headings[i] ?? "")) &&
        cell.split(/[,;|]/).some((tag) => OUT_WORD.test(cellWords(tag)))
    );
  return {
    isOut: (row) => inColumn(row) || inTag(row),
    marksWho: rows.some(inColumn),
  };
}
