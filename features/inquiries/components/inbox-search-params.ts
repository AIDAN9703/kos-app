import {
  createSearchParamsCache,
  parseAsBoolean,
  parseAsInteger,
  parseAsString,
  parseAsStringLiteral,
} from "nuqs/server";
import { ADMIN_LIST_DEFAULT_PAGE_SIZE } from "@/shared/admin/list-pagination";
import { CHANNELS, INQUIRY_STATUSES, type InquiryStatus } from "@/shared/domain/values";

/**
 * The inbox's URL state, shared by the page (createSearchParamsCache) and the
 * toolbar, pagination and "Log an inquiry" sheet (useQueryStates).
 */

/** The status pills: still to work on (the default), one status, or everything. */
export const INBOX_VIEWS = ["open", ...INQUIRY_STATUSES, "all"] as const;
export type InboxView = (typeof INBOX_VIEWS)[number];

/** The longest search listInquiries accepts. */
const SEARCH_MAX = 200;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const inboxSearchParams = {
  view: parseAsStringLiteral(INBOX_VIEWS).withDefault("open"),
  search: parseAsString.withDefault(""),
  /** Whose: null = everyone the viewer sees. */
  scope: parseAsStringLiteral(["mine", "unassigned"] as const),
  /** One staff member's inquiries (admins). */
  staff: parseAsString,
  channel: parseAsStringLiteral(CHANNELS),
  page: parseAsInteger.withDefault(1),
  limit: parseAsInteger.withDefault(ADMIN_LIST_DEFAULT_PAGE_SIZE),
  /** Opens the "Log an inquiry" sheet (the header button, the top bar's + menu). */
  log: parseAsBoolean,
};

export const inboxSearchParamsCache = createSearchParamsCache(inboxSearchParams);

type InboxParams = Awaited<ReturnType<typeof inboxSearchParamsCache.parse>>;

/** The statuses a pill stands for; undefined = every status. */
function statusesFor(view: InboxView): InquiryStatus[] | undefined {
  if (view === "all") return undefined;
  if (view === "open") return ["NEW", "REPLIED"];
  return [view];
}

/** The URL state as listInquiries' raw filters (InquiryFilters). */
export function toInboxFilters(p: InboxParams) {
  const staffId = p.staff && UUID.test(p.staff) ? p.staff : undefined;
  return {
    status: statusesFor(p.view),
    staff: p.scope === "mine" ? "me" : p.scope === "unassigned" ? "unassigned" : staffId,
    channel: p.channel ?? undefined,
    // A longer ?search= is cut rather than failing the page.
    text: p.search.trim().slice(0, SEARCH_MAX) || undefined,
    page: Math.max(1, p.page),
    pageSize: Math.min(100, Math.max(1, p.limit)),
  };
}
