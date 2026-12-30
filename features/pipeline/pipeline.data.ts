import "server-only";

import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import type { InquiryRow } from "@/features/inquiries/inquiry.types";
import { listInquiriesByIds } from "@/features/inquiries/queries/inquiries.reads";
import { attentionFlagsFor } from "@/features/trips/domain/attention";
import type { BoardRow } from "@/features/trips/board.types";
import { getBoardRows } from "@/features/trips/queries/trip-views.reads";
import type { StaffPortal } from "@/features/trips/staff-portal";
import { localDate } from "@/shared/domain/local-time";
import type { Policy } from "@/shared/domain/policy";
import { parseOrThrow } from "@/shared/lib/errors";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import { isOverdue } from "@/shared/money";
import { effectiveLane, inLane, isOpenLane, laneCounts } from "./domain/lanes";
import { awaitsOwnerOk, nextFor, waitsOn, type Next, type NextOptions } from "./domain/next-move";
import { orderItems, pageOf } from "./domain/order";
import {
  brokerAssignees,
  clientBrokersOfRows,
  listBrokersWithWork,
} from "./queries/assignee.reads";
import { tripEmblems } from "./domain/row-emblems";
import { pipelineLens } from "./pipeline-lens";
import { leadRow, nextBoats, pathsFor, tripNextFacts, tripRow } from "./pipeline-rows";
import type {
  LeadView,
  PipelineChoices,
  PipelineLeadRow,
  PipelineRow,
  PipelineVM,
} from "./pipeline.types";
import { pipelineQuerySchema, type PipelineQuery } from "./pipeline.validation";
import {
  listPipelineChoices,
  listPipelineItems,
  loadStoredTripMoney,
  loadTripNextExtras,
  type PipelineItem,
  type StoredTripMoney,
  type TripNextExtras,
} from "./queries/pipeline.reads";

/**
 * Trips (PORTALS 9.2) for the admin area (/admin/trips) and the broker portal
 * (/brokers): the Leads table over the trips table, with the trips' lanes,
 * the Next column and the Waiting-on filter. Any staff member may ask
 * (trip:view):
 * - a broker sees only their own leads and trips, never owners' names,
 *   owner pay or the KOS keeps column (section 9); so does an admin in the
 *   broker portal (pipelineLens), so it matches the broker Calendar
 * - the SQL finds what matches; the pure rules work out each row's Next,
 *   which the Waiting-on filter and the Open lanes' order read, so only
 *   the rows those need are loaded in full (risk 17: fine at KOS volume)
 * - the lanes and the pager count trips; the leads are few and show
 *   without pages (the open ones; the closed ones on the Closed lane; every
 *   one while searching), the first LEADS_LIMIT of them
 */

/** The most leads the Leads table holds; past it, a search finds the rest. */
const LEADS_LIMIT = 50;

interface TripFacts {
  board: BoardRow;
  /** As trip_figures keeps it, overdue as of today; null while the trip has no row yet. */
  money: (StoredTripMoney & { overdue: boolean }) | null;
  extras: TripNextExtras;
}

/** Leads and trips read in full, once each, as the list needs them. */
class RowLoader {
  readonly leads = new Map<string, InquiryRow>();
  readonly trips = new Map<string, TripFacts>();

  constructor(
    private readonly now: Date,
    private readonly policy: Policy
  ) {}

  async load(items: readonly PipelineItem[]): Promise<void> {
    const leadIds = items
      .filter((i) => i.kind === "lead" && !this.leads.has(i.id))
      .map((i) => i.id);
    const tripIds = items
      .filter((i) => i.kind === "trip" && !this.trips.has(i.id))
      .map((i) => i.id);
    for (const l of await listInquiriesByIds(db, leadIds, this.now)) this.leads.set(l.id, l);
    if (tripIds.length === 0) return;
    // One query at a time: getBoardRows works out the flags and holds;
    // trip_figures gives what the board row leaves out (refund due, clearing, KOS keeps).
    const boards = await getBoardRows(db, tripIds, this.now, this.policy);
    const stored = await loadStoredTripMoney(db, tripIds);
    const extras = await loadTripNextExtras(db, tripIds);
    for (const board of boards) {
      const x = extras.get(board.tripId);
      if (!x) continue;
      const m = stored.get(board.tripId);
      const money = m
        ? {
            ...m,
            overdue: isOverdue({
              ...m,
              today: localDate(this.now, m.timezone),
              stage: board.stage,
            }),
          }
        : null;
      this.trips.set(board.tripId, { board, money, extras: x });
    }
  }
}

const keyOf = (i: { kind: string; id: string }) => `${i.kind}:${i.id}`;

/**
 * Whose rows an admin's list of everyone's narrows to: Mine, Unassigned, or
 * one staff member's (a person page's link). A broker's list is only ever
 * their own, so it has none.
 */
function whoseFilter(query: PipelineQuery): string | undefined {
  if (query.scope === "mine") return "me";
  return query.scope ?? query.staff ?? undefined;
}

/**
 * One page of the list, with the lane counts. `raw` is the page's URL state
 * (pipelineQuerySchema); `portal` is the route's, and what the list shows
 * follows it (pipelineLens).
 */
export async function getPipeline(raw: unknown, portal: StaffPortal): Promise<PipelineVM> {
  const user = await assertCan({ trip: ["view"] });
  const query = parseOrThrow(pipelineQuerySchema, raw);
  const now = new Date();
  const lens = pipelineLens(user, portal);
  const { scope, seesEconomics } = lens;
  const allowedFlags = attentionFlagsFor(seesEconomics);
  const paths = pathsFor(portal);
  const searching = query.search.length > 0;
  const lane = effectiveLane(query.lane ?? null, searching);

  const items = await listPipelineItems(
    db,
    {
      text: query.search || undefined,
      staff: scope.trips.viewAll ? whoseFilter(query) : undefined,
      regionId: query.region ?? undefined,
      source: query.source ?? undefined,
      boatId: query.boat ?? undefined,
      // Only for those who see every owner: the Filters offer no owners to anyone else.
      ownerAccountId: lens.seesAllOwners ? (query.owner ?? undefined) : undefined,
      time: query.time ?? undefined,
      now,
    },
    scope
  );

  const policy = await getPolicy(db);
  const options: NextOptions = {
    now,
    notConfirmedAlertHours: policy.notConfirmedAlertHours,
    seesOwnerPay: seesEconomics,
  };
  const loader = new RowLoader(now, policy);
  const nexts = new Map<string, Next>();
  /** Trips with an owner's OK still to come (the Waiting-on Owner filter). */
  const ownerOkOpen = new Set<string>();
  const work = async (list: readonly PipelineItem[]) => {
    await loader.load(list);
    for (const item of list) {
      const key = keyOf(item);
      if (nexts.has(key)) continue;
      if (item.kind === "lead") {
        const l = loader.leads.get(item.id);
        if (!l) continue;
        const lead = {
          kind: "lead",
          status: l.status,
          firstRepliedAt: l.firstRepliedAt,
          createdAt: l.createdAt,
        } as const;
        nexts.set(key, nextFor(lead, options));
      } else {
        const t = loader.trips.get(item.id);
        if (!t) continue;
        const boats = nextBoats(t.extras, lens.seesAllOwners);
        if (awaitsOwnerOk({ stage: t.board.stage, boats }, options)) ownerOkOpen.add(key);
        // The Next weighs the price, the balance and refunds: none until the money is worked out.
        if (!t.money) continue;
        const facts = tripNextFacts(t.board, t.money, t.extras, allowedFlags, lens.seesAllOwners);
        nexts.set(key, nextFor(facts, options));
      }
    }
  };

  const waiting = query.waiting;

  // The Leads table: the open leads, the closed ones on the Closed lane, every
  // one while a search looks across every lane. Open leads sort by their Next
  // (a reply due first), so they're read in full; closed ones by when they closed.
  const leadView: LeadView = lane === "all" ? "all" : lane === "closed" ? "closed" : "open";
  const leadItems = items.filter(
    (i) =>
      i.kind === "lead" && (leadView === "all" || (leadView === "closed") === (i.lane === "closed"))
  );
  await work(leadItems.filter((i) => isOpenLane(i.lane)));
  // A lead only ever waits on us (Reply, Build the trip); a closed one on no one.
  const leadPool = waiting
    ? leadItems.filter((i) => {
        const next = nexts.get(keyOf(i));
        return next !== undefined && waitsOn(next, waiting);
      })
    : leadItems;
  const leadPage = orderItems(leadPool, (i) => nexts.get(keyOf(i))).slice(0, LEADS_LIMIT);
  await work(leadPage);

  // The trips table. The Waiting-on filter reads every trip's Next; the open
  // lanes sort by it. Done and Closed sort by date, so without the filter only
  // their page is read. Only open trips wait on an owner, so that filter reads
  // the open lanes alone. Done and Closed can still wait on us (a refund, owner
  // pay) and a Done trip on its guest (a bank payment clearing for part of an
  // overdue balance), so those two read every lane.
  const tripItems = items.filter((i) => i.kind === "trip");
  const candidates = waiting === "owner" ? tripItems.filter((i) => isOpenLane(i.lane)) : tripItems;
  await work(
    waiting
      ? candidates
      : tripItems.filter((i) => isOpenLane(i.lane) && (lane === "all" || inLane(i.lane, lane)))
  );
  const pool = waiting
    ? candidates.filter((i) => {
        const next = nexts.get(keyOf(i));
        // Owner: every trip still waiting on an owner's OK, as Needs you counts them.
        if (waiting === "owner") return ownerOkOpen.has(keyOf(i));
        return next !== undefined && waitsOn(next, waiting);
      })
    : tripItems;
  const inView = lane === "all" ? pool : pool.filter((i) => inLane(i.lane, lane));
  const ordered = orderItems(inView, (i) => nexts.get(keyOf(i)));
  const page = pageOf(ordered, query.page, query.limit);
  await work(page);

  const rowViewer = {
    userId: user.id,
    canEdit: lens.canEdit,
    canConfirm: lens.canConfirm,
    canRefund: lens.canRefund,
    seesStripe: seesEconomics,
    holdHours: policy.quoteHoldHours,
  };
  const none: Next = { kind: "none" };
  const leads = leadPage.flatMap((item) => {
    const l = loader.leads.get(item.id);
    return l
      ? [leadRow(l, nexts.get(keyOf(item)) ?? none, paths, now, { startsTrips: lens.canCreate })]
      : [];
  });
  const rows = page.flatMap((item) => {
    const t = loader.trips.get(item.id);
    if (!t) return [];
    const keeps = seesEconomics ? (t.money?.kosKeepsCents ?? null) : null;
    const captains = new Map(t.extras.boats.map((b) => [b.tripBoatId, b.captainName]));
    const emblems = tripEmblems({
      stage: t.board.stage,
      money: t.money,
      boats: nextBoats(t.extras, lens.seesAllOwners).map((b) => ({
        ...b,
        captainName: captains.get(b.tripBoatId) ?? null,
      })),
      now,
      notConfirmedAlertHours: policy.notConfirmedAlertHours,
    });
    return [
      tripRow(
        { board: t.board, money: t.money, extras: t.extras, emblems },
        nexts.get(keyOf(item)) ?? none,
        paths,
        keeps,
        rowViewer
      ),
    ];
  });

  const tagged = lens.canAssign
    ? await withBrokerFacts({ rows, leads }, lens.movesBrokers ? loader.leads : null)
    : { rows, leads };

  return {
    rows: tagged.rows,
    total: inView.length,
    page: query.page,
    pageSize: query.limit,
    counts: laneCounts(pool),
    leads: tagged.leads,
    leadTotal: leadPool.length,
    leadView,
    lane,
    search: query.search,
    viewerId: user.id,
    showKosKeeps: seesEconomics,
    canAssign: lens.canAssign,
    movesBrokers: lens.movesBrokers,
    tripsBase: paths.tripsBase,
    canCreate: lens.canCreate,
  };
}

/**
 * The admin lists' broker facts (pipelineLens.canAssign; never the broker
 * portal's): which assignees are brokers ("Broker" beside the name), and for
 * a super admin (`leadGuests`, the leads read) each row's guest's own broker,
 * whom its assign menu offers.
 */
async function withBrokerFacts(
  list: { rows: PipelineRow[]; leads: PipelineLeadRow[] },
  leadGuests: ReadonlyMap<string, Pick<InquiryRow, "customerId">> | null
): Promise<{ rows: PipelineRow[]; leads: PipelineLeadRow[] }> {
  const brokers = await brokerAssignees(
    db,
    [...list.rows, ...list.leads].flatMap((r) => (r.assigned ? [r.assigned.userId] : []))
  );
  const clients = leadGuests
    ? await clientBrokersOfRows(db, {
        tripIds: list.rows.map((r) => r.id),
        leads: list.leads.flatMap((r) => {
          const l = leadGuests.get(r.id);
          return l ? [{ id: r.id, customerId: l.customerId }] : [];
        }),
      })
    : new Map<string, { userId: string; name: string }>();
  const tag = <R extends PipelineRow | PipelineLeadRow>(r: R): R => ({
    ...r,
    assigned: r.assigned && { ...r.assigned, broker: brokers.has(r.assigned.userId) },
    clientBroker: clients.get(r.key) ?? null,
  });
  return { rows: list.rows.map(tag), leads: list.leads.map(tag) };
}

/**
 * The boats, owners and brokers the Filters popover offers. Owners only for
 * admins, and only in /admin (pipelineLens): a broker never learns who owns
 * a boat (5.1). The brokers with work, beside the admins in the Assigned
 * filter, only for those who assign.
 */
export async function getPipelineChoices(portal: StaffPortal = "admin"): Promise<PipelineChoices> {
  const user = await assertCan({ trip: ["view"] });
  const lens = pipelineLens(user, portal);
  const choices = await listPipelineChoices(db);
  return {
    boats: choices.boats,
    owners: lens.seesAllOwners ? choices.owners : [],
    brokers: lens.canAssign
      ? (await listBrokersWithWork(db)).map((b) => ({ ...b, broker: true }))
      : [],
  };
}
