"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatInTimeZone } from "date-fns-tz";
import { Sailboat } from "lucide-react";
import { AdminEmptyState } from "@/shared/admin/components/AdminEmptyState";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components/ui/table";
import { BOOKED_STAGES } from "@/shared/domain/values";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import { cn } from "@/shared/lib/utils/general-utils";
import { assignTripAction, claimTripAction } from "../../board.actions";
import type { BoardRow } from "../../board.types";
import { ATTENTION_FLAG_LABELS } from "../../trip-presentation";
import { Money } from "../shared/Money";
import { PaymentStatusBadge } from "../shared/PaymentStatusBadge";
import { StageBadge } from "../shared/StageBadge";
import { TripRef } from "../shared/TripRef";
import { AssignedCell, type StaffOption } from "./AssignedCell";

/**
 * The trips table. Fixed column widths (table-fixed + colgroup), so
 * proportions hold at every viewport and zoom; spare width goes to the
 * customer, boat and date columns. A row opens the trip. The Trip column
 * carries the stage and what needs a person; the money reads total, then
 * paid; who it's assigned to sits on the right edge.
 */

const COLUMNS: { key: string; width: string }[] = [
  { key: "trip", width: "15%" },
  { key: "customer", width: "18%" },
  { key: "boat", width: "17%" },
  { key: "when", width: "19%" },
  { key: "total", width: "9%" },
  { key: "paid", width: "14%" },
  { key: "assigned", width: "8%" },
];

/** Header cells as on every admin table: opaque, with a 1px overlap so fractional widths show no seams. */
const HEAD_CLASS =
  "h-11 bg-glass-solid text-xs font-medium text-muted-foreground shadow-[1px_0_0_var(--glass-solid)]";

/** Attention chips shown in a row before "+n more". */
const MAX_FLAGS = 2;

/** The first boat's date and times, in the region's zone. */
function whenParts(row: BoardRow): { date: string; time: string } | null {
  const boat = row.boats[0];
  if (!boat) return null;
  const at = (d: Date, pattern: string) => formatInTimeZone(d, row.timezone, pattern);
  const sameDay = at(boat.startsAt, "yyyy-MM-dd") === at(boat.endsAt, "yyyy-MM-dd");
  return {
    date: at(boat.startsAt, "EEE, MMM d, yyyy"),
    time: sameDay
      ? `${at(boat.startsAt, "h:mm a")} – ${at(boat.endsAt, "h:mm a")}`
      : `${at(boat.startsAt, "h:mm a")} – ${at(boat.endsAt, "MMM d, h:mm a")}`,
  };
}

/** The line under the date: what the clock is running on. */
function deadline(row: BoardRow): string | null {
  if (row.stage === "QUOTED" && row.holdExpiresAt) {
    return `Hold ends ${formatInTimeZone(row.holdExpiresAt, row.timezone, "MMM d, h:mm a")}`;
  }
  if (BOOKED_STAGES.includes(row.stage) && row.balanceCents > 0 && row.dueDate) {
    const [y, m, d] = row.dueDate.split("-").map(Number);
    const due = new Date(Date.UTC(y, m - 1, d, 12));
    return `Balance due ${formatInTimeZone(due, "UTC", "MMM d")}`;
  }
  return null;
}

export function TripsBoard({
  rows,
  basePath,
  viewerId,
  staff,
  canAssign,
}: {
  rows: BoardRow[];
  /** Where a trip opens: "/admin/trips" or "/brokers/trips". */
  basePath: string;
  viewerId: string;
  /** Who a trip can go to (admins); empty for brokers. */
  staff: StaffOption[];
  canAssign: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);

  async function run(tripId: string, action: () => Promise<ActionResponse<null>>) {
    setBusyId(tripId);
    try {
      const result = await action();
      if (result.success) {
        toast({ title: result.message ?? "Saved" });
        router.refresh();
      } else {
        toast({ title: "That didn't work", description: result.error, variant: "destructive" });
      }
    } finally {
      setBusyId(null);
    }
  }

  if (rows.length === 0) {
    return (
      <AdminEmptyState
        icon={Sailboat}
        title="No trips here"
        description="Try another stage or date range, or clear the filters."
      />
    );
  }

  return (
    <div className="glass-panel flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full min-w-[1040px] table-fixed caption-bottom text-sm">
          <colgroup>
            {COLUMNS.map((c) => (
              <col key={c.key} style={{ width: c.width }} />
            ))}
          </colgroup>
          {/* Opaque and above the rows' copy buttons (CopyableText is z-10). */}
          <TableHeader className="sticky top-0 z-20 bg-glass-solid">
            <TableRow className="border-glass-border hover:bg-transparent">
              <TableHead className={cn(HEAD_CLASS, "pl-5")}>Trip</TableHead>
              <TableHead className={HEAD_CLASS}>Customer</TableHead>
              <TableHead className={HEAD_CLASS}>Boat</TableHead>
              <TableHead className={HEAD_CLASS}>Date and time</TableHead>
              <TableHead className={cn(HEAD_CLASS, "text-right")}>Total</TableHead>
              <TableHead className={cn(HEAD_CLASS, "pl-6")}>Paid</TableHead>
              <TableHead className={cn(HEAD_CLASS, "pr-5 text-center")}>Assigned</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const href = `${basePath}/${row.tripId}`;
              const when = whenParts(row);
              const due = deadline(row);
              const flags = row.attention.slice(0, MAX_FLAGS);
              const moreFlags = row.attention.length - flags.length;
              const showMoney = row.totalCents > 0 || row.paidCents > 0;
              return (
                <TableRow
                  key={row.tripId}
                  onClick={() => router.push(href)}
                  className="group cursor-pointer border-glass-border hover:bg-glass-inset"
                >
                  <TableCell className="py-3 pl-5 align-top">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      {/* A real link, so it opens in a new tab. */}
                      <span onClick={(e) => e.stopPropagation()}>
                        <TripRef
                          tripRef={row.tripRef}
                          href={href}
                          className="text-sm text-foreground"
                        />
                      </span>
                      <StageBadge stage={row.stage} />
                    </div>
                    {flags.length > 0 ? (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {flags.map((flag) => (
                          <span
                            key={flag}
                            className="inline-flex max-w-full truncate rounded-full bg-glass-inset px-2 py-0.5 text-[11px] font-medium text-foreground/85 ring-1 ring-inset ring-glass-border"
                          >
                            {ATTENTION_FLAG_LABELS[flag]}
                          </span>
                        ))}
                        {moreFlags > 0 ? (
                          <span
                            className="px-1 py-0.5 text-[11px] text-muted-foreground"
                            title={row.attention.map((f) => ATTENTION_FLAG_LABELS[f]).join(", ")}
                          >
                            +{moreFlags} more
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </TableCell>

                  <TableCell className="py-3 align-top">
                    <span
                      className="block truncate text-sm font-medium text-foreground"
                      title={row.customerName}
                    >
                      {row.customerName}
                    </span>
                  </TableCell>

                  <TableCell className="py-3 align-top">
                    {row.boats.length > 0 ? (
                      <>
                        <span
                          className="block truncate text-sm text-foreground"
                          title={row.boats[0].name}
                        >
                          {row.boats[0].name}
                        </span>
                        {row.boats.length > 1 ? (
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            +{row.boats.length - 1} more {row.boats.length === 2 ? "boat" : "boats"}
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <span className="text-sm text-muted-foreground/60">No boat</span>
                    )}
                  </TableCell>

                  <TableCell className="py-3 align-top">
                    {when ? (
                      <>
                        <div className="truncate text-sm tabular-nums text-foreground">
                          {when.date}
                        </div>
                        <div className="mt-0.5 truncate text-xs tabular-nums text-muted-foreground">
                          {when.time}
                        </div>
                      </>
                    ) : (
                      <span className="text-sm text-muted-foreground/60">No date</span>
                    )}
                    {due ? (
                      <div className="mt-0.5 truncate text-xs text-muted-foreground">{due}</div>
                    ) : null}
                  </TableCell>

                  <TableCell className="py-3 pr-1 text-right align-top">
                    {showMoney ? (
                      <Money
                        cents={row.totalCents}
                        className="text-sm font-semibold text-foreground"
                      />
                    ) : (
                      <span className="text-muted-foreground/40">—</span>
                    )}
                  </TableCell>

                  <TableCell className="py-3 pl-6 align-top">
                    {showMoney ? (
                      <>
                        <PaymentStatusBadge status={row.paymentStatus} />
                        {row.balanceCents > 0 && row.paidCents > 0 ? (
                          <div className="mt-1 text-xs tabular-nums text-muted-foreground">
                            <Money cents={row.balanceCents} /> left
                          </div>
                        ) : null}
                      </>
                    ) : (
                      <span className="text-muted-foreground/40">—</span>
                    )}
                  </TableCell>

                  <TableCell className="py-3 pr-5 align-top">
                    <AssignedCell
                      assignedId={row.staffUserId}
                      assignedName={row.staffName}
                      viewerId={viewerId}
                      staff={staff}
                      canAssign={canAssign}
                      busy={busyId === row.tripId}
                      onClaim={() => run(row.tripId, () => claimTripAction(row.tripId))}
                      onAssign={(userId) =>
                        run(row.tripId, () => assignTripAction(row.tripId, userId))
                      }
                    />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </table>
      </div>
    </div>
  );
}
