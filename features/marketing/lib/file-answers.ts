/**
 * What a file itself says about its people: who asked not to be emailed. An
 * old list out of Resend, Mailchimp or GoHighLevel keeps the people who
 * unsubscribed, marked in a column of its own, and adding them with the rest
 * would sign them up again. What each heading asks is heading-question.ts.
 *
 * Nothing is guessed, and nothing that can't be read is passed over in
 * silence: a cell that is neither a yes nor a no holds its person back, and a
 * column that can't be read at all holds the file. Pure and browser-safe.
 */

import { headingWords, notAboutEmail, questionOf, type HeadingQuestion } from "./heading-question";

const BLANK = new Set(["", "-", "--", "n/a", "na", "null", "none", "[]"]);
const NO = new Set(["no", "n", "nope", "false", "f", "0", "never", "off", "unchecked", "disabled"]);
const YES = new Set(
  ["yes", "y", "yep", "yes please", "sure", "true", "t", "1", "always", "on", "ok", "okay"].concat(
    ["x", "✓", "✔", "☑", "✅", "checked", "accepted", "agreed", "granted", "given", "allowed"],
    ["enabled", "active", "confirmed"]
  )
);
/** "No - asked in March", "Yes 1/2/2026": a remark that takes it back makes it neither. */
const NO_AND_WHY =
  /^no(pe)?( ?[-–—,;:.!(]| \d)(?!.*\b(but|only|except|unless|until|yes|ok|okay|sure)\b)/;
const YES_AND_WHY =
  /^(yes|yep|ok|okay|sure)( ?[-–—,;:.!(]| \d)(?!.*(\b(but|only|except|unless|until|no|not|never|stop|sms|texts?|calls?)\b|n['’]t\b|unsub|opt(ed)?[ -]?out))/;
/** A word that means out wherever it stands: a status, or a tag among others. */
const OUT_WORD =
  /^(unsubscribed|opted[ -]?out|do not (contact|e-?mail|mail|disturb)|dnd|dnc|no emails?|(not|non|never)[ -]subscribed)$/;
/** The ones only a column about it uses: "Cleaned" or "Opt out" beside a boat's name is something else. */
const OUT_STATUS =
  /^(unsubscribe|opt[ -]?out|bounced|hard bounced?|cleaned|complained|suppressed)$/;
/** The same said as a tag. */
const OUT_TAG = /^(unsubscribe|opt[ -]?out)$/;
/** Columns of free words: tags, and what someone wrote beside a person. */
const FREE_WORDS = /\b(tags?|labels?|notes?|comments?)\b/;
/** "Unsubscribed by contact", "Spam complaint", "asked us not to email": somebody has to look at what it means. */
const MENTIONS_OUT =
  /unsub|\bopt(ed|ing|s)?[ -]?out\b|\bspam\b|\bcomplain|\b(not|never|stop|no more|no) (to )?(be )?(e-?mail(s|ed|ing)?|mail(ed|ings?)?|contact(ed|ing)?|marketing)\b|\bdon['’]?t (e-?mail|mail|contact)\b/;
/** A no to the email itself, whichever way round the heading asks. In a status it may be a trip's or a quote's. */
const TURNED_DOWN =
  /^(declined|refused|denied|rejected|not interested|no,? (thanks|thank you|thx))$/;
/** Means in, whichever way round the heading asks. */
const IN_WORD = /^(in|subscribed|opt(ed)?[ -]?in)$/;
/** Beside "Bounced" in a column about email: an address that works. */
const WORKS = /^(valid|verified|deliverable|delivered|engaged)$/;
/** Under "Unsubscribed" any other text is a reason, but not these. */
const NOBODY_KNOWS =
  /^(\?+|unknown|unsure|not sure|not yet|maybe|pending|undecided|tbd|tbc|do not know|don['’]?t know)$/;

const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?";
/** "2026-01-02 10:00:00", "1/2/26", "Jan 2, 2026", "2 January 2026", "March 2026": the day they answered. */
const A_DATE = new RegExp(
  `^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*,? )?(?:\\d{1,4}[-/.]\\d{1,2}[-/.]\\d{1,4}|(?:\\d{1,2}(?:st|nd|rd|th)?[ -])?${MONTH},?[ -]\\d{1,4}(?:st|nd|rd|th)?(?:,? ?\\d{4})?)(?:[ t,]+[\\d:.]+ ?(?:am|pm)?(?: ?(?:z|utc|gmt|[ecmp][sd]?t)| ?[+-]\\d\\d:?\\d\\d)?)?$`
);

/** A cell as plain lowercase words, without the full stop of "No." */
const cellWords = (cell: string | undefined) =>
  (cell ?? "")
    .replace(/[\s_]+/g, " ")
    .trim()
    .toLowerCase()
    .replace(/ ?[.!]+$/, "");

/** An empty cell, or one that only says so ("N/A", "-"). */
export const saysNothing = (cell: string | undefined) => BLANK.has(cellWords(cell));

/**
 * What a cell answers, by itself (cellWords). A yes or a no is to whatever
 * the heading asks; OUT and IN mean the same under any heading ("Declined"
 * is a no to the email, not to "No marketing emails"), a plain "in" aside
 * (readCell).
 */
function answerOf(cell: string): "YES" | "NO" | "OUT" | "IN" | null {
  if (YES.has(cell) || YES_AND_WHY.test(cell)) return "YES";
  // A plain "out" only here: as a trip's status it's the boat that is.
  if (cell === "out" || [TURNED_DOWN, OUT_WORD, OUT_STATUS].some((w) => w.test(cell))) return "OUT";
  if (NO.has(cell) || NO_AND_WHY.test(cell)) return "NO";
  return IN_WORD.test(cell) ? "IN" : null;
}

const isAddress = (cell: string) => /\S@\S/.test(cell);

/** The column holds addresses, not answers: "Newsletter email", or "Secondary email" with a "no" here and there. */
function holdsAddresses({ onlyEmail }: HeadingQuestion, filled: string[]): boolean {
  const addresses = filled.filter(isAddress).length;
  // A plain "out" is somebody's answer, whatever the heading or else was typed in the column.
  if (addresses === 0 || filled.includes("out")) return false;
  return (
    addresses * 2 >= filled.length || (onlyEmail && !filled.some((c) => answerOf(c) === "YES"))
  );
}

/** Headings that could be the mailing list's or a trip's: an "Out" under one may be off the list, or on a boat. */
const COULD_BE_THE_LIST =
  /^(on (the |our )?list|((contact|customer|client|guest) )?(list|status)|contact|comms)$/;

/** Its numbers go past 1 and it has no other answers: it counts something ("Emails": 0, 1, 12). */
const counts = (filled: string[]) =>
  filled.some((cell) => /^\d+$/.test(cell) && Number(cell) > 1) &&
  filled.every((cell) => /^\d+$/.test(cell) || answerOf(cell) === null);

interface Column {
  /** What a yes in it means, or that it holds the status of something else ("Trip status"). */
  kind: "OUT" | "IN" | "STATUS";
  /** What a cell means that is neither a yes nor a no; in a STATUS, what a plain "out" does. */
  other: "OUT" | "IN" | "UNREADABLE";
}

/**
 * What a column says about its people, from its heading and its filled cells
 * (cellWords): all of them, and those in a row with an address, which a total
 * under the list isn't. HOLD: it's about marketing email, but what a yes in
 * it means or what its cells say can't be told. Null: it says nothing of it.
 */
function columnOf(
  heading: string,
  cells: () => { all: string[]; filled: string[] }
): Column | "HOLD" | null {
  const question = questionOf(heading);
  const words = headingWords(heading);
  const none: Column | null = COULD_BE_THE_LIST.test(words)
    ? { kind: "STATUS", other: "UNREADABLE" }
    : /\bstatus\b/.test(words) && !notAboutEmail(words)
      ? { kind: "STATUS", other: "IN" }
      : null;
  if (!question) return none;
  if (question.takesReasons) return { kind: "OUT", other: "OUT" };
  if (question.tellsWhen) return { kind: "IN", other: "IN" };

  const { all, filled } = cells();
  if (holdsAddresses(question, filled) || (!question.sure && counts(filled))) return none;
  const answers = all.map(answerOf);
  const answered = answers.some((answer) => answer !== null);
  if (question.yes === "UNCLEAR") {
    // Its "Subscribed" and "Unsubscribed" say it themselves. A plain yes, or a date, could be either.
    if (answers.some((a) => a === "YES" || a === "NO") || filled.some((c) => A_DATE.test(c))) {
      return "HOLD";
    }
    if (question.turned && all.includes("in")) return "HOLD";
    if (answered) return { kind: "IN", other: "UNREADABLE" };
    return question.sure && filled.length > 0 ? "HOLD" : none;
  }
  if (answered || (question.sure && filled.some((cell) => A_DATE.test(cell)))) {
    return { kind: question.yes, other: "UNREADABLE" };
  }
  return question.sure && filled.length > 0 ? "HOLD" : none;
}

/** What this column's cell (cellWords) says about its person. A blank is no answer: they stay in. */
function readCell({ kind, other }: Column, cell: string): "OUT" | "IN" | "UNREADABLE" {
  if (BLANK.has(cell)) return "IN";
  if (kind === "STATUS") {
    if (OUT_WORD.test(cell) || OUT_STATUS.test(cell)) return "OUT";
    if (cell === "out") return other;
    return MENTIONS_OUT.test(cell) ? "UNREADABLE" : "IN";
  }
  const answer = answerOf(cell);
  // "Do not contact: In" may be in that list, or still on ours.
  if (kind === "OUT" && cell === "in") return "UNREADABLE";
  if (answer === "OUT" || answer === "IN") return answer;
  // "Do not contact: No, he asked" may be a no to either.
  if (answer === "NO" && kind === "OUT" && !NO.has(cell)) return "UNREADABLE";
  if (answer !== null) return (answer === "YES") === (kind === "OUT") ? "OUT" : "IN";
  if (A_DATE.test(cell)) return kind;
  if (kind === "OUT") {
    if (cell === "inactive") return "IN";
    return NOBODY_KNOWS.test(cell) ? "UNREADABLE" : other;
  }
  return WORKS.test(cell) ? "IN" : other;
}

export interface FileAnswers {
  /** This row's person is marked as out: unsubscribed, or not to be emailed. */
  isOut(row: string[]): boolean;
  /** What this row has where a yes or a no should be ("Unknown"), or null when its answer can be read. */
  unreadable(row: string[]): string | null;
  /**
   * The file marks some of its people, in a column for it or with a tag, or
   * may: the rest didn't ask. False for a plain list of addresses.
   */
  marksWho: boolean;
  /** The headings it read who is out from: its columns that answer it, and any other that marks someone. */
  readFrom: string[];
  /** The headings of the columns about marketing email that can't be read: with one, nobody in the file is safe to use. */
  unreadColumns: string[];
}

/** Reads a file's own marks: its headings ([] when it has none) and the rows under them. */
export function answersIn(headings: string[], rows: string[][]): FileAnswers {
  const people = rows.filter((row) => row.some(isAddress));
  const filledIn = (some: string[][], i: number) =>
    some.map((row) => cellWords(row[i])).filter((cell) => !BLANK.has(cell));
  const read = headings.map((heading, i) =>
    columnOf(heading, () => ({ all: filledIn(rows, i), filled: filledIn(people, i) }))
  );
  const columns = read.map((column) => (column === "HOLD" ? null : column));
  const reading = (row: string[], i: number) => {
    const column = columns[i];
    return column ? readCell(column, cellWords(row[i])) : null;
  };
  /** It answers whether they're out: an "Opt-in date" doesn't, nor does a trip's "Completed". */
  const says = (row: string[], i: number) => {
    const column = columns[i];
    if (!column) return false;
    if (reading(row, i) !== "IN") return true;
    return column.kind !== "STATUS" && answerOf(cellWords(row[i])) !== null;
  };
  const isFree = headings.map(headingWords).map((h) => FREE_WORDS.test(h) && !notAboutEmail(h));
  // A tag anywhere ("boat show, unsubscribed") counts too, whatever its column is called.
  const tagged = (cell: string | undefined, i: number) =>
    !notAboutEmail(headingWords(headings[i] ?? "")) &&
    (cell ?? "").split(/[,;|]/).some((tag) => {
      const words = cellWords(tag);
      return OUT_WORD.test(words) || (isFree[i] && OUT_TAG.test(words));
    });
  /** Its tags or notes say something about it that isn't one of those words. */
  const mentioned = (cell: string | undefined, i: number) =>
    isFree[i] && MENTIONS_OUT.test(cellWords(cell));
  const isOut = (row: string[]) =>
    columns.some((_, i) => reading(row, i) === "OUT") || row.some(tagged);
  return {
    isOut,
    unreadable(row) {
      if (isOut(row)) return null;
      const at = headings.findIndex(
        (_, i) => reading(row, i) === "UNREADABLE" || mentioned(row[i], i)
      );
      return at < 0 ? null : row[at];
    },
    marksWho: rows.some(
      (row) => columns.some((column, i) => column && reading(row, i) !== "IN") || row.some(tagged)
    ),
    readFrom: headings.filter(
      (heading, i) =>
        heading.trim() !== "" &&
        rows.some((row) => says(row, i) || tagged(row[i], i) || mentioned(row[i], i))
    ),
    unreadColumns: headings.filter((_, i) => read[i] === "HOLD"),
  };
}
