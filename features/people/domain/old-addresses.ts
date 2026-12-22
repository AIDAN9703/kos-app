import { withSearchParams } from "@/features/settings/domain/redirects";

/**
 * Where the admin's old addresses for people go now (PORTALS 3.4). People
 * is the Directory, at /admin/directory; its two views that moved out are
 * the mailing list (Marketing > Mailing list) and the staff (Settings >
 * Workspace members). The old pages redirect here in one hop, keeping what
 * the link asked for, so a bookmark, a dev-site email or a team alert sent
 * before the move (and resent from message.data on a retry) still lands.
 * Pure.
 */

/** The URL's query as a page gets it (searchParams). */
export type OldParams = Record<string, string | string[] | undefined>;

export const DIRECTORY_HREF = "/admin/directory";
export const MAILING_LIST_HREF = "/admin/marketing/mailing-list";
/** Settings > Workspace members (ADMIN_MEMBERS_HREF), where the old staff views go. */
export const TEAM_HREF = "/admin/settings/members";

/** What the Mailing list reads from its URL (contactSearchParams): the rest is People's. */
const MAILING_LIST_KEYS = ["search", "source", "filter", "page", "limit"] as const;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** Only `keys` of `params`, in that order. */
const only = (params: OldParams, keys: readonly string[]): OldParams =>
  Object.fromEntries(keys.map((key) => [key, params[key]]));

/**
 * A Directory link to a view that has moved out: "?list=email" (the mailing
 * list, which People showed) goes to Marketing > Mailing list with its
 * search, list, filter and page; "?role=staff" (the old Staff pill) to
 * Settings > Workspace members. Null for a view the Directory still has.
 */
export function movedOutOfDirectory(params: OldParams): string | null {
  if (first(params.list) === "email") {
    return withSearchParams(MAILING_LIST_HREF, only(params, MAILING_LIST_KEYS));
  }
  if (first(params.role) === "staff") return TEAM_HREF;
  return null;
}

/** The old People list (/admin/people): the Directory with every parameter, or where its view moved. */
export function oldPeopleListTarget(params: OldParams): string {
  return movedOutOfDirectory(params) ?? withSearchParams(DIRECTORY_HREF, params);
}

/** An old person page: the same person in the Directory, keeping "?promote=" and the rest. */
export function oldPersonTarget(id: string, params: OldParams = {}): string {
  return withSearchParams(`${DIRECTORY_HREF}/${encodeURIComponent(id)}`, params);
}

/** An old owner face: the same owner in the Directory, with its parameters. */
export function oldOwnerTarget(id: string, params: OldParams = {}): string {
  return withSearchParams(`${DIRECTORY_HREF}/owners/${encodeURIComponent(id)}`, params);
}

/** The Directory's Owners pill: where the owner faces' parent and the old Owners page go. */
export const DIRECTORY_OWNERS_HREF = `${DIRECTORY_HREF}?role=owner`;

/**
 * The owner faces' parent (/admin/people/owners, /admin/directory/owners) and
 * the old Owners page: the Directory's Owners pill, with the rest of the
 * query kept (a search).
 */
export function oldOwnersListTarget(params: OldParams = {}): string {
  const { role: _role, ...rest } = params;
  return withSearchParams(DIRECTORY_HREF, { role: "owner", ...rest });
}

/** The old Users views, as Directory pills. Admins are Settings > Workspace members'. */
const USERS_VIEW_TO_PILL: Record<string, [string, string]> = {
  broker: ["role", "broker"],
  owner: ["role", "owner"],
  captain: ["role", "crew"],
  crew: ["role", "crew"],
  customer: ["role", "guest"],
  deactivated: ["deactivated", "true"],
};

/**
 * The old Users page (/admin/users): the Directory with the search and the
 * view as its pill; "?view=admin" (KOS's own staff) goes to Settings >
 * Workspace members, and "?newUser=true" (the old Add user) opens Add
 * person ("?new=1").
 */
export function oldUsersTarget(params: OldParams): string {
  const search = first(params.search);
  const view = first(params.view);
  if (view === "admin") return TEAM_HREF;
  const query = new URLSearchParams();
  if (search?.trim()) query.set("search", search.trim());
  const pill = view ? USERS_VIEW_TO_PILL[view] : undefined;
  if (pill) query.set(pill[0], pill[1]);
  if (first(params.newUser) === "true") query.set("new", "1");
  const qs = query.toString();
  return qs ? `${DIRECTORY_HREF}?${qs}` : DIRECTORY_HREF;
}

/** The old Customers page: the Directory's Guests pill, with the search kept. */
export function oldCustomersTarget(params: OldParams): string {
  const query = new URLSearchParams({ role: "guest" });
  const search = first(params.search);
  if (search?.trim()) query.set("search", search.trim());
  return `${DIRECTORY_HREF}?${query.toString()}`;
}

/**
 * The old Marketing > Contacts page: Marketing > Mailing list, with its
 * search, list and status filter. Its "?list=" was the list's name, which is
 * "?source=" on the Mailing list.
 */
export function oldContactsTarget(params: OldParams): string {
  const query = new URLSearchParams();
  const search = first(params.search);
  const list = first(params.list);
  const filter = first(params.filter);
  if (search?.trim()) query.set("search", search.trim());
  if (list?.trim()) query.set("source", list.trim());
  if (filter) query.set("filter", filter);
  const qs = query.toString();
  return qs ? `${MAILING_LIST_HREF}?${qs}` : MAILING_LIST_HREF;
}
