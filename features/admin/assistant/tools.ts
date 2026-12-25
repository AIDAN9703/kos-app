import { tool } from "ai";
import { z } from "zod";

import { relativeTo } from "@/features/admin/attention";
import { listInquiries } from "@/features/inquiries/inquiries.data";
import { LANES, LANE_LABELS, tripLane } from "@/features/pipeline/domain/lanes";
import { WAITING_ON, WAITING_ON_LABELS } from "@/features/pipeline/domain/next-move";
import { PAID_LABELS } from "@/features/pipeline/domain/row-words";
import { getPipeline } from "@/features/pipeline/pipeline.data";
import type { NextCell, PipelineRow } from "@/features/pipeline/pipeline.types";
import {
  NEEDS_YOU_GROUP_LABELS,
  NEEDS_YOU_KIND_LABELS,
  needsYouGroup,
} from "@/features/reports/domain/needs-you";
import { getNeedsYou } from "@/features/reports/needs-you.data";
import {
  getFleetLeaders,
  getTrailingMonths,
  getUpcomingTrips,
} from "@/features/reports/dashboard.data";
import { regionNameIn } from "@/features/settings/domain/regions";
import { getRegionChoices } from "@/features/settings/regions.data";
import type { RegionChoice } from "@/features/settings/settings.types";
import { getTripPage } from "@/features/trips/trip.data";
import {
  ATTENTION_FLAG_LABELS,
  BOOKING_SOURCE_LABELS,
  formatBoatWhen,
  LINE_KIND_LABELS,
  PAYMENT_STATUS_LABELS,
  STAGE_LABELS,
} from "@/features/trips/trip-presentation";
import { parseTripRef } from "@/shared/domain/trip-ref";
import { INQUIRY_STATUSES } from "@/shared/domain/values";
import { withZone } from "@/shared/domain/zone";
import { formatCents } from "@/shared/money/cents";
import { PAYMENT_METHOD_LABELS } from "@/shared/money/method-words";
import { TEAM_TIMEZONE } from "@/shared/domain/local-time";
import { marketingTools } from "./marketing-tools";

/**
 * The KOS Agent's toolbox: the admin's own doors, thinly wrapped. Every tool
 * runs the same access-checked reads the screens use (the Trips list with
 * its lanes and Next column, the trip page, the leads, the dashboard's
 * figures and Upcoming trips, Needs you); the model never touches the database and
 * never writes. Outputs are pre-formatted (money as dollars, times in each
 * trip's own zone) so the model reports numbers instead of working them out.
 */

const money = (cents: number | null | undefined) => (cents == null ? null : formatCents(cents));

const companyTime = (at: Date) => withZone(at, TEAM_TIMEZONE, "EEE MMM d, yyyy · h:mm a");

const regionInput = z
  .string()
  .max(60)
  .optional()
  .describe("One region, by its name, e.g. Miami. Omit for every region.");

/**
 * The region the model asked for, by its name or id, on or off; null when it named none. Regions
 * are rows staff add, so a name that isn't there is answered with the ones that are.
 */
async function askedRegion(
  asked: string | undefined
): Promise<{ region: RegionChoice | null } | { error: string }> {
  const named = asked?.trim().toLowerCase();
  if (!named) return { region: null };
  const regions = await getRegionChoices();
  const region = regions.find((r) => r.id === named || r.name.toLowerCase() === named);
  if (region) return { region };
  return {
    error: `No region "${asked}". The regions are ${regions.map((r) => r.name).join(", ")}.`,
  };
}

/** The Next cell in words: the move, and whose it is (Us, Owner or Guest). */
function nextWords(cell: NextCell): { next: string | null; whoseMove: string | null } {
  switch (cell.kind) {
    case "none":
      return { next: null, whoseMove: null };
    case "ready":
      return { next: cell.label, whoseMove: null };
    case "chip":
      return { next: cell.label, whoseMove: WAITING_ON_LABELS[cell.party] };
    default:
      return { next: cell.label, whoseMove: WAITING_ON_LABELS.us };
  }
}

/** One row of the Trips list, as the page shows it. */
function rowSummary(row: PipelineRow) {
  return {
    kind: row.kind,
    id: row.id,
    ref: row.ref,
    link: row.href,
    source: row.source,
    guest: row.guestName,
    what: row.title,
    when: row.detail,
    ...nextWords(row.next),
    total: row.budget ? undefined : money(row.totalCents),
    budget: row.budget ? money(row.totalCents) : undefined,
    paid: row.paid ? PAID_LABELS[row.paid] : null,
    kosKeeps: money(row.kosKeepsCents) ?? undefined,
    assignedTo: row.assigned?.name ?? null,
  };
}

/** The trip a reference like KOS-1042 names, through the Trips list's search. */
async function tripIdForRef(ref: string): Promise<string | null> {
  const number = parseTripRef(ref);
  if (number === null) return null;
  const found = await getPipeline({ search: ref, limit: 10 }, "admin");
  return found.rows.find((r) => r.kind === "trip" && parseTripRef(r.ref) === number)?.id ?? null;
}

const deskTools = {
  search_trips: tool({
    description:
      "Search the Trips list: every lead and trip in one list, as the Trips page shows it. Filter by lane, by whose move it is, by dates still to come or past, by region. Each row says its Next move and whose move it is, the total (or a lead's budget), how it's paid, and who it's assigned to.",
    inputSchema: z.object({
      query: z
        .string()
        .max(200)
        .optional()
        .describe(
          "Free text: guest name, email, phone, boat name or KOS-1234. A search looks across every lane."
        ),
      lane: z
        .enum(LANES)
        .optional()
        .describe(
          "open = new + quoted + booked (the default); new = new leads and requests not priced yet; quoted = priced and sent, dates held; booked = Reserved or Confirmed; done = sailed; closed = lost or cancelled."
        ),
      waitingOn: z
        .enum(WAITING_ON)
        .optional()
        .describe("Whose move it is: us (KOS), owner, or guest"),
      time: z.enum(["upcoming", "past"]).optional().describe("Trip dates relative to now"),
      region: regionInput,
      limit: z.number().int().min(1).max(50).default(15),
    }),
    execute: async ({ query, lane, waitingOn, time, region: asked, limit }) => {
      const found = await askedRegion(asked);
      if ("error" in found) return found;
      const region = found.region?.id;
      const result = await getPipeline(
        { search: query ?? "", lane, waiting: waitingOn, time, region, page: 1, limit },
        "admin"
      );
      return {
        lane: result.lane === "all" ? "every lane (a search)" : LANE_LABELS[result.lane],
        totalMatching: result.total,
        laneCounts: Object.fromEntries(LANES.map((l) => [LANE_LABELS[l], result.counts[l]])),
        rows: result.rows.map(rowSummary),
      };
    },
  }),

  get_trip: tool({
    description:
      "Full detail for one trip, by its id or its reference (KOS-1042): the next step, customer, boats with times, captain and crew, owner confirmation, price lines, money, payments and refunds, and the latest history.",
    inputSchema: z.object({
      trip: z.string().min(1).max(100).describe("The trip's id (uuid) or reference, e.g. KOS-1042"),
    }),
    execute: async ({ trip }) => {
      let tripId = trip.trim();
      if (parseTripRef(tripId) !== null) {
        const found = await tripIdForRef(tripId);
        if (!found) return { error: `No trip ${tripId}` };
        tripId = found;
      } else if (!z.string().guid().safeParse(tripId).success) {
        return { error: "Give a trip id or a reference like KOS-1042" };
      }

      const t = await getTripPage(tripId).catch(() => null);
      if (!t) return { error: "No trip with that id" };
      const when = (start: Date, end: Date) =>
        formatBoatWhen(start, end, t.timezone, { zone: true, year: true });
      return {
        tripId: t.tripId,
        ref: t.tripRef,
        link: `/admin/trips/${t.tripId}`,
        lane: LANE_LABELS[tripLane(t.stage)],
        stage: STAGE_LABELS[t.stage],
        nextStep: t.next.kind === "none" ? null : t.next.label,
        needsAttention: t.attention.map((f) => ATTENTION_FLAG_LABELS[f]),
        source: BOOKING_SOURCE_LABELS[t.source],
        customer: {
          name: t.customer.name,
          email: t.customer.email,
          phone: t.customer.phone,
          hasAccount: t.customer.hasAccount,
        },
        assignedTo: t.staff?.name ?? null,
        region: t.regionId && regionNameIn(await getRegionChoices(), t.regionId),
        occasion: t.occasion,
        guestNotes: t.guestNotes,
        hold: t.hold ? { expires: t.hold.expiresAt ? companyTime(t.hold.expiresAt) : null } : null,
        closed: t.close ? { reason: t.close.reason, note: t.close.note } : null,
        boats: t.boats
          .filter((b) => b.removedAt === null)
          .map((b) => ({
            boat: b.boatName,
            owner: b.ownerName,
            when: when(b.startsAt, b.endsAt),
            guests: b.guestCount,
            pickup: b.pickupLocation,
            captain: b.captain?.name ?? null,
            crew: b.crew.map((c) => (c.role ? `${c.name} (${c.role})` : c.name)),
            ownerConfirmed: b.ownerConfirmedAt !== null,
            ownerPay: money(b.ownerPayCents),
          })),
        lines: t.lines.map((l) => ({
          kind: LINE_KIND_LABELS[l.kind],
          label: l.label,
          amount: money(l.amountCents),
        })),
        money: {
          total: money(t.money.totalCents),
          serviceFee: money(t.money.feeCents),
          paid: money(t.money.paidCents),
          clearing: t.money.clearingCents > 0 ? money(t.money.clearingCents) : undefined,
          balance: money(t.money.balanceCents),
          refundDue: t.money.refundDueCents > 0 ? money(t.money.refundDueCents) : undefined,
          deposit: money(t.money.depositCents),
          balanceDue: t.money.dueDate,
          overdue: t.money.overdue || undefined,
          paymentStatus: PAYMENT_STATUS_LABELS[t.money.status],
        },
        kosKeeps: t.economics ? money(t.economics.kosKeepsCents) : undefined,
        payments: t.payments.map((p) => ({
          amount: money(p.amountCents),
          method: p.method ? PAYMENT_METHOD_LABELS[p.method] : null,
          state: p.state,
          received: p.receivedAt ? companyTime(p.receivedAt) : null,
          refunds: p.refunds.map((r) => ({
            amount: money(r.amountCents),
            status: r.status,
            reason: r.reason,
          })),
          disputes: p.disputes.map((d) => ({ amount: money(d.amountCents), status: d.status })),
        })),
        latestHistory: t.timeline.slice(0, 10).map((e) => ({
          at: companyTime(e.at),
          what: e.summary,
          by: e.actorName,
        })),
      };
    },
  }),

  search_inquiries: tool({
    description:
      "Search leads, stored as inquiries (people who asked about a trip but have no trip yet): new ones, ones replied to, converted or closed. Shows who they are, where they came from, what they asked for, who has them and whether the reply is overdue.",
    inputSchema: z.object({
      query: z.string().max(200).optional().describe("Free text: name, email, phone or message"),
      status: z
        .array(z.enum(INQUIRY_STATUSES))
        .optional()
        .describe(
          "NEW = nobody replied yet; REPLIED; CONVERTED = became a trip; CLOSED. Omit for NEW and REPLIED."
        ),
      unassigned: z.boolean().optional().describe("true = only inquiries nobody has claimed"),
      limit: z.number().int().min(1).max(50).default(15),
    }),
    execute: async ({ query, status, unassigned, limit }) => {
      const result = await listInquiries({
        status: status ?? ["NEW", "REPLIED"],
        staff: unassigned ? "unassigned" : undefined,
        text: query?.trim() || undefined,
        page: 1,
        pageSize: limit,
      });
      const regions = await getRegionChoices();
      return {
        totalMatching: result.total,
        inquiries: result.rows.map((i) => ({
          id: i.id,
          link: `/admin/trips/leads/${i.id}`,
          name: i.customerName,
          email: i.customerEmail,
          phone: i.customerPhone,
          status: i.status,
          source: BOOKING_SOURCE_LABELS[i.source],
          boat: i.boatName,
          region: i.regionId && regionNameIn(regions, i.regionId),
          preferredDate: i.preferredDate,
          guests: i.guestCount,
          occasion: i.occasion,
          budget: money(i.budgetCents),
          message: i.message ? i.message.slice(0, 400) : null,
          claimedBy: i.staffName,
          received: companyTime(i.createdAt),
          replyDue: i.firstRepliedAt ? null : companyTime(i.replyDueAt),
          replyOverdue: i.overdue || undefined,
          tripId: i.convertedTripId,
        })),
      };
    },
  }),

  monthly_summary: tool({
    description:
      "GMV, expenses, revenue and booked trips per sail month for the trailing N months (current month last), all regions together or one region, as the dashboard's chart shows them. Use for any 'how did we do' or money-over-time question.",
    inputSchema: z.object({
      months: z.number().int().min(1).max(24).default(6),
      region: regionInput,
    }),
    execute: async ({ months, region: asked }) => {
      const found = await askedRegion(asked);
      if ("error" in found) return found;
      const { region } = found;
      const list = await getTrailingMonths({ months, regionId: region?.id });
      const totals = list.reduce(
        (a, m) => ({
          gmv: a.gmv + m.gmvCents,
          expenses: a.expenses + m.expensesCents,
          revenue: a.revenue + m.revenueCents,
          trips: a.trips + m.trips,
        }),
        { gmv: 0, expenses: 0, revenue: 0, trips: 0 }
      );
      return {
        region: region?.name ?? "all",
        months: list.map((m) => ({
          month: m.key,
          gmv: money(m.gmvCents),
          expenses: money(m.expensesCents),
          revenue: money(m.revenueCents),
          trips: m.trips,
        })),
        totals: {
          gmv: money(totals.gmv),
          expenses: money(totals.expenses),
          revenue: money(totals.revenue),
          trips: totals.trips,
        },
        note: "By the month each trip sails. GMV = what guests pay for Reserved, Confirmed and Completed trips, plus what cancelled trips kept. Revenue = KOS net: what KOS keeps after owner pay, captains, add-on and trip costs and tax, less broker commission and card fees. Expenses = GMV less revenue (tax, owner pay, captains, add-ons, trip costs, commissions and card fees). Trips = booked trips only; a cancelled trip is never counted.",
      };
    },
  }),

  upcoming_departures: tool({
    description:
      "Upcoming trips: every booked boat leaving from today over the next N days (7 by default, up to 60; the dashboard shows 30), by day, with its readiness (the owner's OK, the captain, the money). For later dates, use search_trips with lane booked and time upcoming.",
    inputSchema: z.object({ days: z.number().int().min(1).max(60).default(7) }),
    execute: async ({ days: span }) => {
      const { days, nextDeparture, trips } = await getUpcomingTrips({ days: span });
      return {
        nextDeparture,
        trips,
        days: days.map((d) => ({
          day: d.label,
          boats: d.rows.map((r) => ({
            ref: r.tripRef,
            link: `/admin/trips/${r.tripId}`,
            time: r.time,
            boat: r.boatName,
            guest: r.customerName,
            guests: r.guests,
            ready: r.chips.filter((c) => !c.missing).map((c) => c.label),
            stillLacks: r.chips.filter((c) => c.missing).map((c) => c.label),
          })),
        })),
      };
    },
  }),

  action_queue: tool({
    description:
      "Needs you, as the bell shows it: one row per job (replies due, owners to answer, captains to assign, money to collect or refund, failed sends and jobs), soonest first, grouped Now, Today and This week, with who it's assigned to.",
    inputSchema: z.object({}),
    execute: async () => {
      const { rows, generatedAt, waitingOnOwners } = await getNeedsYou();
      return {
        waitingOnOwners,
        needsYou: rows.slice(0, 40).map((r) => ({
          group: NEEDS_YOU_GROUP_LABELS[needsYouGroup(r, generatedAt)],
          kind: NEEDS_YOU_KIND_LABELS[r.kind],
          what: r.detail ? `${r.title} · ${r.detail}` : r.title,
          link: r.href,
          when: `${companyTime(r.at)} (${relativeTo(r.at, generatedAt)})`,
          assignedTo: r.assignee?.name ?? null,
        })),
        moreNotShown: Math.max(0, rows.length - 40),
      };
    },
  }),

  fleet_leaders: tool({
    description:
      "This sail month's boats by what KOS keeps from them, with booked trips: which boats are earning.",
    inputSchema: z.object({ limit: z.number().int().min(1).max(20).default(5) }),
    execute: async ({ limit }) => {
      const leaders = await getFleetLeaders({ limit });
      return leaders.map((l, i) => ({
        rank: i + 1,
        boat: l.boatName,
        kosKeeps: money(l.kosKeepsCents),
        trips: l.trips,
        link: `/admin/boats/${l.boatId}`,
      }));
    },
  }),
};

/**
 * The tools for this viewer. Campaigns and offers only for those whose role reads Marketing:
 * their doors would refuse Finance.
 */
export const assistantToolsFor = (readsMarketing: boolean) =>
  readsMarketing ? { ...deskTools, ...marketingTools } : deskTools;
