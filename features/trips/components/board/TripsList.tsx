"use client";

import { useCallback, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import type { StaffOption } from "@/features/pipeline/domain/assign-picker";
import type { Lane } from "@/features/pipeline/domain/lanes";
import type { LeadView, PipelineLeadRow, PipelineRow } from "@/features/pipeline/pipeline.types";
import { EmptyState } from "@/shared/admin/components/EmptyState";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { TooltipProvider } from "@/shared/components/ui/tooltip";
import type { TripStage } from "@/shared/domain/values";
import { cn } from "@/shared/lib/utils/general-utils";
import { assignTripAction, claimTripAction } from "../../trip.actions";
import { Money } from "../shared/Money";
import { PaidView } from "../shared/PaidView";
import { STAGE_ROW_TONES, StageBadge } from "../shared/StageBadge";
import { TripRunnerProvider } from "../trip-page/TripRunner";
import { AssignedCell } from "./AssignedCell";
import { LeadsTable } from "./LeadsTable";
import { CELL, HEAD, ROW_LINK } from "./list-table";
import { NextView, OnCanvas } from "./NextView";
import { RowEmblems } from "./RowEmblems";
import { useRowRun } from "./use-row-run";

/**
 * Trips' tables (PORTALS 9.2): the Leads table (LeadsTable) over the trips
 * table, each with its own columns. The trips table is Trip · Guest · Boat
 * and when · Next · Total · Paid · KOS keeps (admins, can be hidden) ·
 * Assigned (admins), at fixed widths so the columns stay put from lane to
 * lane. Each row is washed in its stage's color, and its Trip cell carries
 * the ref, the stage chip and the emblems (payment, captain, the owner's
 * answer). A row opens the trip; the Next button does its job in place (a
 * dialog) or opens where the job is; admins claim and assign from the row.
 * A broker's rows are all their own, so they get no Assigned column. On a
 * phone each trip is a block: guest, ref, chip and emblems, boat and when,
 * then Next full width; the Leads panel and the trips scroll together.
 */

/**
 * A washed row lifts its muted words a little (a third of the way to the
 * foreground), so they keep 4.5:1 on every stage's wash, hovered too. The
 * list sets --row-muted from the theme's muted color and each row reads it:
 * a row can't mix its own --muted-foreground into itself.
 */
const ROW_MUTED_SOURCE =
  "[--row-muted:color-mix(in_srgb,var(--muted-foreground)_65%,var(--foreground))]";
const ROW_MUTED = "[--muted-foreground:var(--row-muted)]";

/**
 * The KOS keeps column's hide, remembered per viewer in this browser (a
 * convenience: it can come back empty, and then the column shows).
 */
const KEEPS_CHANGED = "kos:trips-hide-keeps";
const keepsKey = (viewerId: string) => `kos.trips.hideKosKeeps.${viewerId}`;

function subscribeKeeps(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(KEEPS_CHANGED, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(KEEPS_CHANGED, onChange);
  };
}

function useHiddenKeeps(viewerId: string): [boolean, (hidden: boolean) => void] {
  const key = keepsKey(viewerId);
  const hidden = useSyncExternalStore(
    subscribeKeeps,
    () => {
      try {
        return window.localStorage.getItem(key) === "1";
      } catch {
        return false;
      }
    },
    () => false
  );
  const set = useCallback(
    (next: boolean) => {
      try {
        window.localStorage.setItem(key, next ? "1" : "0");
      } catch {
        /* storage blocked: it lasts until the page reloads */
      }
      window.dispatchEvent(new Event(KEEPS_CHANGED));
    },
    [key]
  );
  return [hidden, set];
}

/** The stages whose own fill doesn't read on a washed row. */
const ROW_FILLS: Partial<Record<TripStage, string>> = {
  // Its 15% red takes its words under 4.5:1 even on the canvas: a lighter fill.
  CANCELLED: "bg-destructive/10",
  // Grey on a row washed grey: a darker fill.
  COMPLETED: "bg-secondary",
  LOST: "bg-secondary",
};

/** The trip's stage chip, on the canvas so the row's wash never dims it. */
function StageChip({ stage }: { stage: TripStage }) {
  return (
    <OnCanvas>
      <StageBadge stage={stage} className={ROW_FILLS[stage]} />
    </OnCanvas>
  );
}

function TotalView({ row }: { row: PipelineRow }) {
  if (row.totalCents === null) return <span className="text-sm text-muted-foreground">—</span>;
  return (
    <span className="whitespace-nowrap text-sm">
      <Money cents={row.totalCents} showZeroCents className="font-semibold text-foreground" />
    </span>
  );
}

/**
 * The columns' widths, fixed so nothing moves when the lane, the page or the
 * rows change. Guest and Next grow a little with the screen; Boat and when
 * takes the rest. Trip holds the ref and the stage chip side by side.
 */
const COLS = {
  trip: "w-[12.5rem]",
  guest: "w-[13%]",
  next: "w-[14%]",
  total: "w-[8rem]",
  paid: "w-[7rem]",
  keeps: "w-[8rem]",
  assigned: "w-[9.5rem]",
};

/** An empty lane: what's missing, and what puts something there. Lanes hold trips only. */
const LANE_EMPTY_STATE: Record<Lane, { title: string; line: string }> = {
  open: {
    title: "No open trips",
    line: "Trip requests, quotes out and booked trips show here.",
  },
  new: {
    title: "No new trip requests",
    line: "Trip requests wait here until they're quoted.",
  },
  quoted: { title: "Nothing quoted", line: "Trips show here while their quote is out." },
  booked: {
    title: "Nothing booked",
    line: "Trips show here once they're reserved, until they sail.",
  },
  done: { title: "Nothing done yet", line: "Trips show here once they've sailed." },
  closed: { title: "No closed trips", line: "Lost and cancelled trips show here." },
};

/** Sailed, lost or cancelled: nothing left to claim, unless its Next still asks for something. */
const SETTLED: readonly TripStage[] = ["COMPLETED", "LOST", "CANCELLED"];

export function TripsList({
  rows,
  leads,
  leadTotal,
  leadView,
  lane,
  search,
  narrowed,
  viewerId,
  staff,
  canAssign,
  movesBrokers,
  showKosKeeps,
}: {
  rows: PipelineRow[];
  /** The Leads table's rows; the panel hides when there are none. */
  leads: PipelineLeadRow[];
  leadTotal: number;
  leadView: LeadView;
  lane: Lane | "all";
  search: string;
  /** What narrows the list (the Filters, whose): an empty one says so. */
  narrowed: { filters: boolean; scope: "mine" | "unassigned" | null };
  viewerId: string;
  /** The admins a row can go to; empty for brokers. */
  staff: StaffOption[];
  /** The Assigned column, with Claim and Assign (admins). */
  canAssign: boolean;
  /** A super admin: moves a row to or from a broker; a plain admin's broker rows read only. */
  movesBrokers: boolean;
  showKosKeeps: boolean;
}) {
  const router = useRouter();
  const { busy, run } = useRowRun();
  const [keepsHidden, setKeepsHidden] = useHiddenKeeps(viewerId);
  const keeps = showKosKeeps && !keepsHidden;
  // A settled trip has nothing left to claim, unless its Next still asks for
  // something (an overdue balance, a refund, the owner's pay).
  const claimable = (row: PipelineRow) => !SETTLED.includes(row.stage) || row.next.kind !== "none";

  const assignedCell = (row: PipelineRow) => (
    <AssignedCell
      what="trip"
      assigned={row.assigned}
      clientBroker={row.clientBroker}
      viewerId={viewerId}
      staff={staff}
      movesBrokers={movesBrokers}
      claimable={claimable(row)}
      busy={busy === row.key}
      onClaim={() => run(row.key, () => claimTripAction(row.id))}
      onAssign={(userId) => run(row.key, () => assignTripAction(row.id, userId))}
    />
  );

  /** One empty state, in the panel the trips would be in; the pager hides at 0. */
  function emptyTrips() {
    if (search) {
      // The Leads panel above shows the leads that match: only the trips are missing.
      return leads.length > 0 ? (
        <EmptyState title={`No trips match “${search}”`} />
      ) : (
        <EmptyState title={`Nothing matches “${search}”`}>
          Try another name, KOS- number or email.
        </EmptyState>
      );
    }
    const empty = lane === "all" ? { title: "Nothing here", line: "" } : LANE_EMPTY_STATE[lane];
    const { filters, scope } = narrowed;
    // Only what's true: clearing the filters doesn't undo whose.
    const line = filters
      ? scope
        ? "Nothing here matches the filters."
        : "Nothing here matches the filters. Clear them to see everything."
      : scope === "mine"
        ? "Showing only yours."
        : scope === "unassigned"
          ? "Showing only unassigned ones."
          : empty.line;
    return <EmptyState title={empty.title}>{line}</EmptyState>;
  }

  return (
    <TripRunnerProvider>
      <TooltipProvider delayDuration={150}>
        {/* Phones: the Leads panel and the trips scroll together (the gutter
            keeps the panels' edges whole); from md the trips table scrolls
            inside its own panel under the Leads panel. */}
        <div className="flex min-h-0 flex-1 flex-col gap-5 max-md:-mx-4 max-md:overflow-y-auto max-md:px-4">
          {leads.length > 0 ? (
            <LeadsTable
              leads={leads}
              total={leadTotal}
              view={leadView}
              viewerId={viewerId}
              staff={staff}
              canAssign={canAssign}
              movesBrokers={movesBrokers}
            />
          ) : null}

          {rows.length === 0 ? (
            emptyTrips()
          ) : (
            <>
              {lane === "open" ? (
                <p className="shrink-0 px-1 text-xs text-muted-foreground">
                  Listed by what needs doing first: anything overdue, then the nearest deadline,
                  then the soonest trip.
                </p>
              ) : null}
              {/* Phones: one panel, a block per trip. */}
              <GlassPanel flush className="shrink-0 md:hidden">
                <ul className={ROW_MUTED_SOURCE}>
                  {rows.map((row) => (
                    <li
                      key={row.key}
                      onClick={() => router.push(row.href)}
                      className={cn(
                        "flex cursor-pointer flex-col gap-3 border-b border-glass-border px-5 py-4 transition-colors last:border-b-0",
                        ROW_MUTED,
                        STAGE_ROW_TONES[row.stage]
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-[15px] font-semibold text-foreground">
                            {row.guestName}
                          </p>
                          {/* As the table's Trip cell: the ref and chip, then the
                              emblems and the source. One line ran under Assigned. */}
                          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
                            <Link
                              href={row.href}
                              onClick={(e) => e.stopPropagation()}
                              className={cn(ROW_LINK, "shrink-0 text-sm")}
                            >
                              {row.ref}
                            </Link>
                            <StageChip stage={row.stage} />
                          </div>
                          <div className="mt-1.5 flex min-w-0 items-center gap-2">
                            <RowEmblems emblems={row.emblems} />
                            <span className="truncate text-xs text-muted-foreground">
                              {row.source}
                            </span>
                          </div>
                        </div>
                        {/* No column headers on a phone: a bare "—" would read as a stray mark. */}
                        {canAssign && (row.assigned || claimable(row)) ? assignedCell(row) : null}
                      </div>
                      <div className="flex items-end justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {row.title ?? "—"}
                          </p>
                          {row.detail ? (
                            <p className="truncate text-[13px] text-muted-foreground">
                              {row.detail}
                            </p>
                          ) : null}
                        </div>
                        <div className="shrink-0 text-right">
                          {row.totalCents !== null ? <TotalView row={row} /> : null}
                          {row.paid ? (
                            <div className="mt-0.5 flex justify-end">
                              <PaidView paid={row.paid} />
                            </div>
                          ) : null}
                        </div>
                      </div>
                      {row.next.kind !== "none" ? (
                        <div className="flex">
                          <NextView next={row.next} wide />
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </GlassPanel>

              {/* From md: the table, scrolling inside its panel. */}
              <GlassPanel flush className="hidden min-h-0 flex-1 md:flex">
                <div className="min-h-0 flex-1 overflow-auto">
                  <table className="w-full min-w-[1180px] table-fixed caption-bottom text-sm">
                    <colgroup>
                      <col className={COLS.trip} />
                      <col className={COLS.guest} />
                      <col />
                      <col className={COLS.next} />
                      <col className={COLS.total} />
                      <col className={COLS.paid} />
                      {showKosKeeps ? <col className={COLS.keeps} /> : null}
                      {canAssign ? <col className={COLS.assigned} /> : null}
                    </colgroup>
                    {/* Opaque and above the rows' buttons. */}
                    <thead className="sticky top-0 z-20 bg-glass-solid">
                      <tr className="border-b border-glass-border">
                        <th scope="col" className={HEAD}>
                          Trip
                        </th>
                        <th scope="col" className={HEAD}>
                          Guest
                        </th>
                        <th scope="col" className={HEAD}>
                          Boat and when
                        </th>
                        <th scope="col" className={HEAD}>
                          Next
                        </th>
                        <th scope="col" className={cn(HEAD, "text-right")}>
                          Total
                        </th>
                        {/* A wider gutter: Paid reads as its own column beside the right-aligned Total. */}
                        <th scope="col" className={cn(HEAD, "pl-6")}>
                          Paid
                        </th>
                        {showKosKeeps ? (
                          <th scope="col" className={cn(HEAD, "text-right")}>
                            <span className="inline-flex items-center gap-1.5">
                              {keeps ? "KOS keeps" : null}
                              <Button
                                type="button"
                                variant="glass"
                                size="icon-round"
                                aria-label={keeps ? "Hide KOS keeps" : "Show KOS keeps"}
                                title={keeps ? "Hide KOS keeps" : "Show KOS keeps"}
                                onClick={() => setKeepsHidden(keeps)}
                              >
                                {keeps ? <EyeOff /> : <Eye />}
                              </Button>
                            </span>
                          </th>
                        ) : null}
                        {canAssign ? (
                          <th scope="col" className={HEAD}>
                            Assigned
                          </th>
                        ) : null}
                      </tr>
                    </thead>
                    <tbody className={ROW_MUTED_SOURCE}>
                      {rows.map((row) => (
                        <tr
                          key={row.key}
                          onClick={() => router.push(row.href)}
                          className={cn(
                            "cursor-pointer border-b border-glass-border transition-colors last:border-b-0",
                            ROW_MUTED,
                            STAGE_ROW_TONES[row.stage]
                          )}
                        >
                          <td className={CELL}>
                            <div className="flex min-w-0 items-center gap-2">
                              {/* A real link, so it opens in a new tab. */}
                              <Link
                                href={row.href}
                                onClick={(e) => e.stopPropagation()}
                                className={cn(ROW_LINK, "shrink-0")}
                              >
                                {row.ref}
                              </Link>
                              <StageChip stage={row.stage} />
                            </div>
                            <div className="mt-1.5 flex min-w-0 items-center gap-2">
                              <RowEmblems emblems={row.emblems} />
                              <span className="truncate text-xs text-muted-foreground">
                                {row.source}
                              </span>
                            </div>
                          </td>
                          <td className={CELL}>
                            <span
                              className="block truncate font-medium text-foreground"
                              title={row.guestName}
                            >
                              {row.guestName}
                            </span>
                          </td>
                          <td className={CELL}>
                            <span
                              className="block truncate font-semibold text-foreground"
                              title={row.title ?? undefined}
                            >
                              {row.title ?? "—"}
                            </span>
                            {row.detail ? (
                              <span
                                className="block truncate text-[13px] text-muted-foreground"
                                title={row.detail}
                              >
                                {row.detail}
                              </span>
                            ) : null}
                          </td>
                          <td className={CELL}>
                            <NextView next={row.next} hideNoneLabel />
                          </td>
                          <td className={cn(CELL, "text-right")}>
                            <TotalView row={row} />
                          </td>
                          <td className={cn(CELL, "pl-6")}>
                            <PaidView paid={row.paid} />
                          </td>
                          {showKosKeeps ? (
                            <td className={cn(CELL, "text-right")}>
                              {keeps ? (
                                // Nothing priced, nothing kept: "—", as Total says.
                                <Money
                                  cents={row.totalCents === null ? null : row.kosKeepsCents}
                                  className="text-sm text-foreground/85"
                                />
                              ) : null}
                            </td>
                          ) : null}
                          {canAssign ? <td className={CELL}>{assignedCell(row)}</td> : null}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </GlassPanel>
            </>
          )}
        </div>
      </TooltipProvider>
    </TripRunnerProvider>
  );
}
