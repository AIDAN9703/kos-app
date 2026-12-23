/**
 * Reads a list of people from a CSV file (QuickBooks, a waiver app, a Google
 * Sheet tab) for Mailing list > Add contacts. Pure and browser-safe: the sheet
 * says what a file would do before anything is saved, and the server checks
 * each address again with the same function.
 *
 * Every row ends up somewhere: its people, a skipped row with its reason, or
 * the people whose answer staff have to look at. Only a file with a yes or no
 * column nobody can read is held whole.
 */

import { isBookingSiteAddress, isRealEmail } from "@/features/marketing/domain/mailable";
import { cleanEmail, parseCsv, type ImportedContact } from "./contact-import";
import { answersIn, saysNothing } from "./file-answers";

/**
 * What a file is for:
 * - ADD: these people join the mailing list.
 * - OPT_OUT: these people asked not to be emailed.
 */
export const IMPORT_MODES = ["ADD", "OPT_OUT"] as const;
export type ImportMode = (typeof IMPORT_MODES)[number];

/** The most rows one file holds. */
export const FILE_MAX = 20_000;

/** Why a row was left out, in the order the sheet lists them. */
export const SKIP_REASONS = [
  "noEmail",
  "broken",
  "throwaway",
  "bookingSite",
  "minor",
  "askedOut",
  "notMarkedOut",
  "repeat",
] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

/** Someone whose answer in the file's yes or no column can't be read, and what it has there ("Unknown"). */
export interface UnreadAnswer {
  email: string;
  answer: string;
}

/** The columns a file was read by, as its headings name them ("Column B" with no heading). */
export interface FileColumns {
  email: string;
  /** First and last name, or the one column with both; none when the file has no names. */
  names: string[];
  birthday: string | null;
}

export interface FilePeople {
  /** Rows read, the headings and any title above them aside: the number to check against the spreadsheet. */
  rows: number;
  columns: FileColumns;
  people: ImportedContact[];
  skipped: Record<SkipReason, number>;
  /**
   * OPT_OUT: what the file has where an address should be that can't be read
   * for certain ("john smith@…"), as typed. Whoever it is asked to stop, so
   * staff look at each one. Always empty for ADD, where the row is skipped.
   */
  toCheck: string[];
  /**
   * OPT_OUT: the ones among `people` whose address looks mistyped
   * ("sam@guests.test2") but may be how they write it ("josé@…"): kept as it
   * stands, and staff look at each one. Always empty for ADD, which skips them.
   */
  mistyped: string[];
  /** Neither added nor unsubscribed until staff put a yes or a no in the file. */
  unreadAnswers: UnreadAnswer[];
  /** The headings of the columns that said who asked not to be emailed. */
  readFrom: string[];
  /**
   * Columns about marketing email that KOS can't read. With one of them the
   * file is held: it could add someone who said no, or unsubscribe someone
   * who said yes, so nobody in it is in `people` until staff fix it.
   */
  unreadColumns: string[];
}

/** What stands between the addresses in one cell ("robin@…; dana@…"), and is never part of one. */
const BETWEEN_ADDRESSES = /[\s<>()[\]"|,:;]+/;

/** What shows as nothing at all: a zero-width space, a soft hyphen, a control character. Copied text is full of them. */
const INVISIBLE = /\p{Default_Ignorable_Code_Point}|\p{Cf}|(?!\s)\p{Cc}/gu;
const visible = (text: string) => text.replace(INVISIBLE, "");

/**
 * Quotes, bullets, footnote stars and other punctuation around an address:
 * "'robin@…'", "* sam@…", "dana@…*". An address may start with an underscore,
 * and an @ or a % (part of a link) says it isn't a whole one, so those stay.
 */
const BEFORE_ADDRESS = /^[^\p{L}\p{N}_@%]+/u;
const AFTER_ADDRESS = /[^\p{L}\p{M}\p{N}@]+$/u;

/** An address as typed, lowercased and without what's around it. Tidying it again changes nothing. */
const tidy = (typed: string) =>
  visible(typed)
    .toLowerCase()
    .replace(BEFORE_ADDRESS, "")
    .replace(/^mailto:/, "")
    .replace(BEFORE_ADDRESS, "")
    .replace(AFTER_ADDRESS, "");

type AddressCheck =
  /** `mistyped`: it's only loosely an address, so it may not be the one they have (FilePeople.mistyped). */
  { ok: true; email: string; mistyped?: true } | { ok: false; reason: SkipReason };

/**
 * One address, tidied (case, spaces, what's around it, common typos) or why
 * it can't be used. Someone who asked not to be emailed is kept whatever
 * their address looks like, as long as it is one: leaving them out would lose
 * what they asked.
 */
export function checkImportAddress(raw: string, mode: ImportMode): AddressCheck {
  const typed = tidy(raw);
  if (!typed) return { ok: false, reason: "noEmail" };
  const check = cleanEmail(typed);
  if (!check.ok && mode === "ADD") {
    return { ok: false, reason: check.reason === "spam" ? "throwaway" : "broken" };
  }
  const email = check.ok ? check.email : typed;
  if (!isRealEmail(email) || BETWEEN_ADDRESSES.test(email)) {
    return { ok: false, reason: isBookingSiteAddress(email) ? "bookingSite" : "broken" };
  }
  return check.ok || check.reason === "spam"
    ? { ok: true, email }
    : { ok: true, email, mistyped: true };
}

/** The first bytes of the files Excel saves (.xlsx is a zip, .xls an older format). */
const EXCEL_STARTS = [
  [0x50, 0x4b, 0x03, 0x04],
  [0xd0, 0xcf, 0x11, 0xe0],
];

/** The file as text. Excel on Windows saves a CSV in its own encoding, not UTF-8: names keep their accents either way. */
function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** A chosen file's rows, or why it can't be read. */
export function readRows(
  bytes: Uint8Array
): { ok: true; rows: string[][] } | { ok: false; message: string } {
  if (EXCEL_STARTS.some((start) => start.every((byte, i) => bytes[i] === byte))) {
    return {
      ok: false,
      message: "Excel files can't be imported. Save the file as CSV, then select it again.",
    };
  }
  const rows = parseCsv(decode(bytes));
  if (rows.length === 0) return { ok: false, message: "This file is empty. Select another file." };
  if (!rows.some((row) => row.some(looksLikeAddress))) {
    return { ok: false, message: "No email addresses found in this file. Select another file." };
  }
  if (rows.length > FILE_MAX + 1) {
    return {
      ok: false,
      message: `This file has more than ${FILE_MAX.toLocaleString("en-US")} rows. Split it into smaller files and import each one.`,
    };
  }
  return { ok: true, rows };
}

const looksLikeAddress = (cell: string) => /\S@\S/.test(cell);

/** "Email", "E-mail address", "Email *": the heading over the addresses. */
const EMAIL_HEADING = /^\W*e-?mail([ _-]?address)?\W*$/i;
/** How far down the headings are looked for: a title, a date and a blank line or two may come first. */
const HEADINGS_WITHIN = 20;

/**
 * Where the headings are, or -1 when the file has none. A title or an export
 * date may stand above them ("KOS list 2024"), and people with no address
 * may come first below them. So it's the row that says "Email" over the
 * column of addresses, or else the fullest row before the first address.
 */
function headingRow(rows: string[][]): number {
  const first = rows.findIndex((row) => row.some(looksLikeAddress));
  const holdsAddresses = (i: number) => rows.some((row) => looksLikeAddress(row[i] ?? ""));
  const named = rows
    .slice(0, HEADINGS_WITHIN)
    .findIndex(
      (row) =>
        !row.some(looksLikeAddress) &&
        row.some((cell, i) => EMAIL_HEADING.test(cell.trim()) && holdsAddresses(i))
    );
  if (named >= 0) return named;
  const filled = (row: string[]) => row.filter((cell) => cell.trim() !== "").length;
  return rows
    .slice(0, first < 0 ? 1 : first)
    .reduce(
      (best, row, i, above) => (best < 0 || filled(row) > filled(above[best]) ? i : best),
      -1
    );
}

interface Columns {
  email: number;
  first: number | null;
  last: number | null;
  full: number | null;
  birthday: number | null;
}

/**
 * Which column holds what. The email column is the one with the most
 * addresses, a column whose heading says email winning over one that doesn't
 * ("Email", not "Accepts email marketing" or a notes column), and "Email"
 * itself over "Secondary email". Names and birthdays go by their headings.
 */
function findColumns(headings: string[], people: string[][]): Columns {
  const sample = people.slice(0, 500);
  const width = Math.max(headings.length, ...sample.map((row) => row.length));
  const names = Array.from({ length: width }, (_, i) => (headings[i] ?? "").trim().toLowerCase());
  const addresses = names.map((_, i) => sample.filter((r) => looksLikeAddress(r[i] ?? "")).length);
  const says = (i: number) =>
    /^e-?mail([ _-]?address)?$/.test(names[i]) ? 2e6 : /e-?mail/.test(names[i]) ? 1e6 : 0;
  const score = (i: number) => (addresses[i] === 0 ? 0 : addresses[i] + says(i));
  const email = names.reduce((best, _, i) => (score(i) > score(best) ? i : best), 0);

  const find = (test: (heading: string) => boolean) => {
    const i = names.findIndex((heading, at) => at !== email && test(heading));
    return i >= 0 ? i : null;
  };
  return {
    email,
    first: find((h) => /^(first[ _-]?name|first|given name)$/.test(h)),
    last: find((h) => /^(last[ _-]?name|last|surname|family name)$/.test(h)),
    full:
      find((h) => /^(full[ _-]?name|name|client|recipient name|customer)$/.test(h)) ??
      find(
        (h) => h.includes("name") && !/(company|business|file|user ?name|middle|first|last)/.test(h)
      ),
    birthday: find((h) => /^(birthday|birth ?date|date of birth|dob)$/.test(h)),
  };
}

/** The third column is "C", as spreadsheets name it; the 28th is "AB". */
const columnLetter = (i: number): string =>
  (i < 26 ? "" : columnLetter(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));

/** The columns by name, for staff to check that the right ones were read. */
function columnNames(headings: string[], c: Columns): FileColumns {
  const named = (i: number) => asTyped(headings[i] ?? "") || `Column ${columnLetter(i)}`;
  const parts = [c.first, c.last].filter((i) => i !== null);
  const names = parts.length > 0 || c.full === null ? parts : [c.full];
  return {
    email: named(c.email),
    names: names.map(named),
    birthday: c.birthday === null ? null : named(c.birthday),
  };
}

/** Under 18 on this birthday ("2012-04-30" or "4/30/2012"), today. */
function isMinor(birthday: string, today: Date): boolean {
  const iso = birthday.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const us = birthday.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/);
  if (!iso && !us) return false;
  const [y, month, day] = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : [Number(us![3]), Number(us![1]), Number(us![2])];
  // "85" is 1985: a two-digit year is the newest one that has happened.
  const century = 2000 + y > today.getFullYear() ? 1900 : 2000;
  const year = y < 100 ? century + y : y;
  return new Date(year + 18, month - 1, day) > today;
}

/** One part of a name; an address in its place isn't one. */
function part(value: string | undefined): string | null {
  const text = (value ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  return text && !text.includes("@") ? text : null;
}

function nameOf(row: string[], c: Columns): Pick<ImportedContact, "firstName" | "lastName"> {
  const firstName = c.first === null ? null : part(row[c.first]);
  const lastName = c.last === null ? null : part(row[c.last]);
  if (firstName || lastName || c.full === null) return { firstName, lastName };
  const [first, ...rest] = (row[c.full] ?? "").trim().split(/\s+/);
  return { firstName: part(first), lastName: part(rest.join(" ")) };
}

/** "Robin Shore <robin@…>": the address a mail app puts in angle brackets after the name. */
const IN_ANGLE_BRACKETS = /<\s*(?:mailto:)?([^<>\s]+@[^<>\s]+)\s*>/gi;
/** A whole address and nothing else: never part of a link. */
const LONE_ADDRESS = /^[^@/?=&%]+@[^@/?=&%]+\.[^@/?=&%]+$/;

/** The words and addresses in a cell, tidied: what's only punctuation isn't one. */
const piecesOf = (cell: string) =>
  cell
    .replace(/\bmailto:/gi, " ")
    .split(BETWEEN_ADDRESSES)
    .map(tidy)
    .filter(Boolean);

/** The parts of a cell with an address in them, links aside. */
const addressParts = (cell: string) => piecesOf(cell).filter((piece) => LONE_ADDRESS.test(piece));

/**
 * The addresses in a cell, tidied, or null when it isn't clear what they
 * are. Clear is an address in angle brackets, or a cell with nothing but
 * whole addresses in it, punctuation aside. A word beside an address may be
 * the start of it: "john smith@…" and "jane. doe@…" are John's and Jane's
 * own, typed with a space, and smith@… and doe@… are strangers'.
 */
function clearAddresses(cell: string): string[] | null {
  const bracketed = [...cell.matchAll(IN_ANGLE_BRACKETS)].map((match) => tidy(match[1]));
  if (bracketed.length > 0) {
    // The name before the brackets may be the address again, never another one.
    const others = addressParts(cell.replace(IN_ANGLE_BRACKETS, " "));
    return others.every((address) => bracketed.includes(address)) ? bracketed : null;
  }
  const pieces = piecesOf(cell);
  return pieces.length > 0 && pieces.every((piece) => LONE_ADDRESS.test(piece)) ? pieces : null;
}

/** The cell has an address that isn't clear, and isn't one the row already gave. */
function hidesAnother(cell: string, known: string[]): boolean {
  if (clearAddresses(cell) !== null) return false;
  return addressParts(cell).some((address) => {
    const check = checkImportAddress(address, "OPT_OUT");
    return check.ok && !known.includes(check.email);
  });
}

/** A cell as staff find it in their spreadsheet: on one line, and not a whole page of notes. */
function asTyped(cell: string): string {
  const text = cell.replace(/\s+/g, " ").trim();
  return text.length > 60 ? `${text.slice(0, 60).trimEnd()}…` : text;
}

/**
 * The people in a file, each address once, and how many rows were skipped
 * and why. A file with no heading row keeps its first person, and a title
 * above the headings is left out (headingRow).
 *
 * - ADD takes the email column. Nobody under 18 (a waiver app's birthday
 *   column) is added, and nobody the file itself marks as unsubscribed or not
 *   to be emailed (answersIn), even if another row of theirs doesn't.
 * - OPT_OUT takes every address in the row, whichever column it's in, and a
 *   minor's too: leaving one out would lose what they asked. In a file that
 *   marks who unsubscribed, only the marked ones asked; the rest stay on.
 *
 * Either way an address is taken only when it's clear (clearAddresses), so
 * nobody is added or unsubscribed for someone else's typing. An unclear one
 * among people who asked to stop is handed back for staff to look at, and so
 * is anyone whose yes or no can't be read, whichever the file. When a whole
 * column of them can't be, nobody is read (FilePeople.unreadColumns).
 */
export function peopleIn(rows: string[][], mode: ImportMode, today = new Date()): FilePeople {
  const cells = rows.map((row) => row.map(visible));
  const at = headingRow(cells);
  const headings = cells[at] ?? [];
  // Above the headings, only a row with an address in it may be a person.
  const body = cells.filter((row, i) => i > at || (i < at && row.some(looksLikeAddress)));
  const columns = findColumns(headings, body);
  const found = columnNames(headings, columns);
  const answers = answersIn(headings, body);
  // Unmarked, a list of people who asked is all of them, whatever else it says.
  const goesByAnswers = mode === "ADD" || answers.marksWho;
  const skipped = Object.fromEntries(SKIP_REASONS.map((r) => [r, 0])) as Record<SkipReason, number>;
  if (answers.unreadColumns.length > 0) {
    return {
      rows: body.length,
      columns: found,
      people: [],
      skipped,
      toCheck: [],
      mistyped: [],
      unreadAnswers: [],
      readFrom: [],
      unreadColumns: answers.unreadColumns.map(asTyped),
    };
  }

  const read = body.map((row) => {
    const emailCell = saysNothing(row[columns.email]) ? "" : row[columns.email];
    const check = (address: string) => checkImportAddress(address, mode);
    // With nothing clear in it, the whole cell is one broken address, or none.
    const own = (clearAddresses(emailCell) ?? [emailCell]).map(check);
    const others = row.flatMap((cell, i) =>
      mode === "ADD" || i === columns.email ? [] : (clearAddresses(cell) ?? []).map(check)
    );
    const checks = [...own, ...others];
    const usable = [...new Set(checks.flatMap((c) => (c.ok ? [c.email] : [])))];
    const unclear = mode === "OPT_OUT" ? row.filter((cell) => hidesAnother(cell, usable)) : [];
    // Something in the email column that should have been an address: another in the row may not be theirs.
    if (mode === "OPT_OUT" && own.some((c) => !c.ok && c.reason === "broken")) {
      unclear.push(emailCell);
    }
    return {
      row,
      usable,
      unusable: checks.find((c) => !c.ok)?.reason ?? "noEmail",
      mistyped: checks.flatMap((c) => (c.ok && c.mistyped ? [c.email] : [])),
      unclear,
      out: answers.isOut(row),
      unread: goesByAnswers ? answers.unreadable(row) : null,
    };
  });
  const askedOut = new Set(read.flatMap((r) => (r.out ? r.usable : [])));
  /** Who waits for staff: an answer of theirs can't be read, and no other row says they're out. */
  const waiting = new Map(
    read.flatMap(({ usable, unread }) =>
      unread === null
        ? []
        : usable.flatMap((email) =>
            askedOut.has(email) ? [] : [[email, asTyped(unread)] as const]
          )
    )
  );

  /** Why a row with an address is passed over, or null when it isn't. */
  const passedOver = ({ row, usable, out, unread }: (typeof read)[number]): SkipReason | null => {
    if (mode === "OPT_OUT") {
      return answers.marksWho && !out && unread === null ? "notMarkedOut" : null;
    }
    if (columns.birthday !== null && isMinor(row[columns.birthday] ?? "", today)) return "minor";
    return usable.some((email) => askedOut.has(email)) ? "askedOut" : null;
  };

  const seen = new Set<string>();
  const people: ImportedContact[] = [];
  const unreadAnswers: UnreadAnswer[] = [];
  const toCheck = new Set<string>();
  for (const r of read) {
    const { row, usable } = r;
    const fresh = usable.filter((email) => !seen.has(email));
    const over = passedOver(r);
    if (over === null) r.unclear.forEach((cell) => toCheck.add(asTyped(cell)));
    const why =
      usable.length === 0
        ? r.unclear.length > 0
          ? "broken"
          : r.unusable
        : (over ?? (fresh.length === 0 ? "repeat" : null));
    if (why) {
      skipped[why] += 1;
      continue;
    }
    // The row's name is one person's: two addresses in it may be two people.
    const name = usable.length === 1 ? nameOf(row, columns) : { firstName: null, lastName: null };
    for (const email of fresh) {
      seen.add(email);
      const answer = waiting.get(email);
      if (answer === undefined) people.push({ email, ...name });
      else unreadAnswers.push({ email, answer });
    }
  }
  const mistyped = new Set(read.flatMap((r) => r.mistyped));
  return {
    rows: body.length,
    columns: found,
    people,
    skipped,
    toCheck: [...toCheck],
    mistyped: people.flatMap(({ email }) => (mistyped.has(email) ? [email] : [])),
    unreadAnswers,
    readFrom: goesByAnswers ? answers.readFrom.map(asTyped) : [],
    unreadColumns: [],
  };
}
