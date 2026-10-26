import { OPEN_LANES, type ItemLane } from "./lanes";

/**
 * Old list URLs, read into the one Trips list (PORTALS 3.4, 5.2). Wave 1's
 * leads list and the old board's stage pills become lanes; the rest of the
 * query (search, scope, staff, channel, page size) carries over. Pure.
 */

export type RawParams = Record<string, string | string[] | undefined>;

/** The params the Trips list still reads, besides the lane. */
const KEPT = ["search", "scope", "staff", "region", "channel", "time", "limit", "waiting", "boat", "owner"] as const;

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

function withQuery(path: string, lane: ItemLane | null, params: RawParams): string {
  const query = new URLSearchParams();
  if (lane) query.set("lane", lane);
  for (const key of KEPT) {
    const value = first(params[key]);
    if (value) query.set(key, value);
  }
  const qs = query.toString();
  return qs ? `${path}?${qs}` : path;
}

/** Wave 1's leads list views: New and Replied (and its default, open) are the New lane. */
const LEAD_VIEW_LANES: Record<string, ItemLane | null> = {
  open: "new",
  NEW: "new",
  REPLIED: "new",
  CLOSED: "closed",
  // A converted lead is its trip now: search every lane.
  CONVERTED: null,
  all: null,
};

/**
 * Where an old leads-list link goes: `?log=true` (the old Log a lead) is the
 * New trip or lead door; anything else is the list's New lane.
 * `listPath` is "/admin/trips" or "/brokers"; `newPath` the composer.
 */
export function leadsListTarget(params: RawParams, listPath: string, newPath: string): string {
  if (first(params.log) === "true") return newPath;
  const view = first(params.view);
  const lane = view !== undefined && view in LEAD_VIEW_LANES ? LEAD_VIEW_LANES[view] : "new";
  return withQuery(listPath, lane, params);
}

/** The old board's stage pills. "open" and "all" are the default and a search. */
const STAGE_LANES: Record<string, ItemLane | null> = {
  open: null,
  all: null,
  REQUESTED: "new",
  QUOTED: "quoted",
  RESERVED: "booked",
  CONFIRMED: "booked",
  COMPLETED: "done",
  LOST: "closed",
  CANCELLED: "closed",
};

/**
 * An old board link (`?stage=`, `?attention=`, `?sort=`), as today's list
 * reads it; null when the URL has none of them and needs no change.
 */
export function boardParamsTarget(params: RawParams, listPath: string): string | null {
  if (params.stage === undefined && params.attention === undefined && params.sort === undefined) return null;
  const lane = first(params.lane);
  const stage = first(params.stage);
  const fromUrl = (OPEN_LANES as readonly string[]).includes(lane ?? "") || lane === "done" || lane === "closed";
  const fromStage = stage !== undefined && stage in STAGE_LANES ? STAGE_LANES[stage] : null;
  return withQuery(listPath, fromUrl ? (lane as ItemLane) : fromStage, params);
}
