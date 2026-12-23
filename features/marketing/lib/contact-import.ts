/**
 * Reads a CSV export (QuickBooks, a waiver app, a Google Sheet tab…) and
 * tidies the addresses in it. Pure and browser-safe: import-file.ts makes
 * people of the rows, in the browser and again on the server.
 */

export interface ImportedContact {
  email: string;
  firstName: string | null;
  lastName: string | null;
}

/**
 * The rows of a CSV: quoted cells, doubled quotes, CRLF or LF, a leading BOM.
 * Only a quote at the start of a cell opens one, and only if it's closed
 * later: a stray one (Boat 40" Rob) is a character like any other, so it
 * can't swallow the rows after it. Two stray ones look like a quoted cell
 * with the rows between them inside. It isn't one when it holds an address on
 * a line of its own and more of the cell follows its closing quote.
 */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  /** Where the open quote is, or null outside one; and a quote that turned out never to close. */
  let opened: number | null = null;
  let stray = -1;
  for (let i = 0; i < text.length || opened !== null; i++) {
    const swallowed =
      opened !== null &&
      text[i] === '"' &&
      text[i + 1] !== '"' &&
      /[\r\n]/.test(field) &&
      /\S@\S/.test(field) &&
      !/^[ \t]*(,|[\r\n]|$)/.test(text.slice(i + 1, i + 100));
    if (i >= text.length || swallowed) {
      // The quote never closes, or took in rows of its own: read on from it again, as plain text.
      stray = i = opened!;
      opened = null;
      field = "";
    }
    const ch = text[i];
    if (opened !== null) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        opened = null;
      } else {
        field += ch;
      }
    } else if (ch === '"' && i !== stray && field.trim() === "") {
      opened = i;
      field = "";
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

/** "KOS Email List - QuickBooks.csv" → "QuickBooks" (Google Sheets names exports "Doc - Tab"). */
export function sourceFromFileName(name: string): string {
  const base = name.replace(/\.[^.]+$/, "");
  const tab = base.includes(" - ") ? base.slice(base.lastIndexOf(" - ") + 3) : base;
  return tab.replace(/[_]+/g, " ").trim() || "Import";
}

const EMAIL = /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/;

/** Common slips in big providers' names, fixed rather than dropped. */
const DOMAIN_FIXES: Record<string, string> = {
  "gmial.com": "gmail.com",
  "gmal.com": "gmail.com",
  "gmai.com": "gmail.com",
  "gamil.com": "gmail.com",
  "gnail.com": "gmail.com",
  "gmaill.com": "gmail.com",
  "gmail.co": "gmail.com",
  "gmail.cm": "gmail.com",
  "gmail.om": "gmail.com",
  "hotmial.com": "hotmail.com",
  "hotmal.com": "hotmail.com",
  "yaho.com": "yahoo.com",
  "yahooo.com": "yahoo.com",
  "outlok.com": "outlook.com",
  "iclould.com": "icloud.com",
  "icloud.co": "icloud.com",
};

/** System addresses and throwaway inboxes: never real recipients. */
const SPAM_DOMAINS = [
  "pandadoc.net",
  "mailinator.com",
  "yopmail.com",
  "guerrillamail.com",
  "sharklasers.com",
  "10minutemail.com",
  "tempmail.com",
  "example.com",
];
/** Form-spam endings seen in KOS's own inquiry exports. */
const SPAM_TLDS = ["ru"];

type EmailCheck = { ok: true; email: string } | { ok: false; reason: "invalid" | "spam" };

export function cleanEmail(raw: string): EmailCheck {
  let email = raw
    .trim()
    .toLowerCase()
    .replace(/^mailto:/, "")
    .replace(/[.,;]+$/, "");
  if (email.endsWith(".con")) email = `${email.slice(0, -4)}.com`;
  const at = email.lastIndexOf("@");
  if (at > 0) {
    const domain = email.slice(at + 1);
    if (DOMAIN_FIXES[domain]) email = `${email.slice(0, at)}@${DOMAIN_FIXES[domain]}`;
  }
  if (!EMAIL.test(email)) return { ok: false, reason: "invalid" };
  const domain = email.slice(email.lastIndexOf("@") + 1);
  const tld = domain.slice(domain.lastIndexOf(".") + 1);
  if (
    SPAM_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`)) ||
    SPAM_TLDS.includes(tld)
  ) {
    return { ok: false, reason: "spam" };
  }
  return { ok: true, email };
}
