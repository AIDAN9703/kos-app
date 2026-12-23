/**
 * Reads a list of people from a CSV file (QuickBooks, a waiver app, a Google
 * Sheet tab) for Mailing list > Add people. Pure and browser-safe: the sheet
 * says what a file would do before anything is saved, and the server checks
 * each address again with the same function.
 *
 * Every row ends up somewhere: its people, or a skipped row with its reason.
 */

import { isBookingSiteAddress, isRealEmail } from "@/features/marketing/domain/mailable";
import { cleanEmail, parseCsv, type ImportedContact } from "./contact-import";
import { answersIn } from "./file-answers";

/**
 * What a file is for:
 * - ADD: these people join the mailing list.
 * - OPT_OUT: these people asked not to be emailed.
 */
export const IMPORT_MODES = ["ADD", "OPT_OUT"] as const;
export type ImportMode = (typeof IMPORT_MODES)[number];

/** The most people one file holds. */
const FILE_MAX = 20_000;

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

export interface FilePeople {
  /** Rows read, the heading row aside: the number to check against the spreadsheet. */
  rows: number;
  people: ImportedContact[];
  skipped: Record<SkipReason, number>;
  /**
   * OPT_OUT: what the file has where an address should be that can't be read
   * for certain ("john smith@…"), as typed. Whoever it is asked to stop, so
   * staff look at each one. Always empty for ADD, where the row is skipped.
   */
  toCheck: string[];
}

/** What stands between the addresses in one cell ("robin@…; dana@…"), and is never part of one. */
const BETWEEN_ADDRESSES = /[\s<>()[\]"|,:;]+/;

type AddressCheck = { ok: true; email: string } | { ok: false; reason: SkipReason };

/**
 * One address, tidied (case, spaces, common typos) or why it can't be used.
 * Someone who asked not to be emailed is kept whatever their address looks
 * like, as long as it is one: leaving them out would lose what they asked.
 */
export function checkImportAddress(raw: string, mode: ImportMode): AddressCheck {
  const check = cleanEmail(raw);
  if (!check.ok && (mode === "ADD" || !raw.trim())) {
    if (!raw.trim()) return { ok: false, reason: "noEmail" };
    return { ok: false, reason: check.reason === "spam" ? "throwaway" : "broken" };
  }
  const email = check.ok
    ? check.email
    : raw
        .trim()
        .toLowerCase()
        .replace(/^mailto:/, "")
        .replace(/[.,;]+$/, "");
  if (isRealEmail(email) && !BETWEEN_ADDRESSES.test(email)) return { ok: true, email };
  return { ok: false, reason: isBookingSiteAddress(email) ? "bookingSite" : "broken" };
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
      message: "This is an Excel file. Save it as a CSV, then choose that one.",
    };
  }
  const rows = parseCsv(decode(bytes));
  if (rows.length === 0) return { ok: false, message: "This file is empty." };
  if (!rows.some((row) => row.some(looksLikeAddress))) {
    return { ok: false, message: "There are no email addresses in this file." };
  }
  if (rows.length > FILE_MAX + 1) {
    return {
      ok: false,
      message: `This file has more than ${FILE_MAX.toLocaleString("en-US")} rows. Split it and add each part.`,
    };
  }
  return { ok: true, rows };
}

const looksLikeAddress = (cell: string) => /\S@\S/.test(cell);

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

/** The parts of a cell with an address in them, links aside. */
const addressParts = (cell: string) =>
  cell.split(BETWEEN_ADDRESSES).filter((piece) => LONE_ADDRESS.test(piece));

/**
 * The addresses in a cell, as typed, or null when it isn't clear what they
 * are. Clear is an address in angle brackets, or a cell with nothing but
 * whole addresses in it. A word beside an address may be the start of it:
 * "john smith@…" and "jane. doe@…" are John's and Jane's own, typed with a
 * space, and smith@… and doe@… are strangers'.
 */
function clearAddresses(cell: string): string[] | null {
  const bracketed = [...cell.matchAll(IN_ANGLE_BRACKETS)].map((match) => match[1]);
  if (bracketed.length > 0) {
    // The name before the brackets may be the address again, never another one.
    const others = addressParts(cell.replace(IN_ANGLE_BRACKETS, " "));
    const same = new Set(bracketed.map((address) => address.toLowerCase()));
    return others.every((address) => same.has(address.toLowerCase())) ? bracketed : null;
  }
  const pieces = cell
    .replace(/\bmailto:/gi, " ")
    .split(BETWEEN_ADDRESSES)
    .filter(Boolean);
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
 * and why. A file with no heading row keeps its first person.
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
 * among people who asked to stop is handed back for staff to look at.
 */
export function peopleIn(rows: string[][], mode: ImportMode, today = new Date()): FilePeople {
  const hasHeadings = !(rows[0] ?? []).some(looksLikeAddress);
  const headings = hasHeadings ? rows[0] : [];
  const body = hasHeadings ? rows.slice(1) : rows;
  const columns = findColumns(headings, body);
  const answers = answersIn(headings, body);
  const skipped = Object.fromEntries(SKIP_REASONS.map((r) => [r, 0])) as Record<SkipReason, number>;
  const seen = new Set<string>();
  const people: ImportedContact[] = [];

  const read = body.map((row) => {
    const emailCell = row[columns.email] ?? "";
    // With nothing clear in it, the whole cell is one broken address, or none.
    const typed = clearAddresses(emailCell) ?? [emailCell];
    if (mode === "OPT_OUT") {
      typed.push(
        ...row.flatMap((cell, i) => (i === columns.email ? [] : (clearAddresses(cell) ?? [])))
      );
    }
    const checks = typed.map((address) => checkImportAddress(address, mode));
    const usable = [...new Set(checks.flatMap((c) => (c.ok ? [c.email] : [])))];
    const unusable = checks.find((c) => !c.ok)?.reason ?? "noEmail";
    const unclear = mode === "OPT_OUT" ? row.filter((cell) => hidesAnother(cell, usable)) : [];
    // Nobody to unsubscribe, and something in the email column that should have been.
    if (mode === "OPT_OUT" && usable.length === 0 && unusable === "broken") unclear.push(emailCell);
    return { row, usable, unusable, unclear, out: answers.isOut(row) };
  });
  const askedOut = new Set(read.flatMap((r) => (r.out ? r.usable : [])));

  /** Why a row with an address is passed over, or null when it isn't. */
  const passedOver = ({ row, usable, out }: (typeof read)[number]): SkipReason | null => {
    if (mode === "OPT_OUT") return answers.marksWho && !out ? "notMarkedOut" : null;
    if (columns.birthday !== null && isMinor(row[columns.birthday] ?? "", today)) return "minor";
    return usable.some((email) => askedOut.has(email)) ? "askedOut" : null;
  };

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
      people.push({ email, ...name });
    }
  }
  return { rows: body.length, people, skipped, toCheck: [...toCheck] };
}
