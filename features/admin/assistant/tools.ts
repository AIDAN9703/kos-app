import { tool } from "ai";
import { formatInTimeZone } from "date-fns-tz";
import { z } from "zod";

import { relativeTo, splitAttentionLabel } from "@/features/admin/attention";
import { listInquiries } from "@/features/inquiries/inquiries.data";
import {
  getFleetLeaders,
  getNeedsAttention,
  getOutstandingBalances,
  getMonthlyTrend,
} from "@/features/reports/reports.data";
import type { BoardRow } from "@/features/trips/board.types";
import { getTripPage } from "@/features/trips/trip.data";
import {
  ATTENTION_FLAG_LABELS,
  CHANNEL_LABELS,
  formatBoatWhen,
  LINE_KIND_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  STAGE_LABELS,
} from "@/features/trips/trip-presentation";
import { getTripsBoard } from "@/features/trips/trips-board.data";
import { parseTripRef } from "@/shared/domain/trip-ref";
import { INQUIRY_STATUSES, REGION_IDS, TRIP_STAGES, type TripStage } from "@/shared/domain/values";
import { formatCents } from "@/shared/money/cents";

/**
 * The assistant's toolbox: the admin's own doors, thinly wrapped. Every tool
 * runs the same access-checked reads the board, the trip page, the inbox and
 * the desk use; the model never touches the database and never writes.
 * Outputs are pre-formatted (money as dollars, times in each trip's own
 * zone) so the model reports numbers instead of working them out.
 */

const money = (cents: number | null | undefined) => (cents == null ? null : formatCents(cents));

/** The company's clock, for moments that belong to no trip (a reply due, an insurance date). */
const COMPANY_TIMEZONE = "America/New_York";
const companyTime = (at: Date) => formatInTimeZone(at, COMPANY_TIMEZONE, "EEE MMM d, yyyy · h:mm a zzz");

const OPEN: TripStage[] = ["REQUESTED", "QUOTED", "RESERVED", "CONFIRMED"];

function boardSummary(row: BoardRow) {
  return {
    tripId: row.tripId,
    ref: row.tripRef,
    link: `/admin/trips/${row.tripId}`,
    customer: row.customerName,
    stage: STAGE_LABELS[row.stage],
    boats: row.boats.map((b) => ({
      boat: b.name,
      when: formatBoatWhen(b.startsAt, b.endsAt, row.timezone, { zone: true, year: true }),
    })),
    region: row.regionId,
    assignedTo: row.staffName,
    total: money(row.totalCents),
    paid: money(row.paidCents),
    balance: money(row.balanceCents),
    paymentStatus: PAYMENT_STATUS_LABELS[row.paymentStatus],
    balanceDue: row.dueDate,
    holdExpires: row.holdExpiresAt ? formatInTimeZone(row.holdExpiresAt, row.timezone, "EEE MMM d · h:mm a zzz") : null,
    needsAttention: row.attention.map((f) => ATTENTION_FLAG_LABELS[f]),
  };
}

/** Departures whose crew and owner confirmations are read (one trip page each). */
const GAPS_CHECKED = 20;
/** Trip pages read at a time, so a long list doesn't take every database connection. */
const GAPS_AT_ONCE = 5;

/**
 * What each trip still lacks before it sails, from its trip page: the boats
 * with no captain, the boats the owner hasn't confirmed, and the balance
 * still owed. A trip that can't be read is left out.
 */
async function departureGaps(tripIds: string[]) {
  const out = new Map<string, { noCaptain: string[]; ownerNotConfirmed: string[]; balanceOwed: string | null }>();
  for (let i = 0; i < tripIds.length; i += GAPS_AT_ONCE) {
    const pages = await Promise.all(tripIds.slice(i, i + GAPS_AT_ONCE).map((id) => getTripPage(id).catch(() => null)));
    for (const t of pages) {
      if (!t) continue;
      const boats = t.boats.filter((b) => b.removedAt === null);
      out.set(t.tripId, {
        noCaptain: boats.filter((b) => b.captain === null).map((b) => b.boatName),
        ownerNotConfirmed: boats.filter((b) => b.ownerConfirmedAt === null).map((b) => b.boatName),
        balanceOwed: t.money.balanceCents > 0 ? money(t.money.balanceCents) : null,
      });
    }
  }
  return out;
}

export const assistantTools = {
  search_trips: tool({
    description:
      "Search trips by customer name, email, phone, boat name or reference (KOS-1042). Filter by stage and by whether the trip is still to sail or already sailed. Returns up to `limit` trips with money, stage and what needs attention.",
    inputSchema: z.object({
      query: z.string().max(200).optional().describe("Free text: customer name, email, phone, boat name or KOS-1234"),
      stages: z
        .array(z.enum(TRIP_STAGES))
        .optional()
        .describe(
          "REQUESTED = asked, not priced yet; QUOTED = priced and sent; RESERVED = booked (deposit or more received, or reserved without payment); CONFIRMED = boats and captains confirmed; COMPLETED = sailed; LOST = closed with nothing received; CANCELLED = closed after money was received. Omit for open trips (Requested to Confirmed)."
        ),
      all: z.boolean().optional().describe("true = every stage, closed ones included (ignored when stages is given)"),
      time: z.enum(["upcoming", "past"]).optional().describe("Trip dates relative to now"),
      region: z.enum(REGION_IDS).optional(),
      limit: z.number().int().min(1).max(50).default(15),
    }),
    execute: async ({ query, stages, all, time, region, limit }) => {
      const now = new Date();
      const result = await getTripsBoard({
        stages: stages ?? (all ? undefined : OPEN),
        text: query?.trim() || undefined,
        regionId: region,
        from: time === "upcoming" ? now : undefined,
        to: time === "past" ? now : undefined,
        sort: time === "past" ? "created" : "start",
        page: 1,
        pageSize: limit,
      });
      return { totalMatching: result.total, trips: result.rows.map(boardSummary) };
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
      const number = parseTripRef(tripId);
      if (number !== null) {
        const found = await getTripsBoard({ text: tripId, page: 1, pageSize: 5 });
        const match = found.rows.find((r) => parseTripRef(r.tripRef) === number);
        if (!match) return { error: `No trip ${tripId}` };
        tripId = match.tripId;
      } else if (!z.string().uuid().safeParse(tripId).success) {
        return { error: "Give a trip id or a reference like KOS-1042" };
      }

      const t = await getTripPage(tripId).catch(() => null);
      if (!t) return { error: "No trip with that id" };
      const when = (start: Date, end: Date) => formatBoatWhen(start, end, t.timezone, { zone: true, year: true });
      return {
        tripId: t.tripId,
        ref: t.tripRef,
        link: `/admin/trips/${t.tripId}`,
        stage: STAGE_LABELS[t.stage],
        nextStep: t.next.kind === "none" ? null : t.next.label,
        needsAttention: t.attention.map((f) => ATTENTION_FLAG_LABELS[f]),
        channel: CHANNEL_LABELS[t.channel],
        customer: { name: t.customer.name, email: t.customer.email, phone: t.customer.phone, hasAccount: t.customer.hasAccount },
        assignedTo: t.staff?.name ?? null,
        broughtBy: t.broughtBy?.name ?? null,
        region: t.regionId,
        occasion: t.occasion,
        guestNotes: t.guestNotes,
        hold: t.hold ? { expires: t.hold.expiresAt ? when(t.hold.expiresAt, t.hold.expiresAt) : null } : null,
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
        lines: t.lines.map((l) => ({ kind: LINE_KIND_LABELS[l.kind], label: l.label, amount: money(l.amountCents) })),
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
          received: p.receivedAt ? when(p.receivedAt, p.receivedAt) : null,
          refunds: p.refunds.map((r) => ({ amount: money(r.amountCents), status: r.status, reason: r.reason })),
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
        .describe("NEW = nobody replied yet; REPLIED; CONVERTED = became a trip; CLOSED. Omit for NEW and REPLIED."),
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
      return {
        totalMatching: result.total,
        inquiries: result.rows.map((i) => ({
          id: i.id,
          link: `/admin/trips/leads/${i.id}`,
          name: i.customerName,
          email: i.customerEmail,
          phone: i.customerPhone,
          status: i.status,
          channel: CHANNEL_LABELS[i.channel],
          boat: i.boatName,
          region: i.regionId,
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
      "Booked value, KOS keeps and booked trips per sail month for the trailing N months (current month last), all regions together or one region. Use for any 'how did we do' or money-over-time question.",
    inputSchema: z.object({
      months: z.number().int().min(1).max(24).default(6),
      region: z.enum(REGION_IDS).optional(),
    }),
    execute: async ({ months, region }) => {
      const rows = await getMonthlyTrend({ months, regionId: region ?? null });
      const byMonth = new Map<string, { booked: number; kosKeeps: number; trips: number }>();
      for (const r of rows) {
        const m = byMonth.get(r.month) ?? { booked: 0, kosKeeps: 0, trips: 0 };
        m.booked += r.bookedCents;
        m.kosKeeps += r.kosKeepsCents;
        m.trips += r.trips;
        byMonth.set(r.month, m);
      }
      const list = [...byMonth.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
      const totals = list.reduce(
        (a, [, m]) => ({ booked: a.booked + m.booked, kosKeeps: a.kosKeeps + m.kosKeeps, trips: a.trips + m.trips }),
        { booked: 0, kosKeeps: 0, trips: 0 }
      );
      return {
        region: region ?? "all",
        months: list.map(([month, m]) => ({
          month,
          booked: money(m.booked),
          kosKeeps: money(m.kosKeeps),
          trips: m.trips,
        })),
        totals: { booked: money(totals.booked), kosKeeps: money(totals.kosKeeps), trips: totals.trips },
        note:
          "Booked = the price of Reserved, Confirmed and Completed trips, by the month the trip sails. KOS keeps = what the guest pays, less owner pay, captain, add-on and trip costs, and tax; a cancelled trip counts what the guest paid and wasn't refunded, less its costs, and is never booked.",
      };
    },
  }),

  upcoming_departures: tool({
    description:
      "Booked trips (Reserved or Confirmed) out now or leaving in the next N days, soonest first. For the first 20 it also lists what each still lacks: boats with no captain, boats the owner hasn't confirmed, and money still owed. Times are in each trip's own zone.",
    inputSchema: z.object({ days: z.number().int().min(1).max(90).default(7) }),
    execute: async ({ days }) => {
      const now = new Date();
      const result = await getTripsBoard({
        stages: ["RESERVED", "CONFIRMED"],
        from: now,
        to: new Date(now.getTime() + days * 86_400_000),
        sort: "start",
        page: 1,
        pageSize: 100,
      });
      const gaps = await departureGaps(result.rows.slice(0, GAPS_CHECKED).map((r) => r.tripId));
      return {
        count: result.total,
        gapsChecked: Math.min(result.rows.length, GAPS_CHECKED),
        trips: result.rows.map((row) => {
          const starts = row.boats.map((b) => b.startsAt.getTime());
          const first = starts.length > 0 ? new Date(Math.min(...starts)) : null;
          return {
            ...boardSummary(row),
            startsIn: first ? relativeTo(first, now) : null,
            stillLacks: gaps.get(row.tripId) ?? undefined,
          };
        }),
      };
    },
  }),

  action_queue: tool({
    description:
      "What needs a person right now: Needs attention (money that landed without reserving, refunds due, overdue balances, trips starting soon that aren't confirmed, holds expiring, calendar clashes, disputes, owner pay to decide, replies due, insurance expiring, failed owner payouts), plus the booked trips that still owe money.",
    inputSchema: z.object({}),
    execute: async () => {
      const now = new Date();
      const [attention, balances] = await Promise.all([getNeedsAttention(), getOutstandingBalances()]);
      return {
        needsAttention: attention.slice(0, 40).map((a) => {
          const { kind, subject } = splitAttentionLabel(a.label);
          return { kind, about: subject, link: a.href, when: `${companyTime(a.at)} (${relativeTo(a.at, now)})` };
        }),
        moreNotShown: Math.max(0, attention.length - 40),
        balancesToCollect: balances.slice(0, 25).map((b) => ({
          ref: b.tripRef,
          link: `/admin/trips/${b.tripId}`,
          customer: b.customerName,
          balance: money(b.balanceCents),
          due: b.dueDate,
          overdue: b.overdue || undefined,
        })),
        balancesTotal: balances.length,
      };
    },
  }),

  fleet_leaders: tool({
    description: "This sail month's boats by what KOS keeps from them, with booked trips: which boats are earning.",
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
