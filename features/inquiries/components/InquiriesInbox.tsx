"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Inbox } from "lucide-react";
import { AdminEmptyState } from "@/shared/admin/components/AdminEmptyState";
import { CopyableText } from "@/shared/admin/components/CopyableText";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/shared/components/ui/table";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import { cn, formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import { AssignedCell, type StaffOption } from "@/features/trips/components/board/AssignedCell";
import { CHANNEL_LABELS } from "@/features/trips/trip-presentation";
import { assignInquiryAction, claimInquiryAction } from "../inquiries.actions";
import type { InquiryRow } from "../inquiry.types";
import { localDateLabel, replyLabel, timeAgo } from "./inquiry-presentation";
import { InquiryStatusChip, NeutralChip } from "./InquiryStatusChip";

/**
 * The inbox table, in the trips board's look: fixed column widths, a row
 * opens the inquiry, and who it's assigned to sits on the right edge with
 * one click to claim or assign.
 */

const COLUMNS: { key: string; width: string }[] = [
  { key: "customer", width: "20%" },
  { key: "question", width: "30%" },
  { key: "trip", width: "17%" },
  { key: "received", width: "15%" },
  { key: "status", width: "10%" },
  { key: "assigned", width: "8%" },
];

const HEAD_CLASS =
  "h-11 bg-glass-solid text-xs font-medium text-muted-foreground shadow-[1px_0_0_var(--glass-solid)]";

export function InquiriesInbox({
  rows,
  basePath,
  viewerId,
  staff,
  canAssign,
  now,
}: {
  rows: InquiryRow[];
  /** Where an inquiry opens: "/admin/inquiries" or "/brokers/inquiries". */
  basePath: string;
  viewerId: string;
  staff: StaffOption[];
  canAssign: boolean;
  /** The server's clock, so "3 h ago" reads the same before and after hydration. */
  now: Date;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);

  async function run(inquiryId: string, action: () => Promise<ActionResponse<null>>) {
    setBusyId(inquiryId);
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
        icon={Inbox}
        title="Nothing in the inbox"
        description="New questions from the website, marketplaces and the team show up here."
      />
    );
  }

  return (
    <div className="glass-panel flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full min-w-[980px] table-fixed caption-bottom text-sm">
          <colgroup>
            {COLUMNS.map((c) => (
              <col key={c.key} style={{ width: c.width }} />
            ))}
          </colgroup>
          <TableHeader className="sticky top-0 z-20 bg-glass-solid">
            <TableRow className="border-glass-border hover:bg-transparent">
              <TableHead className={cn(HEAD_CLASS, "pl-5")}>Customer</TableHead>
              <TableHead className={HEAD_CLASS}>Question</TableHead>
              <TableHead className={HEAD_CLASS}>Trip they want</TableHead>
              <TableHead className={HEAD_CLASS}>Received</TableHead>
              <TableHead className={HEAD_CLASS}>Status</TableHead>
              <TableHead className={cn(HEAD_CLASS, "pr-5 text-center")}>Assigned</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const reply = replyLabel(row, now);
              const phone = formatPhoneNumberForDisplay(row.customerPhone);
              const wants = [
                row.preferredDate ? localDateLabel(row.preferredDate) : null,
                row.guestCount ? `${row.guestCount} ${row.guestCount === 1 ? "guest" : "guests"}` : null,
              ].filter(Boolean);
              return (
                <TableRow
                  key={row.id}
                  onClick={() => router.push(`${basePath}/${row.id}`)}
                  className="cursor-pointer border-glass-border hover:bg-glass-inset"
                >
                  <TableCell className="py-3 pl-5 align-top">
                    <span className="block truncate text-sm font-medium text-foreground" title={row.customerName}>
                      {row.customerName}
                    </span>
                    {row.customerEmail ? (
                      <div className="mt-0.5">
                        <CopyableText value={row.customerEmail} label="email" className="max-w-full" />
                      </div>
                    ) : null}
                    {phone ? (
                      <div>
                        <CopyableText value={phone} label="phone" className="max-w-full" />
                      </div>
                    ) : null}
                  </TableCell>

                  <TableCell className="py-3 align-top">
                    {row.message ? (
                      <p className="line-clamp-2 text-sm text-foreground/90">{row.message}</p>
                    ) : (
                      <p className="text-sm text-muted-foreground/60">No message</p>
                    )}
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      <NeutralChip>{CHANNEL_LABELS[row.channel]}</NeutralChip>
                    </div>
                  </TableCell>

                  <TableCell className="py-3 align-top">
                    {row.boatName ? (
                      <span className="block truncate text-sm text-foreground" title={row.boatName}>
                        {row.boatName}
                      </span>
                    ) : null}
                    {wants.length > 0 ? (
                      <span className="mt-0.5 block truncate text-xs tabular-nums text-muted-foreground">
                        {wants.join(" · ")}
                      </span>
                    ) : null}
                    {!row.boatName && wants.length === 0 ? (
                      <span className="text-sm text-muted-foreground/60">Not said</span>
                    ) : null}
                  </TableCell>

                  <TableCell className="py-3 align-top">
                    <span className="block text-sm tabular-nums text-foreground">{timeAgo(row.createdAt, now)}</span>
                    {reply ? (
                      <span
                        className={cn(
                          "mt-0.5 block text-xs",
                          reply.overdue ? "font-medium text-destructive" : "text-muted-foreground"
                        )}
                      >
                        {reply.text}
                      </span>
                    ) : null}
                  </TableCell>

                  <TableCell className="py-3 align-top">
                    <InquiryStatusChip status={row.status} />
                  </TableCell>

                  <TableCell className="py-3 pr-5 align-top">
                    <AssignedCell
                      assignedId={row.staffUserId}
                      assignedName={row.staffName}
                      viewerId={viewerId}
                      staff={staff}
                      canAssign={canAssign}
                      busy={busyId === row.id}
                      onClaim={() => run(row.id, () => claimInquiryAction(row.id))}
                      onAssign={(userId) => run(row.id, () => assignInquiryAction(row.id, userId))}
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
