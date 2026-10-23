import {
  createSearchParamsCache,
  parseAsInteger,
  parseAsString,
  parseAsStringLiteral,
} from "nuqs/server";
import { ADMIN_LIST_DEFAULT_PAGE_SIZE } from "@/shared/admin/list-pagination";
import { OPEN_STAGES, REGION_IDS, TRIP_STAGES, type TripStage } from "@/shared/domain/values";
import type { AttentionFlag } from "./domain/attention";
import { ATTENTION_FLAG_LABELS } from "./trip-presentation";

/**
 * The trips board's URL state, shared by the page (createSearchParamsCache)
 * and the toolbar, stage pills and pagination (useQueryStates). The admin
 * board and the broker portal use the same parameters.
 */

/** The stage pills: every open stage at once (the default), one stage, or everything. */
export const BOARD_STAGE_VIEWS = ["open", ...TRIP_STAGES, "all"] as const;
export type BoardStageView = (typeof BOARD_STAGE_VIEWS)[number];

export const ATTENTION_FLAGS = Object.keys(ATTENTION_FLAG_LABELS) as AttentionFlag[];

/** Owner-pay flags: only for viewers who see the company's economics (trip:view-economics, section 9). */
const ECONOMICS_FLAGS: readonly AttentionFlag[] = ["OWNER_PAY_MISSING", "OWNER_PAY_DECISION"];

/** The attention flags a viewer may see on rows and filter by. */
export function attentionFlagsFor(canSeeEconomics: boolean): AttentionFlag[] {
  return canSeeEconomics ? ATTENTION_FLAGS : ATTENTION_FLAGS.filter((f) => !ECONOMICS_FLAGS.includes(f));
}

/** The longest search getTripsBoard accepts. */
const SEARCH_MAX = 200;

export const BOARD_SORTS = ["start", "created", "updated"] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type BoardSort = (typeof BOARD_SORTS)[number];

export const BOARD_VIEWS = ["table", "calendar"] as const;
export type BoardView = (typeof BOARD_VIEWS)[number];

export const boardSearchParams = {
  /** The table, or the month calendar (admins, when the page mounts one). */
  view: parseAsStringLiteral(BOARD_VIEWS).withDefault("table"),
  /** The calendar's month, "YYYY-MM"; null = this month. The calendar checks it. */
  month: parseAsString,
  stage: parseAsStringLiteral(BOARD_STAGE_VIEWS).withDefault("open"),
  search: parseAsString.withDefault(""),
  /** Whose trips: null = everyone the viewer sees. */
  scope: parseAsStringLiteral(["mine", "unassigned"] as const),
  /** One staff member's trips (admins). */
  staff: parseAsString,
  region: parseAsStringLiteral(REGION_IDS),
  attention: parseAsStringLiteral(ATTENTION_FLAGS),
  /** Trip dates: null = any; upcoming = a boat still to end; past = a boat already started. */
  time: parseAsStringLiteral(["upcoming", "past"] as const),
  sort: parseAsStringLiteral(BOARD_SORTS).withDefault("start"),
  page: parseAsInteger.withDefault(1),
  limit: parseAsInteger.withDefault(ADMIN_LIST_DEFAULT_PAGE_SIZE),
};

export const boardSearchParamsCache = createSearchParamsCache(boardSearchParams);

export type BoardSearchParams = Awaited<ReturnType<typeof boardSearchParamsCache.parse>>;

/** The stages a pill stands for; undefined = every stage. */
export function stagesFor(view: BoardStageView): TripStage[] | undefined {
  if (view === "all") return undefined;
  if (view === "open") return [...OPEN_STAGES];
  return [view];
}

/**
 * The URL state as getTripsBoard's raw filters (TripListFilters). Upcoming and
 * past are measured from `now`. "Mine" and "Unassigned" win over a picked
 * staff member.
 */
export function toBoardFilters(p: BoardSearchParams, now: Date) {
  // A mangled ?staff= is ignored rather than failing the page.
  const staffId = p.staff && UUID.test(p.staff) ? p.staff : undefined;
  return {
    stages: stagesFor(p.stage),
    staff: p.scope === "mine" ? "me" : p.scope === "unassigned" ? "unassigned" : staffId,
    regionId: p.region ?? undefined,
    attention: p.attention ?? undefined,
    from: p.time === "upcoming" ? now : undefined,
    to: p.time === "past" ? now : undefined,
    // A longer ?search= is cut rather than failing the page.
    text: p.search.trim().slice(0, SEARCH_MAX) || undefined,
    sort: p.sort,
    page: Math.max(1, p.page),
    pageSize: Math.min(100, Math.max(1, p.limit)),
  };
}
