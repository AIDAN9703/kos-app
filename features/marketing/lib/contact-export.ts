/**
 * Mailing list > Export contacts: the list as a CSV, filtered as the
 * screen is. Pure and browser-safe: the menu builds the file's address with
 * it, the route reads the address back, and the server writes the file.
 */

import { consentHowWords, LIST_STATUS_LABEL } from "@/features/marketing/components/screen-words";
import { listLabel, resendNameParts } from "@/features/marketing/domain/lists";
import type { ContactRow } from "@/features/marketing/queries/contacts.reads";
import { CONTACT_FILTERS } from "@/features/marketing/searchParams";
import { csvText } from "@/shared/domain/csv";
import { localDate, TEAM_TIMEZONE } from "@/shared/domain/local-time";

/** Where the download gets the file. */
export const CONTACTS_EXPORT_PATH = "/admin/marketing/mailing-list/export";

type ContactFilter = (typeof CONTACT_FILTERS)[number];

/** The Mailing list's filter, as its URL carries it (?search=, ?source=, ?filter=). */
interface ExportFilter {
  search?: string;
  /** A list (customer.source); none = every list. */
  list: string | null;
  filter: ContactFilter | null;
}

/**
 * The screen's filter from its address, read as the page reads it: a search
 * or list too long is cut, and a view the page doesn't know is no view.
 */
export function exportFilterFrom(params: URLSearchParams): ExportFilter {
  const filter = params.get("filter");
  return {
    search: params.get("search")?.trim().slice(0, 200) || undefined,
    list: params.get("source")?.slice(0, 120) || null,
    filter: CONTACT_FILTERS.find((f) => f === filter) ?? null,
  };
}

/** The download's address for the screen's filter: the same query the page has. */
export function exportHref(f: {
  search?: string | null;
  source?: string | null;
  filter?: ContactFilter | null;
}): string {
  const query = new URLSearchParams();
  if (f.search?.trim()) query.set("search", f.search.trim());
  if (f.source) query.set("source", f.source);
  if (f.filter) query.set("filter", f.filter);
  const text = query.toString();
  return text ? `${CONTACTS_EXPORT_PATH}?${text}` : CONTACTS_EXPORT_PATH;
}

/** One person as the CSV needs them. */
export type ExportRow = Pick<
  ContactRow,
  | "email"
  | "name"
  | "source"
  | "status"
  | "smsSubscribed"
  | "marketingConsentAt"
  | "marketingConsentSource"
  | "marketingUnsubscribedAt"
  | "createdAt"
>;

const HEADER = [
  "Email",
  "First name",
  "Last name",
  "List",
  "Status",
  "SMS status",
  "Date added",
  "Consent source",
  "Date unsubscribed",
];

/** A day on the team's calendar, "2026-12-22", as a spreadsheet sorts it. */
const day = (at: Date | null) => (at ? localDate(at, TEAM_TIMEZONE) : "");

/**
 * A line per person under a header: email, first and last name (none when KOS
 * has only a stand-in, as the emails greet them), the list, Subscribed or
 * Unsubscribed, whether they get marketing SMS (never the number), the day
 * they said yes (or KOS first had them), how they agreed when that's on
 * record, and the day they unsubscribed. Every text cell is quoted when it
 * needs it and never read as a formula (csvText).
 */
export function contactsCsv(rows: readonly ExportRow[]): string {
  const lines = [HEADER.join(",")];
  for (const r of rows) {
    const { firstName, lastName } = resendNameParts(r.name, r.email);
    lines.push(
      [
        csvText(r.email),
        csvText(firstName ?? ""),
        csvText(lastName ?? ""),
        csvText(listLabel(r.source)),
        LIST_STATUS_LABEL[r.status],
        r.smsSubscribed ? "Subscribed" : "",
        day(r.marketingConsentAt ?? r.createdAt),
        csvText(consentHowWords(r.marketingConsentSource) ?? ""),
        day(r.marketingUnsubscribedAt),
      ].join(",")
    );
  }
  return `${lines.join("\r\n")}\r\n`;
}

/** "kos-mailing-list-2026-12-22.csv": the day it was downloaded, on the team's calendar. */
export function contactsFileName(now: Date): string {
  return `kos-mailing-list-${localDate(now, TEAM_TIMEZONE)}.csv`;
}
